/** @babel */
/** @jsx h */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { h, flushViews, createViewHost, createViewModel } from "../../spec/helpers/etch.js";
import EditorCommentDecorationsController from "../../lib/controllers/editor-comment-decorations-controller.js";
import { BareCommentDecorationsController } from "../../lib/controllers/comment-decorations-controller.js";
import ReviewsView from "../../lib/views/reviews-view.js";
import { checkoutStates } from "../../lib/controllers/pr-checkout-controller.js";
import path from "node:path";

describe("review comments positioned in an editor", () => {
  const workdir = path.resolve("review-positions-worktree");
  const openPath = path.join(workdir, "src", "open.txt");
  const opened = { comments: [{ path: "src/open.txt" }], thread: { id: "open" } };
  const closed = { comments: [{ path: "src/closed.txt" }], thread: { id: "closed" } };

  function decorations(t, workspace, commentThreads) {
    const fork = { owner: { login: "owner" }, name: "repo" };
    return createViewModel(BareCommentDecorationsController, {
      renderPositions: t.mock.fn(),
      workspace,
      commentThreads,
      pullRequests: [{ number: 1, headRepository: fork, repository: fork, headRefName: "branch" }],
      repoData: {
        workingDirectoryPath: workdir,
        branches: {
          getHeadBranch: () => ({
            getPush: () => ({ getRemoteName: () => "origin", getShortRemoteRef: () => "branch" }),
          }),
        },
        remotes: { withName: () => ({ getOwner: () => "owner", getRepo: () => "repo" }) },
      },
    });
  }

  it("requests positions only for commented files open in an eligible editor", (t) => {
    const lookup = t.mock.fn(
      ((value) => () => {
        return value;
      })([]),
    );
    const controller = decorations(t, { getTextEditorsForPath: lookup }, [opened, closed]);
    const { renderPositions } = controller.props;
    controller.render();
    assert.equal(renderPositions.mock.callCount(), 0);

    lookup.mock.mockImplementation((filePath) =>
      filePath === openPath ? [{ getGrammar: () => ({}) }] : [],
    );
    controller.render();
    assert.deepEqual(renderPositions.mock.calls.at(-1).arguments[0], [opened]);
  });

  it("looks up each commented path once and shares positions across eligible splits", (t) => {
    const editorFor = (id) => ({
      id,
      getPath: () => openPath,
      getGrammar: () => ({}),
      isDestroyed: () => false,
    });
    const first = editorFor(1);
    const second = editorFor(2);
    const lookup = t.mock.fn((filePath) => (filePath === openPath ? [first, second] : []));
    const threads = Array.from({ length: 200 }, (_, index) => ({
      comments: [{ path: "src/open.txt", id: `comment-${index}`, position: index }],
      thread: { id: `thread-${index}` },
    }));
    const minimized = { comments: [{ path: "hidden.txt", isMinimized: true }] };
    const controller = decorations(t, { getTextEditorsForPath: lookup }, [
      closed,
      ...threads,
      minimized,
      closed,
    ]);
    controller.render();
    assert.deepEqual(
      lookup.mock.calls.map((call) => call.arguments),
      [
        [path.join(workdir, "src", "closed.txt"), { exact: true }],
        [openPath, { exact: true }],
      ],
    );
    const [visible, render] = controller.props.renderPositions.mock.calls.at(0).arguments;
    assert.deepEqual(visible, threads);
    const translations = new Map([[path.join("src", "open.txt"), {}]]);
    assert.equal(
      ((item) => item.size ?? item.length ?? Object.keys(item).length)(
        render(translations).filter(Boolean),
      ),
      2,
    );
    first.getPath = () => path.resolve("other-worktree", "src", "open.txt");
    second.isDestroyed = () => true;
    assert.equal(
      ((item) => item.size ?? item.length ?? Object.keys(item).length)(
        render(translations).filter(Boolean),
      ),
      0,
    );
    first.getPath = () => openPath;
    controller.props.repoData.workingDirectoryPath = path.resolve("other-worktree");
    controller.render();
    assert.equal(
      ((item) => item.size ?? item.length ?? Object.keys(item).length)(
        render(translations).filter(Boolean),
      ),
      0,
    );
  });

  it("omits source editor decorations for None", async (t) => {
    const pkg = await lumine.packages.activatePackage("language-text");
    await pkg.resourceLoadPromise;
    const grammar = lumine.grammars.grammarForId("text.plain");
    const source = await lumine.workspace.open();
    source.getBuffer().setPath(openPath);
    source.setGrammar(grammar);
    const controller = decorations(t, lumine.workspace, [opened]);
    controller.render();
    controller.didMount();
    const invalidate = t.mock.method(controller, "invalidate", () => {});
    try {
      assert.deepEqual(controller.openEditorsForPath(openPath), [source]);
      const unrelated = lumine.workspace.buildTextEditor();
      lumine.workspace.getActivePane().addItem(unrelated);
      unrelated.getBuffer().setPath(path.join(workdir, "other.txt"));
      unrelated.setGrammar(grammar);
      unrelated.destroy();
      assert.equal(invalidate.mock.callCount(), 0);
      source.setGrammar(lumine.grammars.nullGrammar);
      assert.ok(invalidate.mock.callCount() > 0);
      assert.deepEqual(controller.openEditorsForPath(openPath), []);
      source.setGrammar(grammar);
      assert.deepEqual(controller.openEditorsForPath(openPath), [source]);
      invalidate.mock.resetCalls();
      source.getBuffer().setPath(path.join(workdir, "moved.txt"));
      assert.ok(invalidate.mock.callCount() > 0);
      assert.deepEqual(controller.openEditorsForPath(openPath), []);
    } finally {
      controller.willDestroy();
      source.destroy();
    }
  });

  let editor, container, root, props;

  beforeEach(() => {
    editor = lumine.workspace.buildTextEditor();
    editor.setText("first\nsecond\nthird\nfourth\nfifth\n");
    editor.addGutter({ name: "github-comment-icon" });
    globalThis.attachToDOM(editor.getElement());
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createViewHost(container);
    props = {
      editor,
      workspace: lumine.workspace,
      threadsForPath: [{ rootCommentID: "comment", threadID: "thread", position: 1 }],
      commentTranslationsForPath: {
        diffToFilePosition: new Map([[1, 2]]),
        fileTranslations: null,
        removed: false,
        digest: null,
      },
    };
  });

  afterEach(async () => {
    await flushViews(async () => root.destroy());
    editor.destroy();
    container.remove();
  });

  async function render(nextProps = props) {
    props = nextProps;
    await flushViews(async () => root.update(<EditorCommentDecorationsController {...props} />));
  }

  function commentMarkers() {
    return editor
      .getDecorations({ class: "github-panel-editorCommentHighlight" })
      .map((d) => d.getMarker());
  }

  it("keeps a comment on its tracked line after an unsaved edit and a review rerender", async () => {
    await render();
    assert.equal(commentMarkers()[0].getBufferRange().start.row, 1);

    await flushViews(async () => editor.getBuffer().insert([0, 0], "inserted\n"));
    await render({ ...props, number: 2 });

    assert.equal(commentMarkers()[0].getBufferRange().start.row, 2);
    const gutter = editor
      .getDecorations({ type: "gutter" })
      .find((decoration) =>
        decoration.getProperties().class.includes("github-panel-editorCommentGutterIcon"),
      );
    assert.equal(gutter.getMarker().getBufferRange().start.row, 2);
  });

  it("repositions the comment when a refreshed diff changes its file row", async () => {
    await render();
    props.commentTranslationsForPath.diffToFilePosition.set(1, 4);
    await render();

    assert.equal(commentMarkers()[0].getBufferRange().start.row, 3);
  });

  it("removes decorations when the thread disappears without a digest change", async () => {
    await render();
    const original = commentMarkers()[0];
    await render({ ...props, threadsForPath: [] });

    assert.deepEqual(commentMarkers(), []);
    assert.equal(original.isDestroyed(), true);
  });

  it("omits a comment whose local file translation is unavailable", async () => {
    props.commentTranslationsForPath.fileTranslations = new Map();
    await render();

    assert.deepEqual(commentMarkers(), []);
  });

  it("omits a comment whose source line was deleted locally", async () => {
    props.commentTranslationsForPath.fileTranslations = new Map([
      [2, { newPosition: 1, invalidated: true }],
    ]);
    await render();

    assert.deepEqual(commentMarkers(), []);
  });
});

describe("review comment navigation positions", () => {
  const rootComment = { path: "a.txt", position: 1 };

  function view(translations) {
    return createViewModel(ReviewsView, {
      commentTranslations: translations,
      checkoutOp: { why: () => checkoutStates.CURRENT },
    });
  }

  it("marks a comment outdated when its file no longer has a diff translation", () => {
    assert.deepEqual(view(new Map()).getTranslatedPosition(rootComment), {
      lineNumber: null,
      positionText: "outdated",
    });
  });

  it("does not navigate to a locally deleted comment line", () => {
    const translations = new Map([
      [
        "a.txt",
        {
          diffToFilePosition: new Map([[1, 2]]),
          fileTranslations: new Map([[2, { newPosition: 1, invalidated: true }]]),
        },
      ],
    ]);

    assert.deepEqual(view(translations).getTranslatedPosition(rootComment), {
      lineNumber: null,
      positionText: "outdated",
    });
  });
});
