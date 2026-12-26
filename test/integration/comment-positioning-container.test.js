/** @babel */
import { describe, beforeEach, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createViewModel } from "../../spec/helpers/etch.js";
import CommentPositioningContainer from "../../lib/containers/comment-positioning-container.js";
import LocalRepository from "../../lib/local-repository.js";
import { toNativePathSep } from "../../lib/helpers.js";
import nodePath from "node:path";
import { Disposable } from "lumine";

function threadsAt(path, positions) {
  return positions.map((position) => ({ comments: [{ path, position }] }));
}

function reconcile(state, commentThreads) {
  const update = CommentPositioningContainer.deriveState({ commentThreads }, state);
  return update ? { ...state, ...update } : state;
}

function visiblePatch(rawPatch) {
  return {
    getPatchForPath: () => ({
      getRenderStatus: () => ({ isVisible: () => true }),
      getRawContentPatch: () => rawPatch,
    }),
  };
}

describe("comment position snapshots", () => {
  const path = "src/example.js";
  const nativePath = toNativePathSep(path);
  let state;

  beforeEach(() => {
    state = { translationsByFile: new Map() };
  });

  function update(translation, multiFilePatch, diffs = []) {
    return translation.updateIfNecessary({
      multiFilePatch,
      diffs,
      diffPositionFn: CommentPositioningContainer.defaultProps.diffPositionToFilePosition,
      translatePositionFn: CommentPositioningContainer.defaultProps.translateLinesGivenDiff,
    });
  }

  it("removes paths whose last comment thread disappeared", () => {
    state = reconcile(state, threadsAt(path, [1]));
    state = reconcile(state, []);
    assert.ok(state.translationsByFile.size === 0);
  });

  it("recomputes new comment positions with the same patch and local diff objects", () => {
    const patch = visiblePatch({ hunks: [{ newStartLine: 10, lines: [" ten", " eleven"] }] });
    const diffs = [];
    state = reconcile(state, threadsAt(path, [1]));
    const original = state.translationsByFile.get(nativePath);
    update(original, patch, diffs);
    const originalDigest = original.digest;
    assert.equal(update(original, patch, diffs), false);

    state = reconcile(state, threadsAt(path, [1, 2]));
    const next = state.translationsByFile.get(nativePath);
    update(next, patch, diffs);

    assert.deepEqual([...next.rawPositions], [1, 2]);
    assert.deepEqual(
      [...next.diffToFilePosition],
      [
        [1, 10],
        [2, 11],
      ],
    );
    assert.notEqual(next.digest, originalDigest);
    assert.deepEqual([...original.rawPositions], [1]);
  });

  it("discards positions of removed threads while keeping the file's remaining threads", () => {
    state = reconcile(state, threadsAt(path, [1, 2]));
    state = reconcile(state, threadsAt(path, [2]));
    assert.deepEqual([...state.translationsByFile.get(nativePath).rawPositions], [2]);
  });

  it("keeps the cached snapshot for unchanged positions", () => {
    state = reconcile(state, threadsAt(path, [1, 2]));
    const original = state;
    state = reconcile(state, threadsAt(path, [2, 1]));
    assert.equal(state, original);
  });

  it("refreshes the digest when a patch becomes hidden or disappears", () => {
    state = reconcile(state, threadsAt(path, [1]));
    const translation = state.translationsByFile.get(nativePath);
    update(translation, visiblePatch({ hunks: [{ newStartLine: 10, lines: [" ten"] }] }));
    const visibleDigest = translation.digest;

    update(translation, {
      getPatchForPath: () => ({ getRenderStatus: () => ({ isVisible: () => false }) }),
    });
    const hiddenDigest = translation.digest;
    assert.equal(translation.removed, true);
    assert.ok(translation.diffToFilePosition.size === 0);
    assert.notEqual(hiddenDigest, visibleDigest);

    update(translation, { getPatchForPath: () => null });
    assert.equal(translation.removed, false);
    assert.equal(translation.fileTranslations, null);
    assert.notEqual(translation.digest, hiddenDigest);
    assert.notEqual(translation.digest, visibleDigest);
  });

  it("translates PR rows through the local repository's structured diff", () => {
    state = reconcile(state, threadsAt(path, [1]));
    const translation = state.translationsByFile.get(nativePath);
    const patch = visiblePatch({ hunks: [{ newStartLine: 2, lines: [" second"] }] });
    const diffs = [
      {
        hunks: [
          {
            oldStart: 1,
            oldLines: 1,
            newStart: 1,
            newLines: 2,
            lines: [
              { kind: "added", text: "inserted" },
              { kind: "context", text: "first" },
            ],
          },
        ],
      },
    ];
    update(translation, patch, diffs);
    assert.deepEqual(translation.fileTranslations.get(2), { newPosition: 3, invalidated: false });
    assert.equal(typeof translation.digest, "string");
  });

  it("retranslates a hidden file expanded within the same patch and diff objects", () => {
    state = reconcile(state, threadsAt(path, [1]));
    const translation = state.translationsByFile.get(nativePath);
    let visible = false;
    const rawPatch = { hunks: [{ newStartLine: 10, lines: [" ten"] }] };
    const patch = {
      getPatchForPath: () => ({
        getRenderStatus: () => ({ isVisible: () => visible }),
        getRawContentPatch: () => rawPatch,
      }),
    };
    const diffs = [];
    update(translation, patch, diffs);
    const hiddenDigest = translation.digest;
    assert.equal(translation.removed, true);

    visible = true;
    assert.equal(update(translation, patch, diffs), true);
    assert.equal(translation.removed, false);
    assert.equal(translation.diffToFilePosition.get(1), 10);
    assert.notEqual(translation.digest, hiddenDigest);
    assert.equal(update(translation, patch, diffs), false);

    visible = false;
    assert.equal(update(translation, patch, diffs), true);
    assert.equal(translation.removed, true);
    assert.ok(translation.diffToFilePosition.size === 0);
  });
});

