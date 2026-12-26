/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";

function isCloseTo(actual, expected, precision = 2) {
  if (actual === null || expected === null) throw new TypeError("Expected numbers");
  if (Math.abs(expected) === Infinity) return actual === expected;
  const scale = 10 ** (precision + 1);
  return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
}
import path from "path";
import { Disposable } from "lumine";
import { h, flushViews, createViewHost } from "../../spec/helpers/etch.js";
import PullRequestPatchContainer from "../../lib/containers/pr-patch-container.js";
import ChangedFiles from "../../lib/containers/pr-changed-files-container.js";
import RefHolder from "../../lib/models/ref-holder.js";
import { setDiffService } from "../../lib/diff-service.js";

function deferred() {
  let resolve;
  const promise = new Promise((finish) => (resolve = finish));
  return { promise, resolve };
}

function diff(version) {
  const lines = [
    "diff --git a/example.txt b/example.txt",
    "index 1234567..abcdef0 100644",
    "--- a/example.txt",
    "+++ b/example.txt",
  ];
  for (const section of [0, 1, 2]) {
    const start = section * 300 + 1;
    lines.push(`@@ -${start},40 +${start},40 @@ section ${section}`);
    for (let row = 0; row < 40; row++) {
      const suffix = "long content ".repeat(25);
      lines.push(`-old ${section}:${row} ${suffix}`);
      lines.push(`+new ${section}:${row} v${section === 1 ? version : 0} ${suffix}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

describe("mounted PR diff refreshes through the shared ChangesView", () => {
  let host,
    element,
    props,
    requests,
    patches,
    fetches,
    build,
    bridge,
    stylesheet,
    previousScrollPastEnd;
  let frame;

  beforeEach(async (t) => {
    patches = [];
    previousScrollPastEnd = lumine.config.inspect("editor.scrollPastEnd");
    await lumine.packages.activatePackage("language-text");
    const git = await lumine.packages.startPackage("git-panel");
    bridge = git.mainModule.provideDiff();
    setDiffService(bridge);
    stylesheet = lumine.themes.requireStylesheet(path.join(git.path, "styles", "main.css"));
    lumine.config.set("editor.scrollPastEnd", true);
    requests = [];
    const actualBuild = bridge.buildMultiFilePatch;
    build = t.mock.method(bridge, "buildMultiFilePatch", (...args) => {
      const patch = actualBuild(...args);
      patches.push(patch);
      return patch;
    });
    t.mock.method(window, "fetch", (url, options) => {
      const request = deferred();
      requests.push({ ...request, url, options });
      return request.promise;
    });
    fetches = t.mock.method(PullRequestPatchContainer.prototype, "fetchDiff");
    props = {
      owner: "owner",
      repo: "repo",
      number: 1,
      token: "token",
      endpoint: { getRestURI: (...parts) => `https://api.github.com/${parts.join("/")}` },
      workspace: lumine.workspace,
      commands: lumine.commands,
      config: lumine.config,
      keymaps: lumine.keymaps,
      tooltips: { add: () => new Disposable(), addComposite: () => new Disposable() },
      refEditor: new RefHolder(),
      refPatchController: new RefHolder(),
      refPatchView: new RefHolder(),
      localRepository: {},
    };
    element = document.createElement("div");
    element.style.cssText = "display: flex; width: 1000px; height: 340px;";
    globalThis.attachToDOM(element);
    host = createViewHost(element);
    await flushViews(() => host.update(h(ChangedFiles, props)));
  });

  afterEach(async () => {
    cancelAnimationFrame(frame);
    await host?.destroy();
    element?.remove();
    for (const patch of patches) patch.dispose();
    stylesheet?.dispose();
    if (previousScrollPastEnd.overrideValue !== undefined)
      lumine.config.set("editor.scrollPastEnd", previousScrollPastEnd.overrideValue);
    else lumine.config.unset("editor.scrollPastEnd");
    setDiffService(null);
  });

  function editors() {
    return Array.from(element.querySelectorAll("lumine-text-editor"), (node) => node.getModel());
  }

  async function settle() {
    for (let pass = 0; pass < 4; pass++) {
      await flushViews(() => {});
      const nodes = Array.from(element.querySelectorAll("lumine-text-editor"));
      const updates = nodes.map((node) => node.getNextUpdatePromise());
      for (const node of nodes) node.getComponent().scheduleUpdate();
      await Promise.all(updates);
    }
  }

  async function finish(index, version, status = 200) {
    const pending = fetches.mock.calls[index].result;
    requests[index].resolve({
      status,
      ok: status === 200,
      statusText: status === 304 ? "Not Modified" : "OK",
      headers: { get: () => `etag-${version}` },
      text: () => Promise.resolve(diff(version)),
    });
    await pending;
    await settle();
  }

  async function refresh() {
    props = { ...props, shouldRefetch: false };
    await flushViews(() => host.update(h(ChangedFiles, props)));
    props = { ...props, shouldRefetch: true };
    await flushViews(() => host.update(h(ChangedFiles, props)));
  }

  async function prepare(mode) {
    await finish(0, 1);
    if (mode === "side-by-side") {
      await flushViews(() => element.querySelector('[data-diff-view="side-by-side"]').click());
      await settle();
      props.refPatchController.get().refView.get().refSideBySide.get().releaseInitialScrollAnchor();
    }
    for (const editor of editors()) editor.setSoftWrapped(false);
    await settle();
    const editor = props.refEditor.get();
    const node = editor.getElement();
    const row = mode === "side-by-side" ? 50 : 100;
    node.setScrollTop(node.getComponent().pixelPositionBeforeBlocksForRow(row) + 7);
    // New visible rows can reset native display geometry. Wait for that
    // measurement before horizontal scroll synchronization resumes.
    await settle();
    node.setScrollLeft(180);
    await settle();
    return editors().map((editor) => ({
      editor,
      element: editor.getElement(),
      buffer: editor.getBuffer(),
      component: editor.getElement().getComponent(),
      top: editor.getElement().getScrollTop(),
      left: editor.getElement().getScrollLeft(),
    }));
  }

  function expectStable(previous, mode) {
    const current = editors();
    assert.equal(current.length, previous.length);
    previous.forEach((before, index) => {
      assert.equal(current[index] === before.editor, true);
      assert.equal(before.editor.isDestroyed(), false);
      if (!current[index]) return;
      assert.equal(current[index].getElement() === before.element, true);
      assert.equal(current[index].getBuffer() === before.buffer, true);
      assert.equal(current[index].isReadOnly(), true);
      assert.equal(current[index].getScrollPastEnd(), true);
      assert.ok(isCloseTo(current[index].getElement().getScrollTop(), before.top, 0));
      assert.ok(isCloseTo(current[index].getElement().getScrollLeft(), before.left, 0));
    });
    assert.equal(props.refPatchController.getOr(null)?.getDiffView(), mode);
    assert.equal(element.querySelector(".github-panel-Loader"), null);
  }

  function monitorPaints(previous) {
    const frames = [];
    const sample = () => {
      frames.push({
        editors: editors(),
        loading: Boolean(element.querySelector(".github-panel-Loader")),
        offsets: previous.map(({ component }) => [
          component.renderedScrollTop,
          component.renderedScrollLeft,
        ]),
      });
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    return () => {
      cancelAnimationFrame(frame);
      assert.ok(frames.length > 0);
      assert.equal(
        frames.every((paint) => !paint.loading),
        true,
      );
      previous.forEach((before, index) => {
        assert.equal(
          frames.every((paint) => paint.editors[index] === before.editor),
          true,
        );
        assert.ok(
          Math.max(...frames.map((paint) => Math.abs(paint.offsets[index][0] - before.top))) <= 1,
        );
        assert.ok(
          Math.max(...frames.map((paint) => Math.abs(paint.offsets[index][1] - before.left))) <= 1,
        );
      });
    };
  }

  for (const mode of ["unified", "side-by-side"]) {
    it(`copies the accepted ${mode} snapshot and viewport while its fresh network read is pending`, async () => {
      await prepare(mode);
      const view = props.refPatchView.get();
      const presentationState = view.capturePresentationState();
      const copySnapshot = view.captureCopySnapshot();
      const copiedElement = document.createElement("div");
      copiedElement.style.cssText = element.style.cssText;
      globalThis.attachToDOM(copiedElement);
      const copiedHost = createViewHost(copiedElement);
      const copiedProps = {
        ...props,
        copySnapshot,
        presentationState,
        refEditor: new RefHolder(),
        refPatchController: new RefHolder(),
        refPatchView: new RefHolder(),
      };
      try {
        await flushViews(() => copiedHost.update(h(ChangedFiles, copiedProps)));
        assert.equal(copySnapshot.isAvailable(), false);
        assert.equal(copiedProps.refPatchController.get().getDiffView(), mode);
        assert.notEqual(copiedProps.refEditor.get().getBuffer(), props.refEditor.get().getBuffer());
        assert.equal(copiedProps.refEditor.get().getText(), props.refEditor.get().getText());
        assert.deepEqual(
          copiedProps.refPatchView.get().capturePresentationState().selectionRanges,
          presentationState.selectionRanges,
        );
        assert.equal(requests.length, 2);
      } finally {
        await copiedHost.destroy();
        copySnapshot.dispose();
        copiedElement.remove();
      }
      assert.equal(props.refEditor.get().isDestroyed(), false);
    });

    // The full initial/held/304/200 cycle waits on several native paint barriers.
    // Keep the viewport assertions intact while allowing layout on loaded CI hosts.
    it(
      `keeps ${mode} editors and both offsets through held, 304 and changed 200 refreshes`,
      { timeout: 15000 },
      async (t) => {
        const previous = await prepare(mode);
        const first = patches[0];
        assert.equal(
          previous.every((entry) => entry.top > 0 && entry.left > 0),
          true,
        );
        const finishPaints = monitorPaints(previous);
        const changed = t.mock.fn();
        const subs = previous.map(({ buffer }) => buffer.onDidChangeText(changed));
        await refresh();
        await settle();
        expectStable(previous, mode);
        assert.equal(requests[1].options.headers["If-None-Match"], "etag-1");
        await finish(1, 1, 304);
        expectStable(previous, mode);
        assert.equal(changed.mock.callCount(), 0);
        assert.equal(build.mock.callCount(), 1);
        assert.equal(first.isDisposed(), false);
        for (const sub of subs) sub.dispose();

        await refresh();
        await settle();
        expectStable(previous, mode);
        await finish(2, 2);
        expectStable(previous, mode);
        finishPaints();
        assert.ok(props.refEditor.get().getText().includes("new 1:0 v2"));
        assert.ok(!props.refEditor.get().getText().includes("new 1:0 v1"));
        assert.equal(first.isDisposed(), true);
        assert.equal(patches.filter((patch) => !patch.isDisposed()).length, 1);
        assert.equal(element.querySelectorAll(".git-panel-HunkHeaderView").length, 3);
      },
    );
  }

  for (const changedContext of ["PR", "token"]) {
    it(`clears the prior resource on a changed ${changedContext} and rejects a late old response body`, async () => {
      const previous = await prepare("side-by-side");
      const first = patches[0];
      await refresh();
      const oldFetch = fetches.mock.calls[1].result;
      const oldBody = deferred();
      requests[1].resolve({
        status: 200,
        ok: true,
        headers: { get: () => "late-etag" },
        text: () => oldBody.promise,
      });
      await globalThis.flushMicrotasks();
      props = {
        ...props,
        ...(changedContext === "PR" ? { number: 2 } : { token: "replacement-token" }),
      };
      await flushViews(() => host.update(h(ChangedFiles, props)));
      await settle();
      assert.equal(editors().length, 0);
      assert.equal(element.querySelector(".github-panel-Loader") !== null, true);
      assert.equal(
        previous.every(({ editor, buffer }) => editor.isDestroyed() && buffer.isDestroyed()),
        true,
      );
      assert.equal(first.isDisposed(), true);
      assert.equal(requests[1].options.signal.aborted, true);
      assert.equal(requests[2].options.headers["If-None-Match"], undefined);
      await finish(2, 2);
      const latest = props.refEditor.get();
      oldBody.resolve(diff(3));
      await oldFetch;
      await settle();
      assert.equal(props.refEditor.get() === latest, true);
      assert.ok(latest.getText().includes("new 1:0 v2"));
      assert.ok(!latest.getText().includes("new 1:0 v3"));
      assert.equal(build.mock.callCount(), 2);
      assert.equal(patches.filter((patch) => !patch.isDisposed()).length, 1);
    });
  }
});
