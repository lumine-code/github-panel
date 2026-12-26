/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createViewModel } from "../../spec/helpers/etch.js";
import { toNativePathSep } from "../../lib/helpers.js";

const require = createRequire(import.meta.url);
function deferred() {
  let resolve, reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function response(t, rawDiff, { status = 200, statusText = "OK", etag = "etag" } = {}) {
  return {
    status,
    statusText,
    ok: status >= 200 && status < 300,
    headers: { get: () => etag },
    text: t.mock.fn(
      ((value) => () => {
        return value;
      })(Promise.resolve(rawDiff)),
    ),
  };
}

describe("PullRequestPatchContainer fetching", () => {
  let container, requests, holder, previousProvider;

  function applyState(update, callback) {
    const state = typeof update === "function" ? update(container.state, container.props) : update;
    if (state) {
      container.state = { ...container.state, ...state };
      container.didUpdate(container.props);
    }
    if (callback) {
      callback();
    }
  }

  function latestFetch() {
    return container.fetchDiff.mock.calls.at(-1).result;
  }

  function updateProps(props) {
    const previous = container.props;
    container.props = { ...previous, ...props };
    container.didUpdate(previous);
    return latestFetch();
  }

  async function finish(t, index, rawDiff) {
    const fetchPromise = latestFetch();
    requests[index].resolve(response(t, rawDiff));
    await fetchPromise;
    return container.state.multiFilePatch;
  }

  beforeEach((t) => {
    const loaded = require("../../lib/containers/pr-patch-container");
    const PullRequestPatchContainer = loaded.default || loaded;
    holder = require("../../lib/diff-service");
    previousProvider = holder.getDiffService();
    // Parsing is stubbed below; this fixture still declares a live renderer edge.
    holder.setDiffService({});
    requests = [];
    t.mock.method(window, "fetch", () => {
      const request = deferred();
      requests.push(request);
      return request.promise;
    });
    t.mock.method(console, "error", () => {});
    container = createViewModel(PullRequestPatchContainer, {
      owner: "owner",
      repo: "repo",
      number: 1,
      token: "token",
      endpoint: { getRestURI: (...parts) => `https://api.github.com/${parts.join("/")}` },
      children: () => null,
    });
    // Control state commits directly so network and native update ordering can
    // be exercised without a rendered PR view or a live GitHub connection.
    t.mock.method(container, "updateState", applyState);
    t.mock.method(container, "buildPatch", (rawDiff) => ({ rawDiff, dispose() {} }));
    t.mock.method(container, "fetchDiff");
    container.didMount();
  });

  afterEach(() => {
    container.willDestroy();
    holder.setDiffService(previousProvider);
  });

  it("indexes comment positions without constructing a renderable patch", (t) => {
    const filePath = "src/file.txt";
    const omitted = "src/omitted.txt";
    const content = { oldPath: filePath, newPath: null, status: "deleted", oldMode: "100644" };
    const buildMultiFilePatch = t.mock.fn();
    holder.setDiffService({
      filterDiff: () => ({ filtered: "diff", removed: [omitted] }),
      parseDiff: () => [
        content,
        { oldPath: null, newPath: filePath, status: "added", newMode: "120000" },
      ],
      buildMultiFilePatch,
    });
    container.buildPatch.mock.restore();
    container.props = { ...container.props, positionsOnly: true };

    const index = container.buildPatch("diff");
    assert.deepEqual(index.getPatchForPath(toNativePathSep(filePath)).getRawContentPatch(), {
      ...content,
      oldPath: toNativePathSep(filePath),
    });
    assert.equal(
      index.getPatchForPath(toNativePathSep(omitted)).getRenderStatus().isVisible(),
      false,
    );
    assert.equal(buildMultiFilePatch.mock.callCount(), 0);
    index.dispose();
    assert.equal(index.isDisposed(), true);
  });

  it("reuses the ETag for the same URL and settles a 304 with its cached patch", async (t) => {
    const patch = await finish(t, 0, "initial");
    const fetchPromise = updateProps({ refetch: true });
    assert.equal(window.fetch.mock.calls.at(-1).arguments[1].headers["If-None-Match"], "etag");
    assert.equal(container.state.multiFilePatch, patch);

    requests[1].resolve(response(t, null, { status: 304 }));
    await fetchPromise;
    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.state.error, null);
    assert.equal(container.state.last.patch, patch);
  });

  it("fetches a changed PR once and omits the previous PR's ETag", async (t) => {
    await finish(t, 0, "initial");
    updateProps({ number: 2 });
    assert.equal(window.fetch.mock.callCount(), 2);
    assert.equal(
      window.fetch.mock.calls.at(-1).arguments[0],
      "https://api.github.com/repos/owner/repo/pulls/2",
    );
    assert.equal(window.fetch.mock.calls.at(-1).arguments[1].headers["If-None-Match"], undefined);

    await finish(t, 1, "new PR");
    assert.equal(window.fetch.mock.callCount(), 2);
    assert.equal(container.state.multiFilePatch.rawDiff, "new PR");
  });

  it("refetches after a token change without the old token's ETag", async (t) => {
    await finish(t, 0, "initial");
    updateProps({ token: "new-token" });
    const headers = window.fetch.mock.calls.at(-1).arguments[1].headers;
    assert.equal(headers.Authorization, "bearer new-token");
    assert.equal(headers["If-None-Match"], undefined);
    await finish(t, 1, "new token");
    assert.equal(container.state.last.token, "new-token");
  });

  it("discards a previous PR response before reading its body", async (t) => {
    const oldFetch = latestFetch();
    updateProps({ number: 2 });
    const patch = await finish(t, 1, "new PR");
    const oldResponse = response(t, "old PR");
    requests[0].resolve(oldResponse);
    await oldFetch;

    assert.equal(oldResponse.text.mock.callCount(), 0);
    assert.equal(container.state.multiFilePatch, patch);
    assert.match(container.state.last.url, /\/2$/);
  });

  it("discards a body that completes after a refetch of the same PR", async (t) => {
    const oldFetch = latestFetch();
    const body = deferred();
    const oldResponse = response(t, null);
    oldResponse.text.mock.mockImplementation(() => body.promise);
    requests[0].resolve(oldResponse);
    await Promise.resolve();
    assert.ok(oldResponse.text.mock.callCount() > 0);

    updateProps({ refetch: true });
    const patch = await finish(t, 1, "refetched");
    body.resolve("old body");
    await oldFetch;
    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.buildPatch.mock.callCount(), 1);
  });

  it("does not restore an obsolete cached patch from a late 304", async (t) => {
    await finish(t, 0, "initial");
    const oldFetch = updateProps({ refetch: true });
    updateProps({ refetch: false });
    updateProps({ refetch: true });
    const patch = await finish(t, 2, "refetched");

    requests[1].resolve(response(t, null, { status: 304 }));
    await oldFetch;
    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.state.last.patch, patch);
  });

  it("ignores an obsolete network failure", async (t) => {
    const oldFetch = latestFetch();
    updateProps({ number: 2 });
    const patch = await finish(t, 1, "new PR");
    requests[0].reject(new Error("offline"));
    await oldFetch;

    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.state.error, null);
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("ignores an obsolete HTTP failure", async (t) => {
    const oldFetch = latestFetch();
    updateProps({ number: 2 });
    const patch = await finish(t, 1, "new PR");
    requests[0].resolve(response(t, null, { status: 403, statusText: "Forbidden" }));
    await oldFetch;

    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.state.error, null);
  });

  it("ignores an obsolete response body failure", async (t) => {
    const oldFetch = latestFetch();
    const body = deferred();
    const oldResponse = response(t, null);
    oldResponse.text.mock.mockImplementation(() => body.promise);
    requests[0].resolve(oldResponse);
    await Promise.resolve();
    updateProps({ number: 2 });
    const patch = await finish(t, 1, "new PR");

    body.reject(new Error("body interrupted"));
    await oldFetch;
    assert.equal(container.state.multiFilePatch, patch);
    assert.equal(container.state.error, null);
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("reports a current network failure and settles the fetch", async () => {
    const fetchPromise = latestFetch();
    requests[0].reject(new Error("offline"));
    await fetchPromise;
    assert.match(container.state.error, /Network error.*offline/);
    assert.ok(console.error.mock.callCount() > 0);
  });

  it("reports a current HTTP failure", async (t) => {
    const fetchPromise = latestFetch();
    requests[0].resolve(response(t, null, { status: 403, statusText: "Forbidden" }));
    await fetchPromise;
    assert.match(container.state.error, /Unable to fetch.*Forbidden/);
  });

  it("reports a current parse failure", async (t) => {
    const fetchPromise = latestFetch();
    container.buildPatch.mock.mockImplementation(() => {
      throw new Error("invalid diff");
    });
    requests[0].resolve(response(t, "invalid"));
    await fetchPromise;
    assert.equal(container.state.error, "Unable to parse the diff for this pull request.");
    assert.ok(console.error.mock.callCount() > 0);
  });

  it("does not read a response after unmounting", async (t) => {
    const fetchPromise = latestFetch();
    const fetchedResponse = response(t, "unmounted");
    container.willDestroy();
    const stateCalls = container.updateState.mock.callCount();
    requests[0].resolve(fetchedResponse);
    await fetchPromise;
    assert.equal(fetchedResponse.text.mock.callCount(), 0);
    assert.equal(container.updateState.mock.callCount(), stateCalls);
  });

  it("does not parse or report a response body after unmounting", async (t) => {
    const fetchPromise = latestFetch();
    const body = deferred();
    const fetchedResponse = response(t, null);
    fetchedResponse.text.mock.mockImplementation(() => body.promise);
    requests[0].resolve(fetchedResponse);
    await Promise.resolve();
    container.willDestroy();
    body.reject(new Error("body interrupted"));
    await fetchPromise;
    assert.equal(container.buildPatch.mock.callCount(), 0);
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("rechecks request identity when the view commits a queued state update", async (t) => {
    const queued = [];
    const stateQueued = deferred();
    container.updateState.mock.mockImplementation((update, callback) => {
      if (typeof update === "function") {
        const committed = deferred();
        queued.push({ update, callback, resolve: committed.resolve });
        stateQueued.resolve();
        return committed.promise;
      } else {
        applyState(update, callback);
      }
    });
    const oldFetch = latestFetch();
    requests[0].resolve(response(t, "old PR"));
    await stateQueued.promise;

    updateProps({ number: 2 });
    applyState(queued[0].update, queued[0].callback);
    queued[0].resolve();
    await oldFetch;
    assert.equal(container.state.multiFilePatch, null);
    assert.equal(container.state.last.url, null);

    container.updateState.mock.mockImplementation(applyState);
    await finish(t, 1, "new PR");
    assert.equal(container.state.multiFilePatch.rawDiff, "new PR");
  });
});