describe("comment position local diff fetching", () => {
  const path = "src/example.js";
  const nativePath = toNativePathSep(path);
  const workdir = nodePath.resolve("comment-position-worktree");
  let container, requests, repository, notify;

  function setProps(props) {
    container.props = { ...container.props, ...props };
    container.state = reconcile(container.state, container.props.commentThreads);
    container.didUpdate();
  }

  function translations() {
    container.render();
    return container.props.children.mock.calls.at(-1).arguments[0];
  }

  function resolve(index) {
    const request = requests[index];
    request.resolve(new Map(request.paths.map((filePath) => [filePath, []])));
    return Promise.resolve();
  }

  beforeEach(async (t) => {
    requests = [];
    repository = {
      core: {},
      getWorkingDirectoryPath: () => workdir,
      onDidUpdate: t.mock.fn(),
      getDiffsForFilePaths: t.mock.fn((paths, revision, { signal }) => {
        let resolve;
        const promise = new Promise((resolvePromise) => (resolve = resolvePromise));
        requests.push({ paths, revision, signal, resolve });
        return promise;
      }),
    };
    t.mock.method(lumine.fileWatchClient, "watchDirectory", () => ({
      ready: Promise.resolve(),
      onDidChange(callback) {
        notify = callback;
        return new Disposable();
      },
      onDidInvalidate: () => new Disposable(),
      onDidError: () => new Disposable(),
      dispose() {},
    }));
    container = createViewModel(CommentPositioningContainer, {
      ...CommentPositioningContainer.defaultProps,
      commentThreads: threadsAt(path, [1]),
      localRepository: repository,
      prCommitSha: "old-sha",
      multiFilePatch: visiblePatch({ hunks: [{ newStartLine: 10, lines: [" ten"] }] }),
      children: t.mock.fn((translations) => translations),
    });
    container.state = reconcile(container.state, container.props.commentThreads);
    container.didMount();
    await Promise.resolve();
  });

  afterEach(() => container.willDestroy());

  it("keeps fetch paths stable across renders and comment position changes", async () => {
    await resolve(0);
    assert.equal(translations().get(nativePath).diffToFilePosition.get(1), 10);

    setProps({ commentThreads: threadsAt(path, [1, 2]) });
    assert.equal(translations().get(nativePath).rawPositions.size, 2);
    assert.equal(requests.length, 1);
    assert.equal(repository.onDidUpdate.mock.callCount(), 0);
  });

  it("cancels old-SHA diffs and waits for the current comparison", async () => {
    setProps({
      prCommitSha: "new-sha",
      multiFilePatch: visiblePatch({ hunks: [{ newStartLine: 20, lines: [" twenty"] }] }),
    });
    assert.equal(requests[0].signal.aborted, true);
    await resolve(0);
    assert.equal(requests[1].revision, "new-sha");
    assert.equal(translations().has(nativePath), false);
    assert.equal(container.state.translationsByFile.get(nativePath).digest, null);
    await resolve(1);
    assert.equal(translations().get(nativePath).diffToFilePosition.get(1), 20);
  });

  it("cancels a comparison whose entire file set is no longer required", async () => {
    const nextPath = "src/other.js";
    setProps({ commentThreads: threadsAt(nextPath, [1]) });
    assert.equal(requests[0].signal.aborted, true);
    await resolve(0);
    assert.ok(translations().size === 0);
    assert.deepEqual(requests[1].paths, [toNativePathSep(nextPath)]);
    await resolve(1);
    assert.equal(translations().has(toNativePathSep(nextPath)), true);
  });

  it("drops the previous repository results while the new repository loads", async () => {
    await resolve(0);
    assert.equal(translations().size, 1);
    setProps({ localRepository: { ...repository } });
    assert.ok(translations().size === 0);
    assert.equal(requests.length, 1);
    await Promise.resolve();
    assert.equal(requests.length, 2);
  });

  it("invalidates cached and pending local translations on algorithm changes", async () => {
    const key = "git.diffAlgorithm";
    const previous = lumine.config.get(key);
    try {
      await resolve(0);
      const other = "src/other.js";
      setProps({ commentThreads: [...threadsAt(path, [1]), ...threadsAt(other, [1])] });
      assert.equal(translations().size, 1);
      lumine.config.set(key, previous === "histogram" ? "patience" : "histogram");
      assert.equal(requests[1].signal.aborted, true);
      assert.deepEqual(requests[2].paths, [nativePath, toNativePathSep(other)]);
      await resolve(1);
      assert.ok(translations().size === 0);
      await resolve(2);
      assert.equal(translations().size, 2);
      container.willDestroy();
    } finally {
      lumine.config.set(key, previous);
    }
    assert.equal(requests.length, 3);
  });

  it("refreshes only affected comment paths after a worktree change", async () => {
    await resolve(0);
    const otherPath = toNativePathSep("src/other.js");
    setProps({ commentThreads: [...threadsAt(path, [1]), ...threadsAt(otherPath, [1])] });
    assert.deepEqual(requests[1].paths, [otherPath]);
    await resolve(1);
    const otherTranslation = translations().get(otherPath);

    notify([{ action: "updated", path: nodePath.join(workdir, "unrelated.js") }]);
    assert.equal(requests.length, 2);
    notify([{ action: "updated", path: nodePath.join(workdir, nativePath) }]);
    assert.deepEqual(requests[2].paths, [nativePath]);
    assert.equal(translations().get(otherPath), otherTranslation);
    await resolve(2);

    notify([
      {
        action: "renamed",
        path: nodePath.join(workdir, "lib"),
        oldPath: nodePath.join(workdir, "src"),
      },
    ]);
    assert.deepEqual(requests[3].paths, [nativePath, otherPath]);
    container.willDestroy();
    assert.equal(requests[3].signal.aborted, true);
  });
});

