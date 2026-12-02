/** @babel */
/** @jsx h */
import { provideEnvironment } from "../graphql/environment.js";
import View, { h } from "../etch/view.js";
import { toNativePathSep } from "../helpers.js";
import { getDiffService, onDidChangeDiffService } from "../diff-service.js";

const visible = Object.freeze({ isVisible: () => true });
const hidden = Object.freeze({ isVisible: () => false });
const omittedFile = Object.freeze({ getRenderStatus: () => hidden });

function isSymlinkPatch(diff) {
  return diff.oldMode === "120000" || diff.newMode === "120000";
}

// Editor decorations only need raw hunks and omitted-path markers. Retaining a
// renderable patch here would also build buffers, marker layers and word diffs.
function indexReviewPositions(diffs, removed) {
  const byPath = new Map();
  for (const diff of diffs) {
    const filePath = diff.oldPath || diff.newPath;
    const existing = byPath.get(filePath);
    if (existing && isSymlinkPatch(diff) && !isSymlinkPatch(existing.getRawContentPatch()))
      continue;
    byPath.set(filePath, {
      getRenderStatus: () => visible,
      getRawContentPatch: () => diff,
    });
  }
  for (const filePath of removed) byPath.set(toNativePathSep(filePath), omittedFile);
  let disposed = false;
  return {
    getPatchForPath: (filePath) => byPath.get(filePath),
    isDisposed: () => disposed,
    dispose() {
      disposed = true;
      byPath.clear();
    },
  };
}

export default class PullRequestPatchContainer extends View {
  constructor(props, children) {
    super(props, children);
    this.ownedPatches = new Set();
    this.patchProviders = new WeakMap();
    this.acceptedDiff = null;
    if (props.copySnapshot?.isAvailable()) {
      const patch = props.copySnapshot.takePatch();
      this.ownedPatches.add(patch);
      this.patchProviders.set(patch, getDiffService());
      this.state = {
        ...this.state,
        multiFilePatch: patch,
        last: { url: this.getDiffURL(), token: props.token, patch, etag: null },
      };
    }
    this.diffServiceSubscription = onDidChangeDiffService(() => {
      this.refreshDiffService().catch((error) =>
        console.error("Unable to rebuild pull request diff", error),
      );
    });
    this.initialize();
  }
  state = {
    multiFilePatch: null,
    error: null,
    last: {
      url: null,
      token: null,
      patch: null,
      etag: null,
    },
  };
  didMount() {
    this.mounted = true;
    this.fetchDiff(this.state.last);
  }
  didUpdate(prevProps) {
    const explicitRefetch = this.props.refetch && !prevProps.refetch;
    const requestedURLChange = this.getDiffURL(prevProps) !== this.getDiffURL();
    const tokenChange = prevProps.token !== this.props.token;
    if (explicitRefetch || requestedURLChange || tokenChange) {
      this.fetchDiff(this.state.last);
    }
  }
  willDestroy() {
    this.mounted = false;
    this.diffServiceSubscription.dispose();
    this.acceptedDiff = null;
    this.diffRequest?.controller.abort();
    this.diffRequest = null;
    for (const patch of this.ownedPatches) patch.dispose();
    this.ownedPatches.clear();
    this.state = {
      ...this.state,
      multiFilePatch: null,
      last: { url: null, token: null, patch: null, etag: null },
    };
  }
  render() {
    const { error, multiFilePatch, last } = this.state;
    const pending = !error && (last.url !== this.getDiffURL() || last.token !== this.props.token);
    return (
      <span
        style={{
          display: "contents",
        }}
      >
        {provideEnvironment(
          this.props.children(error, multiFilePatch, pending),
          this.props.environment,
        )}
      </span>
    );
  }

