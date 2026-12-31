import View, { h, Fragment } from "../etch/view.js";
import { CompositeDisposable, TextEditor } from "lumine";
import path from "path";
import EditorCommentDecorationsController from "./editor-comment-decorations-controller.js";
import itemUris from "../items/pane-item-uris.js";
import dockPaneItems from "../items/dock-pane-items.js";
import Gutter from "../lumine/gutter.js";
import Commands, { Command } from "../lumine/commands.js";
import { toNativePathSep, isCheckedOutPullRequest } from "../helpers.js";
export class BareCommentDecorationsController extends View {
  constructor(props, context) {
    super(props, context);
    this.subscriptions = new CompositeDisposable();
    this.threadsByPath = new Map();
    this.initialize();
  }
  didMount() {
    const { workspace } = this.props;
    this.subscriptions.add(
      workspace.onDidAddTextEditor(({ textEditor }) => {
        if (this.threadsByPath.has(textEditor.getPath())) this.invalidate();
      }),
      workspace.onDidDestroyPaneItem(({ item }) => {
        if (item instanceof TextEditor && this.threadsByPath.has(item.getPath())) this.invalidate();
      }),
      workspace.observeTextEditorBuffers((buffer) => {
        let filePath = buffer.getPath();
        return new CompositeDisposable(
          buffer.onDidChangeLanguageMode(() => {
            if (this.threadsByPath.has(filePath)) this.invalidate();
          }),
          buffer.onDidChangePath(() => {
            const previous = filePath;
            filePath = buffer.getPath();
            if (this.threadsByPath.has(previous) || this.threadsByPath.has(filePath))
              this.invalidate();
          }),
        );
      }),
    );
  }
  willDestroy() {
    this.threadsByPath.clear();
    this.subscriptions.dispose();
  }
  render() {
    this.threadsByPath.clear();
    // The command registration comes first and unconditionally: it is in a
    // menu, and a menu item whose command exists only when a pull request
    // happens to be checked out looks broken rather than unavailable. Both
    // early returns below leave it in place, and openReviewsTab says why it
    // declined.
    const commands = h(
      Commands,
      {
        registry: this.props.commands,
        target: "lumine-workspace",
        environment: this.props.environment,
      },
      h(Command, {
        command: "github-panel:open-reviews-tab",
        isAvailable: () => this.props.pullRequests.length > 0,
        description: "Open the review comments of the pull request being viewed.",
        callback: this.openReviewsTab,
        environment: this.props.environment,
      }),
    );
    if (this.props.pullRequests.length === 0) {
      return h("span", { style: { display: "contents" } }, commands);
    }
    const pullRequest = this.props.pullRequests[0];

    // only show comment decorations if we're on a checked out pull request
    // otherwise, we'd have no way of knowing which comments to show.
    if (
      !isCheckedOutPullRequest(
        this.props.repoData.branches,
        this.props.repoData.remotes,
        pullRequest,
      )
    ) {
      return h("span", { style: { display: "contents" } }, commands);
    }
    const workdirPath = this.props.repoData.workingDirectoryPath;
    const visibleThreads = [];
    const openEditors = [];
    for (const entry of this.props.commentThreads) {
      const { comments, thread } = entry;
      if (comments.every((comment) => comment.isMinimized)) continue;
      const root = comments[0];
      const nativeRelPath = toNativePathSep(root.path);
      const filePath = path.join(workdirPath, nativeRelPath);
      // Remember closed paths too, so another thread never repeats the lookup
      // and opening the first eligible editor triggers a fresh render.
      if (!this.threadsByPath.has(filePath)) {
        const editors = this.openEditorsForPath(filePath);
        const threads = editors.length ? [] : null;
        this.threadsByPath.set(filePath, threads);
        for (const editor of editors)
          openEditors.push({ editor, filePath, nativeRelPath, threads });
      }
      const threads = this.threadsByPath.get(filePath);
      if (!threads) continue;
      visibleThreads.push(entry);
      threads.push({
        rootCommentID: root.id,
        threadID: thread.id,
        position: root.position,
      });
    }
    return h(
      "span",
      { style: { display: "contents" } },
      h(
        Fragment,
        null,
        commands,
        visibleThreads.length > 0 &&
          this.props.renderPositions(visibleThreads, (translationsByPath) =>
            openEditors.map(({ editor, filePath, nativeRelPath, threads }) => {
              if (
                this.threadsByPath.get(filePath) !== threads ||
                editor.isDestroyed() ||
                editor.getPath() !== filePath ||
                editor.getGrammar() === lumine.grammars.nullGrammar
              )
                return null;
              const translations = translationsByPath?.get(nativeRelPath);
              if (!translations) return null;
              return h(
                Fragment,
                { key: `github-panel-editor-decoration-${editor.id}` },
                h(Gutter, {
                  name: "github-comment-icon",
                  priority: 1,
                  className: "comment",
                  editor,
                  type: "decorated",
                  environment: this.props.environment,
                }),
                h(EditorCommentDecorationsController, {
                  endpoint: this.props.endpoint,
                  owner: this.props.owner,
                  repo: this.props.repo,
                  number: pullRequest.number,
                  workdir: workdirPath,
                  workspace: this.props.workspace,
                  editor,
                  fileName: filePath,
                  headSha: pullRequest.headRefOid,
                  threadsForPath: threads,
                  commentTranslationsForPath: translations,
                  environment: this.props.environment,
                }),
              );
            }),
          ),
      ),
    );
  }
  openEditorsForPath(filePath) {
    return this.props.workspace
      .getTextEditorsForPath(filePath, { exact: true })
      .filter((editor) => editor.getGrammar() !== lumine.grammars.nullGrammar);
  }
  openReviewsTab = () => {
    const [pullRequest] = this.props.pullRequests;
    if (!pullRequest) {
      lumine.notifications.addWarning("GitHub: no pull request to review", {
        detail: "Check out a branch with an open pull request first.",
      });
      return null;
    }
    const uri = itemUris.buildReviewsURI({
      host: this.props.endpoint.getHost(),
      owner: this.props.owner,
      repo: this.props.repo,
      number: pullRequest.number,
      workdir: this.props.repoData.workingDirectoryPath,
    });
    return dockPaneItems.revealReviews(this.props.workspace, uri);
  };
}
export default BareCommentDecorationsController;