describe("working-tree comment diff batches", () => {
  it("isolates an oversized file and still attaches other diffs to their literal paths", async (t) => {
    const largePath = toNativePathSep("src/large.js");
    const smallPath = toNativePathSep("src/[small].js");
    const small = { oldPath: null, newPath: "src/[small].js", hunks: [] };
    const oversized = Object.assign(new Error("Diff exceeds its budget"), {
      code: "ERR_GIT_DIFF_TOO_LARGE",
    });
    const core = {
      isDestroyed: () => false,
      getDiff: t.mock.fn(async ({ paths }) => {
        if (paths.includes(largePath)) throw oversized;
        return { files: [small] };
      }),
    };
    const repository = new LocalRepository("/repo", core);
    const { signal } = new AbortController();

    try {
      const result = await repository.getDiffsForFilePaths([largePath, smallPath], "head", {
        signal,
      });
      assert.deepEqual(
        core.getDiff.mock.calls.map((call) => call.arguments).map(([options]) => options.paths),
        [[largePath, smallPath], [largePath], [smallPath]],
      );
      assert.partialDeepStrictEqual(core.getDiff.mock.calls.at(-1).arguments[0], {
        signal,
        detectRenames: false,
        format: "structured",
      });
      assert.deepEqual(result.get(largePath), []);
      assert.deepEqual(result.get(smallPath), [small]);
    } finally {
      repository.destroy();
    }
  });
});