  // Generate a v3 GitHub API REST URL for the pull request resource.
  // Example: https://api.github.com/repos/example/project/pulls/1829
  getDiffURL(props = this.props) {
    return props.endpoint.getRestURI("repos", props.owner, props.repo, "pulls", props.number);
  }
  buildPatch(rawDiff) {
    const diffService = getDiffService();
    if (!diffService) throw new Error("The git-panel.diff service is inactive.");
    const { filtered, removed } = diffService.filterDiff(rawDiff);
    // The git-panel.diff parser already strips the a/ and b/ diff prefixes; the API
    // diff uses *nix-style separators, so convert to native paths for the editor.
    const diffs = diffService.parseDiff(filtered).map((diff) => ({
      ...diff,
      newPath: diff.newPath ? toNativePathSep(diff.newPath) : diff.newPath,
      oldPath: diff.oldPath ? toNativePathSep(diff.oldPath) : diff.oldPath,
    }));
    if (this.props.positionsOnly) return indexReviewPositions(diffs, removed);
    const options = {
      preserveOriginal: true,
      removed,
    };
    if (this.props.largeDiffThreshold !== undefined) {
      options.largeDiffThreshold = this.props.largeDiffThreshold;
    }
    return diffService.buildMultiFilePatch(diffs, options);
  }
  currentAcceptedDiff() {
    const accepted = this.acceptedDiff;
    return accepted && accepted.url === this.getDiffURL() && accepted.token === this.props.token
      ? accepted
      : null;
  }
  buildOwnedPatch(rawDiff, provider = getDiffService()) {
    if (!provider) return null;
    const patch = this.buildPatch(rawDiff);
    this.ownedPatches.add(patch);
    this.patchProviders.set(patch, provider);
    return patch;
  }
  async refreshDiffService() {
    if (!this.mounted) return null;
    const provider = getDiffService();
    const accepted = this.currentAcceptedDiff();
    const patch = accepted ? this.buildOwnedPatch(accepted.rawDiff, provider) : null;
    try {
      await this.updateState(() =>
        this.mounted && provider === getDiffService() && accepted === this.currentAcceptedDiff()
          ? {
              multiFilePatch: patch,
              last: { ...this.state.last, patch },
            }
          : null,
      );
    } finally {
      this.releaseUnusedPatches();
    }
    return this.state.multiFilePatch;
  }
  async fetchDiff(last) {
    const url = this.getDiffURL();
    const token = this.props.token;
    this.diffRequest?.controller.abort();
    const request = {
      url,
      token,
      controller: new AbortController(),
    };
    this.diffRequest = request;
    const sameResource = url === last.url && token === last.token;
    if (!sameResource) this.acceptedDiff = null;
    const loading = this.updateState({
      error: null,
      // Keep this PR's accepted snapshot mounted during refreshes. A new PR or
      // credential still clears the old resource before its request completes.
      ...(!sameResource
        ? {
            multiFilePatch: null,
            last: { url: null, token: null, patch: null, etag: null },
          }
        : {}),
    });
    // Old children may still read the previous snapshot until this frame
    // commits. Network work can proceed while that ownership barrier settles.
    Promise.resolve(loading).then(
      () => this.releaseUnusedPatches(),
      () => this.releaseUnusedPatches(),
    );
    if (!this.isCurrentRequest(request)) return null;
    let response;
    try {
      const headers = {
        Accept: "application/vnd.github.v3.diff",
        Authorization: `bearer ${token}`,
      };
      if (
        url === last.url &&
        token === last.token &&
        last.etag !== null &&
        (last.patch !== null || this.currentAcceptedDiff())
      ) {
        headers["If-None-Match"] = last.etag;
      }
      response = await fetch(url, {
        headers,
        signal: request.controller.signal,
      });
    } catch (err) {
      return this.reportDiffError(
        request,
        `Network error encountered fetching the patch: ${err.message}.`,
        err,
      );
    }
    if (!this.isCurrentRequest(request)) {
      return null;
    }
    if (response.status === 304) {
      // Not modified.
      const provider = getDiffService();
      const reuse =
        last.patch &&
        this.patchProviders.get(last.patch) === provider &&
        !last.patch.isDisposed?.();
      const accepted = this.currentAcceptedDiff();
      const patch = reuse
        ? last.patch
        : accepted
          ? this.buildOwnedPatch(accepted.rawDiff, provider)
          : null;
      return this.setDiffState(
        request,
        {
          multiFilePatch: patch,
          error: null,
          last: { ...last, patch },
        },
        provider,
      );
    }
    if (!response.ok) {
      return this.reportDiffError(
        request,
        `Unable to fetch the diff for this pull request: ${response.statusText}.`,
      );
    }
    try {
      const etag = response.headers.get("ETag");
      const rawDiff = await response.text();
      if (!this.isCurrentRequest(request)) {
        return null;
      }
      this.acceptedDiff = { url, token, rawDiff, etag };
      const provider = getDiffService();
      const multiFilePatch = this.buildOwnedPatch(rawDiff, provider);
      return await this.setDiffState(
        request,
        {
          multiFilePatch,
          error: null,
          last: {
            url,
            token,
            patch: multiFilePatch,
            etag,
          },
        },
        provider,
      );
    } catch (err) {
      return this.reportDiffError(request, "Unable to parse the diff for this pull request.", err);
    }
  }
  isCurrentRequest(request) {
    return (
      this.mounted &&
      this.diffRequest === request &&
      request.url === this.getDiffURL() &&
      request.token === this.props.token
    );
  }
  async setDiffState(request, state, provider = getDiffService()) {
    if (!this.isCurrentRequest(request)) {
      this.releaseUnusedPatches();
      return null;
    }
    if (provider !== getDiffService()) {
      this.releaseUnusedPatches();
      return this.refreshDiffService();
    }
    try {
      await this.updateState(() =>
        this.isCurrentRequest(request) && provider === getDiffService() ? state : null,
      );
    } finally {
      this.releaseUnusedPatches();
    }
    return this.isCurrentRequest(request) ? this.state.multiFilePatch : null;
  }
  releaseUnusedPatches() {
    const current = new Set([this.state.multiFilePatch, this.state.last.patch]);
    for (const patch of this.ownedPatches) {
      if (current.has(patch)) continue;
      this.ownedPatches.delete(patch);
      patch.dispose();
    }
  }
  reportDiffError(request, message, error) {
    if (!this.isCurrentRequest(request)) {
      return null;
    }
    if (error) {
      console.error(error);
    }
    return this.setDiffState(request, {
      error: message,
    });
  }
}
