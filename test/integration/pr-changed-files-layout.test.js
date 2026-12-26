/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Disposable } from "lumine";
import { h, flushViews, createViewHost } from "../../spec/helpers/etch.js";

const require = createRequire(import.meta.url);
function deferred() {
  let resolve;
  const promise = new Promise((yes) => (resolve = yes));
  return { promise, resolve };
}

function diff(version = 1) {
  return [
    "diff --git a/example.txt b/example.txt",
    "--- a/example.txt",
    "+++ b/example.txt",
    "@@ -1,3 +1,3 @@",
    " context",
    "-old value",
    `+new value ${version}`,
    " tail",
    "",
  ].join("\n");
}

describe("PR Changed Files diff layouts", () => {
  let host, element, view, props, bridge, setDiffService, requests, patches, navigation;
  let ChangedFiles, PatchContainer, RefHolder, fetches;

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    const git = await lumine.packages.startPackage("git-panel");
    bridge = git.mainModule.provideDiff();
    ({ setDiffService } = require("../../lib/diff-service"));
    setDiffService(bridge);
    const changedFilesModule = require("../../lib/containers/pr-changed-files-container");
    ChangedFiles = changedFilesModule.default || changedFilesModule;
    const patchContainerModule = require("../../lib/containers/pr-patch-container");
    PatchContainer = patchContainerModule.default || patchContainerModule;
    const refHolderModule = require("../../lib/models/ref-holder");
    RefHolder = refHolderModule.default || refHolderModule;
    requests = [];
    patches = [];
    navigation = new Set();
    const build = bridge.buildMultiFilePatch;
    t.mock.method(bridge, "buildMultiFilePatch", (...args) => {
      const patch = build(...args);
      patches.push(patch);
      return patch;
    });
    t.mock.method(window, "fetch", () => {
      const request = deferred();
      requests.push(request);
      return request.promise;
    });
    fetches = t.mock.method(PatchContainer.prototype, "fetchDiff");
    props = {
      owner: "owner",
      repo: "repo",
      number: 1,
      endpoint: { getRestURI: (...parts) => `https://api.github.com/${parts.join("/")}` },
      token: "token",
      workspace: lumine.workspace,
      commands: lumine.commands,
      config: lumine.config,
      keymaps: lumine.keymaps,
      tooltips: lumine.tooltips,
      localRepository: {
        stageFiles: t.mock.fn(),
        unstageFiles: t.mock.fn(),
        applyPatchToIndex: t.mock.fn(),
      },
      refEditor: new RefHolder(),
      refPatchController: new RefHolder(),
      onOpenFilesTab: (callback) => {
        navigation.add(callback);
        return new Disposable(() => navigation.delete(callback));
      },
      ref: (value) => {
        if (value) view = value;
      },
    };
    element = document.createElement("div");
    element.style.height = "500px";
    element.style.width = "900px";
    document.body.appendChild(element);
    host = createViewHost(element);
    await flushViews(() => host.update(h(ChangedFiles, props)));
  });

  afterEach(async () => {
    await flushViews(() => host?.destroy());
    element?.remove();
    patches.forEach((patch) => patch.dispose());
    setDiffService(null);
  });

  async function finish(index, version = 1, status = 200) {
    const pending = fetches.mock.calls[index].result;
    requests[index].resolve({
      status,
      ok: status === 200,
      statusText: status === 304 ? "Not Modified" : "OK",
      headers: { get: () => "etag" },
      text: () => Promise.resolve(diff(version)),
    });
    await pending;
    await flushViews(() => {});
    return patches[patches.length - 1];
  }

  async function setLayout(mode) {
    await flushViews(() => element.querySelector(`[data-diff-view="${mode}"]`).click());
  }

  async function refresh() {
    props = { ...props, shouldRefetch: true };
    await flushViews(() => host.update(h(ChangedFiles, props)));
  }

  function editor(side) {
    return element.querySelector(`[data-diff-side="${side}"] lumine-text-editor`).getModel();
  }

  function mutationCommands() {
    const target = element.querySelector("lumine-text-editor");
    return lumine.commands
      .findCommands({ target })
      .map(({ name }) => name)
      .filter((name) =>
        /^(?:git-panel:(?:discard-selected-lines|stage-file-mode-change|unstage-file-mode-change|stage-symlink-change|unstage-symlink-change)|core:confirm)$/.test(
          name,
        ),
      );
  }

  it("offers the shared header control and keeps remote diffs read-only in both layouts", async () => {
    await finish(0);
    assert.equal(
      element.querySelector(".git-panel-ChangesView-title").textContent,
      "Changed Files",
    );
    assert.equal(
      element.querySelector('[data-diff-view="unified"]').classList.contains("selected"),
      true,
    );
    assert.equal(element.querySelector(".git-panel-HunkHeaderView-stageButton"), null);
    assert.equal(
      element.querySelector('button[title="Stage File"], button[title="Unstage File"]'),
      null,
    );
    assert.deepEqual(mutationCommands(), []);
    assert.equal(props.refPatchController.get().getDiffView(), "unified");

    await setLayout("side-by-side");
    assert.equal(props.refPatchController.get().getDiffView(), "side-by-side");
    assert.equal(editor("old").getText(), "context\nold value\ntail");
    assert.equal(editor("new").getText(), "context\nnew value 1\ntail");
    assert.equal(editor("old").isReadOnly(), true);
    assert.equal(editor("new").isReadOnly(), true);
    assert.equal(
      element.querySelectorAll(".git-panel-SideBySidePatchView-sharedHeader--file").length,
      1,
    );
    assert.equal(element.querySelector(".git-panel-HunkHeaderView-stageButton"), null);
    assert.deepEqual(mutationCommands(), []);
    assert.equal(props.localRepository.applyPatchToIndex.mock.callCount(), 0);
  });

  it("keeps Side by Side and its native buffers through a refresh", async () => {
    const firstPatch = await finish(0);
    await setLayout("side-by-side");
    const previousEditors = [editor("old"), editor("new")];
    const previousBuffers = previousEditors.map((model) => model.getBuffer());
    await refresh();
    assert.equal(
      previousEditors.every((model) => model.isDestroyed()),
      false,
    );
    assert.equal(
      previousBuffers.every((buffer) => buffer.isDestroyed()),
      false,
    );
    assert.deepEqual([editor("old"), editor("new")], previousEditors);
    assert.equal(navigation.size, 1);
    const nextPatch = await finish(1, 2);
    assert.equal(firstPatch.isDisposed(), true);
    assert.deepEqual([editor("old"), editor("new")], previousEditors);
    assert.deepEqual(
      previousEditors.map((model) => model.getBuffer()),
      previousBuffers,
    );
    assert.ok(editor("new").getText().includes("new value 2"));
    assert.equal(props.refPatchController.get().getDiffView(), "side-by-side");
    assert.equal(navigation.size, 1);
    const currentBuffers = [editor("old").getBuffer(), editor("new").getBuffer()];
    await flushViews(() => host.update(null));
    assert.equal(nextPatch.isDisposed(), true);
    assert.equal(
      currentBuffers.every((buffer) => buffer.isDestroyed()),
      true,
    );
    assert.ok(navigation.size === 0);
    assert.equal(props.refPatchController.getOr(null), null);
    assert.equal(view.destroyed, true);
  });

  it("navigates from review Open Diff to the comment's current column", async () => {
    await finish(0);
    await setLayout("side-by-side");
    for (const callback of navigation)
      callback({ changedFilePath: "example.txt", changedFilePosition: 3 });
    await flushViews(() => {});
    assert.equal(editor("new").getCursorBufferPosition().row, 1);
    assert.equal(props.refEditor.get(), editor("new"));

    await setLayout("unified");
    for (const callback of navigation)
      callback({ changedFilePath: "example.txt", changedFilePosition: 2 });
    await flushViews(() => {});
    assert.equal(props.refEditor.get().getCursorBufferPosition().row, 1);
    assert.equal(navigation.size, 1);
  });

  it("preserves the selected layout when the PR is not modified", async () => {
    const patch = await finish(0);
    await setLayout("side-by-side");
    await refresh();
    await finish(1, 1, 304);
    assert.equal(patches.length, 1);
    assert.equal(patch.isDisposed(), false);
    assert.ok(editor("new").getText().includes("new value 1"));
    assert.equal(props.refPatchController.get().getDiffView(), "side-by-side");
  });
});
