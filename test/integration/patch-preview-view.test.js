/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { h, flushViews, createViewHost } from "../../spec/helpers/etch.js";

const require = createRequire(import.meta.url);
describe("review patch previews", () => {
  let container, root, bridge, PatchPreviewView, patches, setDiffService;

  beforeEach(async () => {
    patches = [];
    root = null;
    container = null;
    const pkg = await lumine.packages.activatePackage("git-panel");
    bridge = pkg.mainModule.provideDiff();
    ({ setDiffService } = require("../../lib/diff-service"));
    setDiffService(bridge);
    const previewModule = require("../../lib/views/patch-preview-view");
    PatchPreviewView = previewModule.default || previewModule;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createViewHost(container);
  });

  afterEach(async () => {
    if (root) await flushViews(async () => root.destroy());
    container?.remove();
    for (const patch of patches) {
      patch.dispose();
    }
    setDiffService(null);
  });

  function replacementPatch(oldText = "prefix old suffix", newText = "prefix new suffix") {
    const rawDiff = [
      "diff --git a/example.txt b/example.txt",
      "--- a/example.txt",
      "+++ b/example.txt",
      "@@ -1,3 +1,3 @@",
      " context",
      `-${oldText}`,
      `+${newText}`,
      " tail",
      "",
    ].join("\n");
    const { filtered, removed } = bridge.filterDiff(rawDiff);
    const patch = bridge.buildMultiFilePatch(bridge.parseDiff(filtered), {
      removed,
      preserveOriginal: true,
    });
    patches.push(patch);
    return patch;
  }

  async function renderPreview(patch, maxRowCount = 2) {
    await flushViews(async () =>
      root.update(
        <PatchPreviewView
          multiFilePatch={patch}
          fileName="example.txt"
          diffRow={3}
          maxRowCount={maxRowCount}
          config={lumine.config}
        />,
      ),
    );
    return container.querySelector("lumine-text-editor").getModel();
  }

  function wordRanges(editor, kind) {
    const className = `git-panel-FilePatchView-word--${kind}`;
    const ranges = [];
    for (const [layer, decorations] of editor.decorationManager.layerDecorationsByMarkerLayer) {
      if ([...decorations].some((decoration) => decoration.getProperties().class === className)) {
        ranges.push(...layer.getMarkers().map((marker) => marker.getBufferRange().serialize()));
      }
    }
    return ranges;
  }

  async function setLayout(mode) {
    await flushViews(() => container.querySelector(`[data-diff-view="${mode}"]`).click());
  }

  function editorsBySide() {
    return Object.fromEntries(
      [...container.querySelectorAll("[data-diff-side]")].map((column) => [
        column.dataset.diffSide,
        column.querySelector("lumine-text-editor").getModel(),
      ]),
    );
  }

  it("defaults to Unified and switches review context to read-only aligned columns", async () => {
    const patch = replacementPatch();
    await renderPreview(patch, 4);
    const preview = container.querySelector(".github-panel-PatchPreviewView");
    assert.equal(preview.hasAttribute("data-context-menu-boundary"), true);
    assert.equal(
      container.querySelector('[data-diff-view="unified"]').classList.contains("selected"),
      true,
    );
    assert.equal(container.querySelector(".git-panel-FilePatchView-controlBlock"), null);

    await setLayout("side-by-side");
    const editors = editorsBySide();
    assert.equal(editors.old.getText(), "context\nprefix old suffix");
    assert.equal(editors.new.getText(), "context\nprefix new suffix");
    assert.equal(editors.old.isReadOnly(), true);
    assert.equal(editors.new.isReadOnly(), true);
    assert.equal(
      container.querySelector('button[title="Stage File"], button[title="Unstage File"]'),
      null,
    );
    assert.equal(
      container.querySelectorAll(".git-panel-SideBySidePatchView-sharedHeader").length,
      0,
    );
    const oldBuffer = editors.old.getBuffer();
    const newBuffer = editors.new.getBuffer();
    await setLayout("unified");
    assert.equal(oldBuffer.isDestroyed(), true);
    assert.equal(newBuffer.isDestroyed(), true);
    assert.equal(
      container.querySelector("lumine-text-editor").getModel().getText(),
      "context\nprefix old suffix\nprefix new suffix",
    );
  });

  it("preserves layout while changing review context and a refreshed patch", async () => {
    const patch = replacementPatch();
    await renderPreview(patch, 4);
    await setLayout("side-by-side");
    await renderPreview(patch, 1);
    assert.equal(editorsBySide().old.getText(), "");
    assert.equal(editorsBySide().new.getText(), "prefix new suffix");
    const next = replacementPatch("prefix old suffix", "prefix changed suffix");
    await renderPreview(next, 2);
    assert.equal(editorsBySide().old.getText(), "prefix old suffix");
    assert.equal(editorsBySide().new.getText(), "prefix changed suffix");
    assert.equal(
      container.querySelector('[data-diff-view="side-by-side"]').classList.contains("selected"),
      true,
    );
    const buffers = Object.values(editorsBySide()).map((editor) => editor.getBuffer());
    await flushViews(() => root.update(null));
    assert.equal(
      buffers.every((buffer) => buffer.isDestroyed()),
      true,
    );
    assert.equal(next.getBuffer().isDestroyed(), false);
  });

  it("renders the word layers supplied by the current git-panel.diff bridge", async () => {
    const patch = replacementPatch();
    const editor = await renderPreview(patch);

    assert.equal(editor.getText(), "prefix old suffix\nprefix new suffix");
    assert.deepEqual(wordRanges(editor, "deleted"), [
      [
        [0, 7],
        [0, 10],
      ],
    ]);
    assert.deepEqual(wordRanges(editor, "added"), [
      [
        [1, 7],
        [1, 10],
      ],
    ]);
  });

  it("clips word markers to the preview window when its context changes", async () => {
    const patch = replacementPatch();
    const editor = await renderPreview(patch);

    const sameEditor = await renderPreview(patch, 1);

    assert.equal(sameEditor, editor);
    assert.equal(editor.getText(), "prefix new suffix");
    assert.deepEqual(wordRanges(editor, "deleted"), []);
    assert.deepEqual(wordRanges(editor, "added"), [
      [
        [0, 7],
        [0, 10],
      ],
    ]);

    await renderPreview(patch, 3);

    assert.equal(editor.getText(), "context\nprefix old suffix\nprefix new suffix");
    assert.deepEqual(wordRanges(editor, "deleted"), [
      [
        [1, 7],
        [1, 10],
      ],
    ]);
    assert.deepEqual(wordRanges(editor, "added"), [
      [
        [2, 7],
        [2, 10],
      ],
    ]);
  });

  it("replaces the word ranges when a refreshed patch reuses the preview buffer", async () => {
    const initialPatch = replacementPatch();
    const editor = await renderPreview(initialPatch);
    const buffer = editor.getBuffer();
    const nextPatch = replacementPatch("prefix old suffix", "prefix old changed");

    await renderPreview(nextPatch);

    assert.equal(editor.getBuffer(), buffer);
    assert.deepEqual(wordRanges(editor, "deleted"), [
      [
        [0, 11],
        [0, 17],
      ],
    ]);
    assert.deepEqual(wordRanges(editor, "added"), [
      [
        [1, 11],
        [1, 18],
      ],
    ]);

    await renderPreview(replacementPatch("prefix old suffix", "prefix old suffix"));
    assert.deepEqual(wordRanges(editor, "deleted"), []);
    assert.deepEqual(wordRanges(editor, "added"), []);
  });

  it("releases temporary slices and its owned preview without destroying the source patch", async (t) => {
    const patch = replacementPatch();
    const slices = [];
    const getPreview = patch.createPreviewPatch.bind(patch);
    t.mock.method(patch, "createPreviewPatch", (...args) => {
      const slice = getPreview(...args);
      slices.push(slice.getBuffer());
      return slice;
    });
    const editor = await renderPreview(patch);
    const ownedBuffer = editor.getBuffer();

    await renderPreview(patch, 3);

    assert.equal(slices.length, 2);
    assert.equal(slices[0].isDestroyed(), true);
    assert.equal(slices[1].isDestroyed(), false);
    assert.equal(ownedBuffer.isDestroyed(), false);

    await flushViews(async () => root.update(null));

    assert.equal(editor.isDestroyed(), true);
    assert.equal(ownedBuffer.isDestroyed(), true);
    assert.equal(slices[1].isDestroyed(), true);
    assert.equal(patch.getBuffer().isDestroyed(), false);
    assert.equal(patch.getWordAdditionLayer().getMarkerCount(), 1);
  });

  it("keeps a borrowed source alive through re-windowing after its creator releases it", async () => {
    const patch = replacementPatch();
    const editor = await renderPreview(patch);
    patch.dispose();
    assert.equal(patch.isDisposed(), false);
    await renderPreview(patch, 4);
    assert.ok(editor.getText().includes("prefix new suffix"));
    await flushViews(() => root.update(null));
    assert.equal(patch.isDisposed(), true);
    assert.equal(patch.getBuffer().isDestroyed(), true);
  });
});
