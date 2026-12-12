/** @babel */
/** @jsx h */
import { h, flushViews, createViewHost, createViewModel } from "./helpers/etch.js";
import EditorCommentDecorationsController from "../lib/controllers/editor-comment-decorations-controller.js";
import { BareCommentDecorationsController } from "../lib/controllers/comment-decorations-controller.js";
import ReviewsView from "../lib/views/reviews-view.js";
import { checkoutStates } from "../lib/controllers/pr-checkout-controller.js";
import path from "node:path";

describe("review comments positioned in an editor", () => {
  const workdir = path.resolve("review-positions-worktree");
  const openPath = path.join(workdir, "src", "open.txt");
  const opened = { comments: [{ path: "src/open.txt" }], thread: { id: "open" } };
  const closed = { comments: [{ path: "src/closed.txt" }], thread: { id: "closed" } };

  function decorations(workspace, commentThreads) {
    const fork = { owner: { login: "owner" }, name: "repo" };
    return createViewModel(BareCommentDecorationsController, {
      renderPositions: jasmine.createSpy("renderPositions"),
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

  it("requests positions only for commented files open in an eligible editor", () => {
    const lookup = jasmine.createSpy("lookup").and.returnValue([]);
    const controller = decorations({ getTextEditorsForPath: lookup }, [opened, closed]);
    const { renderPositions } = controller.props;
    controller.render();
    expect(renderPositions).not.toHaveBeenCalled();

    lookup.and.callFake((filePath) => (filePath === openPath ? [{ getGrammar: () => ({}) }] : []));
    controller.render();
    expect(renderPositions.calls.mostRecent().args[0]).toEqual([opened]);
  });

  it("looks up each commented path once and shares positions across eligible splits", () => {
    const editorFor = (id) => ({
      id,
      getPath: () => openPath,
      getGrammar: () => ({}),
      isDestroyed: () => false,
    });
    const first = editorFor(1);
    const second = editorFor(2);
    const lookup = jasmine
      .createSpy("lookup")
      .and.callFake((filePath) => (filePath === openPath ? [first, second] : []));
    const threads = Array.from({ length: 200 }, (_, index) => ({
      comments: [{ path: "src/open.txt", id: `comment-${index}`, position: index }],
      thread: { id: `thread-${index}` },
    }));
    const minimized = { comments: [{ path: "hidden.txt", isMinimized: true }] };
    const controller = decorations({ getTextEditorsForPath: lookup }, [
      closed,
      ...threads,
      minimized,
      closed,
    ]);
    controller.render();
    expect(lookup.calls.allArgs()).toEqual([
      [path.join(workdir, "src", "closed.txt"), { exact: true }],
      [openPath, { exact: true }],
    ]);
    const [visible, render] = controller.props.renderPositions.calls.first().args;
    expect(visible).toEqual(threads);
    const translations = new Map([[path.join("src", "open.txt"), {}]]);
    expect(render(translations).filter(Boolean)).toHaveSize(2);
    first.getPath = () => path.resolve("other-worktree", "src", "open.txt");
    second.isDestroyed = () => true;
    expect(render(translations).filter(Boolean)).toHaveSize(0);
    first.getPath = () => openPath;
    controller.props.repoData.workingDirectoryPath = path.resolve("other-worktree");
    controller.render();
    expect(render(translations).filter(Boolean)).toHaveSize(0);
  });

  it("omits source editor decorations for None", async () => {
    const pkg = await lumine.packages.activatePackage("language-text");
    await pkg.resourceLoadPromise;
    const grammar = lumine.grammars.grammarForId("text.plain");
    const source = await lumine.workspace.open();
    source.getBuffer().setPath(openPath);
    source.setGrammar(grammar);
    const controller = decorations(lumine.workspace, [opened]);
    controller.render();
    controller.didMount();
    const invalidate = spyOn(controller, "invalidate");
    try {
      expect(controller.openEditorsForPath(openPath)).toEqual([source]);
      const unrelated = lumine.workspace.buildTextEditor();
      lumine.workspace.getActivePane().addItem(unrelated);
      unrelated.getBuffer().setPath(path.join(workdir, "other.txt"));
      unrelated.setGrammar(grammar);
      unrelated.destroy();
      expect(invalidate).not.toHaveBeenCalled();
      source.setGrammar(lumine.grammars.nullGrammar);
      expect(invalidate).toHaveBeenCalled();
      expect(controller.openEditorsForPath(openPath)).toEqual([]);
      source.setGrammar(grammar);
      expect(controller.openEditorsForPath(openPath)).toEqual([source]);
      invalidate.calls.reset();
      source.getBuffer().setPath(path.join(workdir, "moved.txt"));
      expect(invalidate).toHaveBeenCalled();
      expect(controller.openEditorsForPath(openPath)).toEqual([]);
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
    jasmine.attachToDOM(editor.getElement());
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
    expect(commentMarkers()[0].getBufferRange().start.row).toBe(1);

    await flushViews(async () => editor.getBuffer().insert([0, 0], "inserted\n"));
    await render({ ...props, number: 2 });

    expect(commentMarkers()[0].getBufferRange().start.row).toBe(2);
    const gutter = editor
      .getDecorations({ type: "gutter" })
      .find((decoration) =>
        decoration.getProperties().class.includes("github-panel-editorCommentGutterIcon"),
      );
    expect(gutter.getMarker().getBufferRange().start.row).toBe(2);
  });

  it("repositions the comment when a refreshed diff changes its file row", async () => {
    await render();
    props.commentTranslationsForPath.diffToFilePosition.set(1, 4);
    await render();

    expect(commentMarkers()[0].getBufferRange().start.row).toBe(3);
  });

  it("removes decorations when the thread disappears without a digest change", async () => {
    await render();
    const original = commentMarkers()[0];
    await render({ ...props, threadsForPath: [] });

    expect(commentMarkers()).toEqual([]);
    expect(original.isDestroyed()).toBe(true);
  });

  it("omits a comment whose local file translation is unavailable", async () => {
    props.commentTranslationsForPath.fileTranslations = new Map();
    await render();

    expect(commentMarkers()).toEqual([]);
  });

  it("omits a comment whose source line was deleted locally", async () => {
    props.commentTranslationsForPath.fileTranslations = new Map([
      [2, { newPosition: 1, invalidated: true }],
    ]);
    await render();

    expect(commentMarkers()).toEqual([]);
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
    expect(view(new Map()).getTranslatedPosition(rootComment)).toEqual({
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

    expect(view(translations).getTranslatedPosition(rootComment)).toEqual({
      lineNumber: null,
      positionText: "outdated",
    });
  });
});
