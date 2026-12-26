/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, flushViews } from "../../spec/helpers/etch.js";
import PullRequestPatchContainer from "../../lib/containers/pr-patch-container.js";
import { setDiffService } from "../../lib/diff-service.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function diff(version) {
  return `diff --git a/example.txt b/example.txt\nindex 1234567..abcdef0 100644\n--- a/example.txt\n+++ b/example.txt\n@@ -1 +1 @@\n-old value\n+new value ${version}\n`;
}

describe("mounted PR patch snapshot ownership", () => {
  let actualBuild, container, requests, patches, bridge, build, fetches, ChangesView, props;

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    const git = await lumine.packages.startPackage("git-panel");
    bridge = git.mainModule.provideDiff();
    setDiffService(bridge);
    ChangesView = bridge.ChangesView;
    patches = [];
    requests = [];
    actualBuild = bridge.buildMultiFilePatch;
    build = t.mock.method(bridge, "buildMultiFilePatch", (...args) => {
      const patch = actualBuild(...args);
      patches.push(patch);
      return patch;
    });
    t.mock.method(window, "fetch", (_url, options) => {
      const response = deferred();
      requests.push({ ...response, signal: options.signal });
      return response.promise;
    });
    fetches = t.mock.method(PullRequestPatchContainer.prototype, "fetchDiff");
    props = {
      owner: "owner",
      repo: "repo",
      number: 1,
      token: "token",
      endpoint: { getRestURI: (...parts) => `https://api.github.com/${parts.join("/")}` },
      children: (_error, patch) =>
        patch
          ? h(ChangesView, {
              multiFilePatch: patch,
              readOnly: true,
              workspace: lumine.workspace,
              commands: lumine.commands,
              config: lumine.config,
              keymaps: lumine.keymaps,
              tooltips: { add: () => ({ dispose() {} }), addComposite: () => ({ dispose() {} }) },
              stagingStatus: "unstaged",
              selectedRows: new Set(),
              selectionMode: "hunk",
              selectedRowsChanged() {},
              toggleRows() {},
              discardRows() {},
              toggleFile() {},
              toggleModeChange() {},
              toggleSymlinkChange() {},
              openFile() {},
              surface() {},
              undoLastDiscard() {},
              diveIntoMirrorPatch() {},
            })
          : h("span", {}, "loading"),
    };
    container = new PullRequestPatchContainer(props);
    globalThis.attachToDOM(container.element);
  });

  afterEach(async () => {
    await container?.destroy();
    await flushViews(() => {});
    for (const patch of patches) patch.dispose();
    setDiffService(null);
  });

  async function finish(index, text, status = 200) {
    const pending = fetches.mock.calls[index].result;
    requests[index].resolve({
      status,
      ok: status === 200,
      statusText: status === 304 ? "Not Modified" : "OK",
      headers: { get: () => "etag" },
      text: () => Promise.resolve(text),
    });
    await pending;
    await flushViews(() => {});
    return container.state.multiFilePatch;
  }

  async function refresh() {
    await flushViews(() => container.update({ ...props, refetch: false }));
    await flushViews(() => container.update({ ...props, refetch: true }));
  }

  it(
    "releases superseded snapshots over 20 refreshes and closes the final native buffer",
    { timeout: 15000 },
    async () => {
      await finish(0, diff(0));
      const editor = container.element.querySelector("lumine-text-editor").getModel();
      const buffer = editor.getBuffer();
      for (let cycle = 1; cycle <= 20; cycle++) {
        await refresh();
        await finish(cycle, diff(cycle));
        assert.equal(patches.filter((patch) => !patch.isDisposed()).length, 1);
        assert.equal(container.ownedPatches.size, 1);
        assert.equal(container.element.querySelector("lumine-text-editor").getModel(), editor);
        assert.equal(editor.getBuffer(), buffer);
        assert.ok(
          container.element
            .querySelector("lumine-text-editor")
            .getModel()
            .getText()
            .includes(`new value ${cycle}`),
        );
      }
      await container.destroy();
      assert.equal(editor.isDestroyed(), true);
      assert.equal(buffer.isDestroyed(), true);
      assert.equal(
        patches.every((patch) => patch.isDisposed()),
        true,
      );
      assert.equal(
        patches.every((patch) => patch.getBuffer().isDestroyed()),
        true,
      );
      assert.equal(container.ownedPatches.size, 0);
    },
  );

  it("preserves the cached snapshot through a 304 and a failed refresh", async () => {
    const first = await finish(0, diff(0));
    await refresh();
    const reused = await finish(1, null, 304);
    assert.equal(reused, first);
    assert.equal(first.isDisposed(), false);
    assert.equal(build.mock.callCount(), 1);
    await refresh();
    const pending = fetches.mock.calls.at(-1).result;
    requests[2].resolve({ status: 503, ok: false, statusText: "Unavailable" });
    await pending;
    await flushViews(() => {});
    assert.equal(container.state.last.patch, first);
    assert.equal(first.isDisposed(), false);
    assert.equal(container.ownedPatches.size, 1);
    await container.destroy();
    assert.equal(first.getBuffer().isDestroyed(), true);
  });

  it("releases the old resource before a changed PR finishes loading", async () => {
    const first = await finish(0, diff(0));
    props = { ...props, number: 2 };
    await flushViews(() => container.update(props));
    assert.equal(first.getBuffer().isDestroyed(), true);
    assert.equal(container.state.last.patch, null);
    await finish(1, diff(1));
    assert.equal(patches.filter((patch) => !patch.isDisposed()).length, 1);
  });

  it("releases a built snapshot rejected by a context switch before publication", async () => {
    const original = actualBuild;
    build.mock.mockImplementation((...args) => {
      const patch = original(...args);
      patches.push(patch);
      props = { ...props, number: 2 };
      void container.update(props);
      return patch;
    });
    await finish(0, diff(0));
    assert.equal(patches.length, 1);
    assert.equal(patches[0].isDisposed(), true);
    assert.equal(patches[0].getBuffer().isDestroyed(), true);
    assert.equal(container.state.multiFilePatch, null);
    await finish(1, diff(1));
  });

  it("retains a mounted consumer until it releases its independent lease", async () => {
    const patch = await finish(0, diff(0));
    const lease = patch.retain();
    await container.destroy();
    assert.equal(patch.isDisposed(), false);
    assert.equal(patch.getBuffer().isDestroyed(), false);
    lease.dispose();
    assert.equal(patch.isDisposed(), true);
    assert.equal(patch.getBuffer().isDestroyed(), true);
  });

  it("aborts a body after destruction without constructing a retained snapshot", async () => {
    const pending = fetches.mock.calls.at(-1).result;
    const body = deferred();
    requests[0].resolve({
      status: 200,
      ok: true,
      headers: { get: () => "etag" },
      text: () => body.promise,
    });
    await globalThis.flushMicrotasks();
    await container.destroy();
    assert.equal(requests[0].signal.aborted, true);
    body.resolve(diff(0));
    await pending;
    assert.equal(build.mock.callCount(), 0);
    assert.equal(container.ownedPatches.size, 0);
  });

  it("respects an explicit zero rendering threshold", async () => {
    props = { ...props, largeDiffThreshold: 0 };
    container.props = props;
    const patch = await finish(0, diff(0));
    assert.equal(patch.getFilePatches()[0].getRenderStatus().isVisible(), false);
  });
});
