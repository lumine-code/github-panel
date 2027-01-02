import View, { h, Fragment, iconClasses } from "../etch/view.js";
import path from "path";
import cx from "classnames";
import { CompositeDisposable, TextBuffer } from "lumine";
import Tooltip from "../lumine/tooltip.js";
import Commands, { Command } from "../lumine/commands.js";
import LumineTextEditor from "../lumine/lumine-text-editor.js";
import { getDataFromGithubUrl } from "./issueish-link.js";
import EmojiReactionsController from "../controllers/emoji-reactions-controller.js";
import { checkoutStates } from "../controllers/pr-checkout-controller.js";
import GithubDotcomMarkdown from "./github-dotcom-markdown.js";
import PatchPreviewView from "./patch-preview-view.js";
import ReviewCommentView from "./review-comment-view.js";
import ActionableReviewView from "./actionable-review-view.js";
import CheckoutButton from "./checkout-button.js";
import Octicon from "../lumine/octicon.js";
import Timeago from "./timeago.js";
import RefHolder from "../models/ref-holder.js";
import { fitsInput, inputError, COMMENT_LIMIT } from "../input-budget.js";
import { toNativePathSep, GHOST_USER } from "../helpers.js";
const authorAssociationText = {
  MEMBER: "Member",
  OWNER: "Owner",
  COLLABORATOR: "Collaborator",
  CONTRIBUTOR: "Contributor",
  FIRST_TIME_CONTRIBUTOR: "First-time contributor",
  FIRST_TIMER: "First-timer",
  NONE: null,
};

export function reviewContextKey(props) {
  const environment = props.environment || {};
  const endpoint = environment.endpoint || props.endpoint;
  return JSON.stringify([
    endpoint?.getGraphQLRoot?.() || props.host || "",
    props.viewer?.id || "",
    props.pullRequest?.id || "",
    props.owner || "",
    props.repo || "",
    props.number ?? "",
    props.workdir || "",
  ]);
}

export default class ReviewsView extends View {
  constructor(props, children) {
    super(props, children);
    this.rootHolder = new RefHolder();
    this.replyHolders = new Map();
    this.replyBuffers = new Map();
    this.replyValidity = new Map();
    this.replyOverBudget = new Map();
    this.replyChangeSubscriptions = new Map();
    this.replyButtons = new Map();
    this.replySubmissions = new Map();
    this.draftGeneration = 0;
    this.threadHolders = new Map();
    this.state = {
      isRefreshing: false,
    };
    this.subs = new CompositeDisposable();
    this.initialize();
  }
  update(props, children) {
    if (this.destroyed) return Promise.resolve();
    if (reviewContextKey(this.props) !== reviewContextKey(props)) {
      for (const id of this.replyBuffers.keys()) this.releaseReplyBuffer(id);
      this.threadHolders.clear();
      this.pendingThread = props.scrollToThreadID;
      this.draftGeneration++;
    } else if (this.props.environment?.token !== props.environment?.token) {
      // Reauthentication keeps this account's draft, but detaches callbacks
      // belonging to requests issued with its previous credentials.
      for (const [id, submission] of this.replySubmissions) {
        submission.changes.dispose();
        this.subs.remove(submission.changes);
        this.replySubmissions.delete(id);
      }
    }
    return super.update(props, children);
  }
  didMount() {
    this.pendingThread = this.props.scrollToThreadID;
    this.revealPendingThread();
  }
  didUpdate(prevProps) {
    if (this.props.scrollToThreadID !== prevProps.scrollToThreadID)
      this.pendingThread = this.props.scrollToThreadID;
    this.revealPendingThread();
    const current = new Set(this.props.commentThreads.map(({ thread }) => thread.id));
    for (const id of this.threadHolders.keys()) {
      if (!current.has(id)) this.threadHolders.delete(id);
    }
    const count = this.replyBuffers.size;
    for (const id of this.replyBuffers.keys()) {
      if (current.has(id)) continue;
      this.releaseReplyBuffer(id);
    }
    if (count !== this.replyBuffers.size) this.invalidateReplyAvailability(false);
  }
  willDestroy() {
    this.revealObserver?.disconnect();
    this.revealObserver = null;
    this.subs.dispose();
    for (const id of this.replyBuffers.keys()) this.releaseReplyBuffer(id);
    this.threadHolders.clear();
  }
  releaseReplyBuffer(threadID) {
    const changes = this.replyChangeSubscriptions.get(threadID);
    changes?.dispose();
    if (changes) this.subs.remove(changes);
    this.replyChangeSubscriptions.delete(threadID);
    this.replyValidity.delete(threadID);
    this.replyOverBudget.delete(threadID);
    this.replyButtons.delete(threadID);
    const submission = this.replySubmissions.get(threadID);
    if (submission) {
      submission.changes.dispose();
      this.subs.remove(submission.changes);
      this.replySubmissions.delete(threadID);
    }
    const buffer = this.replyBuffers.get(threadID);
    if (buffer && !buffer.isDestroyed()) buffer.release();
    this.replyBuffers.delete(threadID);
    this.replyHolders.delete(threadID);
  }
  getReplyBuffer(threadID) {
    let buffer = this.replyBuffers.get(threadID);
    if (!buffer) {
      buffer = new TextBuffer();
      buffer.retain();
      this.replyBuffers.set(threadID, buffer);
      this.replyValidity.set(threadID, false);
      this.replyOverBudget.set(threadID, false);
      const changes = buffer.onDidChange(() => {
        const oversized = !fitsInput(buffer, COMMENT_LIMIT);
        const valid = !oversized && buffer.getText().trim().length > 0;
        if (this.replyOverBudget.get(threadID) !== oversized) {
          this.replyOverBudget.set(threadID, oversized);
          this.invalidate();
        }
        if (this.replyValidity.get(threadID) === valid) return;
        this.replyValidity.set(threadID, valid);
        this.invalidateReplyAvailability(false);
      });
      this.replyChangeSubscriptions.set(threadID, changes);
      this.subs.add(changes);
    }
    return buffer;
  }

  // tabIndex so the keymap's `.github-panel-Reviews` block can fire. The host
  // pane item is a bare div, so without it activating the tab leaves
  // document.activeElement outside the panel and the bindings only work once
  // something inside has been clicked. `.github-panel-GitHub` does the same.
  render() {
    return h(
      "div",
      { className: "github-panel-Reviews", tabIndex: "-1", ref: this.rootHolder.setter },
      this.renderCommands(),
      this.renderHeader(),
      h(
        "div",
        { className: "github-panel-Reviews-list" },
        this.renderReviewSummaries(),
        this.renderReviewCommentThreads(),
      ),
    );
  }
  renderCommands() {
    return h(
      Fragment,
      null,
      h(
        Commands,
        {
          registry: this.props.commands,
          target: this.rootHolder,
          environment: this.props.environment,
        },
        h(Command, {
          command: "github-panel:more-context",
          description: "Show more unchanged lines around each reviewed hunk.",
          callback: this.props.moreContext,
          environment: this.props.environment,
        }),
        h(Command, {
          command: "github-panel:less-context",
          description: "Show fewer unchanged lines around each reviewed hunk.",
          callback: this.props.lessContext,
          environment: this.props.environment,
        }),
      ),
      h(
        Commands,
        {
          registry: this.props.commands,
          target: this.rootHolder,
          environment: this.props.environment,
        },
        h(Command, {
          command: "github-panel:submit-comment",
          description: "Post the comment written above as a review comment.",
          isAvailable: (event) => this.canSubmitCurrentComment(event),
          callback: this.submitCurrentComment,
          environment: this.props.environment,
        }),
      ),
    );
  }
  renderHeader() {
    const refresh = () => {
      if (this.state.isRefreshing) {
        return;
      }
      this.updateState({
        isRefreshing: true,
      });
      const sub = this.props.refetch(() => {
        this.subs.remove(sub);
        this.updateState({
          isRefreshing: false,
        });
      });
      this.subs.add(sub);
    };
    return h(
      "header",
      { className: "github-panel-Reviews-topHeader" },
      h("span", { className: iconClasses("comment-discussion") }),
      h(
        "span",
        { className: "github-panel-Reviews-headerTitle" },
        "Reviews for\xA0",
        h(
          "span",
          { className: "github-panel-Reviews-clickable", onClick: this.props.openPR },
          this.props.owner,
          "/",
          this.props.repo,
          "#",
          this.props.number,
        ),
      ),
      h("button", {
        type: "button",
        className: cx(
          `github-panel-Reviews-headerButton github-panel-Reviews-clickable ${iconClasses("repo-sync")}`,
          { refreshing: this.state.isRefreshing },
        ),
        attributes: { "aria-label": "Refresh reviews" },
        onClick: refresh,
      }),
      h(CheckoutButton, {
        checkoutOp: this.props.checkoutOp,
        classNamePrefix: "github-panel-Reviews-checkoutButton--",
        classNames: ["github-panel-Reviews-headerButton"],
        environment: this.props.environment,
      }),
    );
  }
  renderEmptyState() {
    const { number, repo, owner } = this.props;
    // TODO: open the review flow in Lumine instead of on github.com
    const pullRequestURL = `https://www.github.com/${owner}/${repo}/pull/${number}/files/`;
    return h(
      "div",
      { className: "github-panel-Reviews-emptyState" },
      h("img", {
        src: "lumine://github-panel/img/mona.svg",
        alt: "Mona the octocat in spaaaccee",
        className: "github-panel-Reviews-emptyImg",
      }),
      h("div", { className: "github-panel-Reviews-emptyText" }, "This pull request has no reviews"),
      h(
        "button",
        { className: "github-panel-Reviews-emptyCallToActionButton btn" },
        h("a", { href: pullRequestURL }, "Start a new review"),
      ),
    );
  }
  renderReviewSummaries() {
    if (this.props.summaries.length === 0) {
      return this.renderEmptyState();
    }
    const toggle = (evt) => {
      evt.preventDefault();
      if (this.props.summarySectionOpen) {
        this.props.hideSummaries();
      } else {
        this.props.showSummaries();
      }
    };
    return h(
      "details",
      { className: "github-panel-Reviews-section summaries", open: this.props.summarySectionOpen },
      h(
        "summary",
        { className: "github-panel-Reviews-header", onClick: toggle },
        h("span", { className: "github-panel-Reviews-title" }, "Summaries"),
      ),
      h(
        "main",
        { className: "github-panel-Reviews-container" },
        this.props.summaries.map(this.renderReviewSummary),
      ),
    );
  }
  renderReviewSummary = (review) => {
    const reviewTypes = (type) => {
      return (
        {
          APPROVED: {
            icon: "check",
            copy: "approved these changes",
          },
          COMMENTED: {
            icon: "comment",
            copy: "commented",
          },
          CHANGES_REQUESTED: {
            icon: "alert",
            copy: "requested changes",
          },
        }[type] || {
          icon: "",
          copy: "",
        }
      );
    };
    const { icon, copy } = reviewTypes(review.state);

    // filter non actionable empty summary comments from this view
    if (review.state === "PENDING" || (review.state === "COMMENTED" && review.bodyHTML === "")) {
      return null;
    }
    const author = review.author || GHOST_USER;
    return h(
      "div",
      { className: "github-panel-ReviewSummary", key: review.id },
      h(ActionableReviewView, {
        originalContent: review,
        confirm: this.props.confirm,
        commands: this.props.commands,
        contentUpdater: this.props.updateSummary,
        render: (showActionsMenu) => {
          return h(
            Fragment,
            null,
            h(
              "header",
              { className: "github-panel-Review-header" },
              h(
                "div",
                { className: "github-panel-Review-header-authorData" },
                h("span", { className: `github-panel-ReviewSummary-icon ${iconClasses(icon)}` }),
                h("img", {
                  className: "github-panel-ReviewSummary-avatar",
                  src: author.avatarUrl || null,
                  alt: author.login,
                }),
                h(
                  "a",
                  { className: "github-panel-ReviewSummary-username", href: author.url },
                  author.login,
                ),
                h("span", { className: "github-panel-ReviewSummary-type" }, copy),
                this.renderEditedLink(review),
                this.renderAuthorAssociation(review),
              ),
              h(Timeago, {
                className: "github-panel-ReviewSummary-timeAgo",
                time: review.submittedAt,
                displayStyle: "short",
                environment: this.props.environment,
              }),
              h(Octicon, {
                icon: "ellipses",
                className: "github-panel-Review-actionsMenu",
                onClick: (event) => showActionsMenu(event, review, author),
                environment: this.props.environment,
              }),
            ),
            h(
              "main",
              { className: "github-panel-ReviewSummary-comment" },
              h(GithubDotcomMarkdown, {
                html: review.bodyHTML,
                switchToIssueish: this.props.openIssueish,
                openIssueishLinkInNewTab: this.openIssueishLinkInNewTab,
                environment: this.props.environment,
              }),
              h(EmojiReactionsController, {
                reactable: review,
                tooltips: this.props.tooltips,
                reportRelayError: this.props.reportRelayError,
                environment: this.props.environment,
              }),
            ),
          );
        },
        environment: this.props.environment,
      }),
    );
  };
  renderReviewCommentThreads() {
    const commentThreads = this.props.commentThreads;
    if (commentThreads.length === 0) {
      return null;
    }
    const resolvedThreads = commentThreads.filter((pair) => pair.thread.isResolved);
    const unresolvedThreads = commentThreads.filter((pair) => !pair.thread.isResolved);
    const toggleComments = (evt) => {
      evt.preventDefault();
      if (this.props.commentSectionOpen) {
        this.props.hideComments();
      } else {
        this.props.showComments();
      }
    };
    return h(
      "details",
      { className: "github-panel-Reviews-section comments", open: this.props.commentSectionOpen },
      h(
        "summary",
        { className: "github-panel-Reviews-header", onClick: toggleComments },
        h("span", { className: "github-panel-Reviews-title" }, "Comments"),
        h(
          "span",
          { className: "github-panel-Reviews-progress" },
          h(
            "span",
            { className: "github-panel-Reviews-count" },
            "Resolved",
            " ",
            h("span", { className: "github-panel-Reviews-countNr" }, resolvedThreads.length),
            " of",
            " ",
            h(
              "span",
              { className: "github-panel-Reviews-countNr" },
              resolvedThreads.length + unresolvedThreads.length,
            ),
          ),
          h("progress", {
            className: "github-panel-Reviews-progessBar",
            value: resolvedThreads.length,
            max: resolvedThreads.length + unresolvedThreads.length,
          }),
        ),
      ),
      unresolvedThreads.length > 0 &&
        h(
          "main",
          { className: "github-panel-Reviews-container" },
          unresolvedThreads.map(this.renderReviewCommentThread),
        ),
      resolvedThreads.length > 0 &&
        h(
          "details",
          { className: "github-panel-Reviews-section resolved-comments", open: true },
          h(
            "summary",
            { className: "github-panel-Reviews-header" },
            h("span", { className: "github-panel-Reviews-title" }, "Resolved"),
          ),
          h(
            "main",
            { className: "github-panel-Reviews-container" },
            resolvedThreads.map(this.renderReviewCommentThread),
          ),
        ),
    );
  }
  renderReviewCommentThread = (commentThread) => {
    const { comments, thread } = commentThread;
    const rootComment = comments[0];
    if (!rootComment) {
      return null;
    }
    let threadHolder = this.threadHolders.get(thread.id);
    if (!threadHolder) {
      threadHolder = new RefHolder();
      this.threadHolders.set(thread.id, threadHolder);
    }
    const nativePath = toNativePathSep(rootComment.path);
    const { dir, base } = path.parse(nativePath);
    const { lineNumber, positionText } = this.getTranslatedPosition(rootComment);
    const refJumpToFileButton = new RefHolder();
    const jumpToFileDisabledLabel = "Checkout this pull request to enable Jump To File.";
    const elementId = `review-thread-${thread.id}`;
    const navButtonClasses = [
      "github-panel-Review-navButton",
      "icon",
      {
        outdated: !lineNumber,
      },
    ];
    const openFileClasses = cx(lumine.icons.classNameFor("code"), ...navButtonClasses);
    const openDiffClasses = cx(lumine.icons.classNameFor("diff"), ...navButtonClasses);
    const isOpen = this.props.threadIDsOpen.has(thread.id);
    const isHighlighted = this.props.highlightedThreadIDs.has(thread.id);
    const toggle = (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (isOpen) {
        this.props.hideThreadID(thread.id);
      } else {
        this.props.showThreadID(thread.id);
      }
    };
    const author = rootComment.author || GHOST_USER;
    return h(
      "details",
      {
        ref: threadHolder.setter,
        className: cx("github-panel-Review", {
          resolved: thread.isResolved,
          "github-panel-Review--highlight": isHighlighted,
        }),
        key: elementId,
        id: elementId,
        open: isOpen,
      },
      h(
        "summary",
        { className: "github-panel-Review-reference", onClick: toggle },
        dir && h("span", { className: "github-panel-Review-path" }, dir),
        h("span", { className: "github-panel-Review-file" }, dir ? path.sep : "", base),
        h("span", { className: "github-panel-Review-lineNr" }, positionText),
        h("img", {
          className: "github-panel-Review-referenceAvatar",
          src: author.avatarUrl || null,
          alt: author.login,
        }),
        h(Timeago, {
          className: "github-panel-Review-referenceTimeAgo",
          time: rootComment.createdAt,
          displayStyle: "short",
          environment: this.props.environment,
        }),
      ),
      isOpen &&
        h(
          Fragment,
          null,
          h(
            "nav",
            { className: "github-panel-Review-nav" },
            h(
              "button",
              {
                className: openFileClasses,
                onClick: this.openFile,
                disabled: this.props.checkoutOp.isEnabled() || !lineNumber,
                ref: refJumpToFileButton.setter,
                attributes: { "data-path": nativePath, "data-line": lineNumber },
              },
              "Jump To File",
            ),
            h(
              "button",
              {
                className: openDiffClasses,
                disabled: !this.props.multiFilePatch,
                onClick: this.openDiff,
                attributes: { "data-path": nativePath, "data-line": rootComment.position },
              },
              "Open Diff",
            ),
            this.props.checkoutOp.isEnabled() &&
              h(Tooltip, {
                manager: this.props.tooltips,
                target: refJumpToFileButton,
                title: jumpToFileDisabledLabel,
                showDelay: 200,
                environment: this.props.environment,
              }),
          ),
          h(
            "div",
            { className: "github-panel-Review-context" },
            rootComment.position !== null && this.props.multiFilePatch
              ? h(PatchPreviewView, {
                  multiFilePatch: this.props.multiFilePatch,
                  fileName: nativePath,
                  diffRow: rootComment.position,
                  maxRowCount: this.props.contextLines,
                  config: this.props.config,
                  workspace: this.props.workspace,
                  commands: this.props.commands,
                  keymaps: this.props.keymaps,
                  tooltips: this.props.tooltips,
                  environment: this.props.environment,
                })
              : h("p", { className: "text-subtle" }, "Diff context is unavailable."),
          ),
          this.renderThread({ thread, comments }),
        ),
    );
  };
  renderThread = ({ thread, comments }) => {
    let replyHolder = this.replyHolders.get(thread.id);
    if (!replyHolder) {
      replyHolder = new RefHolder();
      this.replyHolders.set(thread.id, replyHolder);
    }
    const lastComment = comments[comments.length - 1];
    const isPosting = this.props.postingToThreadID != null || this.replySubmissions.has(thread.id);
    return h(
      Fragment,
      null,
      h(
        "main",
        { className: "github-panel-Review-comments" },
        comments.map((comment) => {
          return h(ReviewCommentView, {
            key: comment.id,
            comment,
            openIssueish: this.props.openIssueish,
            openIssueishLinkInNewTab: this.openIssueishLinkInNewTab,
            tooltips: this.props.tooltips,
            reportRelayError: this.props.reportRelayError,
            renderEditedLink: this.renderEditedLink,
            renderAuthorAssociation: this.renderAuthorAssociation,
            isPosting,
            confirm: this.props.confirm,
            commands: this.props.commands,
            updateComment: this.props.updateComment,
            environment: this.props.environment,
          });
        }),
        h(
          "div",
          {
            className: cx("github-panel-Review-reply", {
              "github-panel-Review-reply--disabled": isPosting,
            }),
            attributes: { "data-thread-id": thread.id },
          },
          h(LumineTextEditor, {
            key: `reply-${this.draftGeneration}-${thread.id}`,
            buffer: this.getReplyBuffer(thread.id),
            placeholderText: "Reply...",
            lineNumberGutterVisible: false,
            softWrapped: true,
            autoHeight: true,
            input: true,
            readOnly: isPosting,
            refModel: replyHolder,
            environment: this.props.environment,
          }),
          inputError(this.getReplyBuffer(thread.id), COMMENT_LIMIT, "Comment") &&
            h(
              "span",
              { className: "text-error", role: "alert" },
              inputError(this.getReplyBuffer(thread.id), COMMENT_LIMIT, "Comment").message,
            ),
        ),
      ),
      thread.isResolved &&
        h(
          "div",
          { className: "github-panel-Review-resolvedText" },
          "This conversation was marked as resolved",
          thread.resolvedBy?.login ? ` by @${thread.resolvedBy.login}` : ".",
        ),
      h(
        "footer",
        { className: "github-panel-Review-footer" },
        h(
          "button",
          {
            className: "github-panel-Review-replyButton btn btn-primary",
            ref: (element) =>
              element
                ? this.replyButtons.set(thread.id, element)
                : this.replyButtons.delete(thread.id),
            title: "Add your comment",
            disabled: isPosting || !this.replyValidity.get(thread.id),
            onClick: () => this.submitReply(replyHolder, thread, lastComment),
          },
          "Comment",
        ),
        this.renderResolveButton(thread),
      ),
    );
  };
  renderResolveButton = (thread) => {
    if (thread.isResolved) {
      return h(
        "button",
        {
          className: `github-panel-Review-resolveButton btn ${iconClasses("check")}`,
          title: "Unresolve conversation",
          onClick: () => this.resolveUnresolveThread(thread),
        },
        "Unresolve conversation",
      );
    } else {
      return h(
        "button",
        {
          className: `github-panel-Review-resolveButton btn ${iconClasses("check")}`,
          title: "Resolve conversation",
          onClick: () => this.resolveUnresolveThread(thread),
        },
        "Resolve conversation",
      );
    }
  };
  renderEditedLink(entity) {
    if (!entity.lastEditedAt) {
      return null;
    } else {
      return h(
        "span",
        { className: "github-panel-Review-edited" },
        "\xA0•\xA0",
        h("a", { className: "github-panel-Review-edited", href: entity.url }, "edited"),
      );
    }
  }
  renderAuthorAssociation(entity) {
    const text = authorAssociationText[entity.authorAssociation];
    if (!text) {
      return null;
    }
    return h("span", { className: "github-panel-Review-authorAssociationBadge badge" }, text);
  }
  openFile = (evt) => {
    if (!this.props.checkoutOp.isEnabled()) {
      const target = evt.currentTarget;
      this.props.openFile(target.dataset.path, target.dataset.line);
    }
  };
  openDiff = (evt) => {
    const target = evt.currentTarget;
    this.props.openDiff(target.dataset.path, parseInt(target.dataset.line, 10));
  };
  openIssueishLinkInNewTab = (evt) => {
    const { repoOwner, repoName, issueishNumber } = getDataFromGithubUrl(evt.target.dataset.url);
    return this.props.openIssueish(repoOwner, repoName, issueishNumber);
  };
  submitReply(_replyHolder, thread, lastComment) {
    const existing = this.replySubmissions.get(thread.id);
    if (existing) return existing.promise;
    const buffer = this.replyBuffers.get(thread.id);
    if (this.destroyed || !buffer || buffer.isDestroyed()) return Promise.resolve(false);
    if (!fitsInput(buffer, COMMENT_LIMIT)) return Promise.resolve(false);
    const body = buffer.getText();
    if (!body.trim()) return Promise.resolve(false);
    const submission = {
      buffer,
      body,
      source: buffer.getTextSnapshot(),
      context: reviewContextKey(this.props),
      changed: false,
    };
    submission.changes = buffer.onDidChange(() => {
      submission.changed = true;
    });
    this.subs.add(submission.changes);
    this.replySubmissions.set(thread.id, submission);
    this.invalidateReplyAvailability();
    const complete = () => {
      submission.changes.dispose();
      this.subs.remove(submission.changes);
      if (this.replySubmissions.get(thread.id) === submission)
        this.replySubmissions.delete(thread.id);
      this.invalidateReplyAvailability();
    };
    const didSubmitComment = () => {
      // The draft is owned by this view, not by a possibly collapsed editor.
      // An edit made while HTTP was pending belongs to a newer draft revision.
      if (
        this.destroyed ||
        this.replySubmissions.get(thread.id) !== submission ||
        this.replyBuffers.get(thread.id) !== buffer ||
        buffer.isDestroyed() ||
        reviewContextKey(this.props) !== submission.context ||
        submission.changed ||
        !buffer.getTextSnapshot().equals(submission.source)
      )
        return;
      buffer.setText("");
    };
    try {
      submission.promise = Promise.resolve(
        this.props.addSingleComment(
          submission.body,
          thread.id,
          lastComment.id,
          lastComment.path,
          lastComment.position,
          { didSubmitComment },
        ),
      ).finally(complete);
      return submission.promise;
    } catch (error) {
      complete();
      throw error;
    }
  }
  submitCurrentComment = (evt) => {
    const current = this.replyForEvent(evt);
    if (!current || !this.canSubmitCurrentComment(evt)) return null;
    evt.stopPropagation();
    const { thread, comments } = current;
    const threadID = thread.id;
    const replyHolder = this.replyHolders.get(threadID);
    return this.submitReply(replyHolder, thread, comments[comments.length - 1]);
  };
  replyForEvent(event) {
    const reply = (event.target ?? event.currentTarget)?.closest?.(".github-panel-Review-reply");
    const root = this.rootHolder.getOr(null);
    if (!reply || !root?.contains(reply)) return null;
    return (
      this.props.commentThreads.find(({ thread }) => thread.id === reply.dataset.threadId) ?? null
    );
  }
  canSubmitCurrentComment(event) {
    const current = this.replyForEvent(event);
    if (!current?.comments.length) return false;
    const id = current.thread.id;
    return Boolean(
      this.replyValidity.get(id) &&
      this.props.postingToThreadID == null &&
      !this.replySubmissions.has(id),
    );
  }
  invalidateReplyAvailability(render = true) {
    for (const [id, button] of this.replyButtons) {
      button.disabled =
        this.props.postingToThreadID != null ||
        this.replySubmissions.has(id) ||
        !this.replyValidity.get(id);
    }
    const target = this.rootHolder.getOr(null);
    if (target) this.props.commands?.invalidateAvailability?.({ target });
    if (render && !this.destroyed) void this.invalidate();
  }
  getTranslatedPosition(rootComment) {
    let lineNumber, positionText;
    const translations = this.props.commentTranslations;
    const isCheckedOutPullRequest = this.props.checkoutOp.why() === checkoutStates.CURRENT;
    if (translations === null) {
      lineNumber = null;
      positionText = "";
    } else if (rootComment.position === null) {
      lineNumber = null;
      positionText = "outdated";
    } else {
      const translationsForFile = translations.get(path.normalize(rootComment.path));
      lineNumber =
        translationsForFile?.diffToFilePosition.get(parseInt(rootComment.position, 10)) ?? null;
      if (translationsForFile?.fileTranslations && isCheckedOutPullRequest && lineNumber !== null) {
        const translated = translationsForFile.fileTranslations.get(lineNumber);
        lineNumber =
          translated && !translated.invalidated && translated.newPosition > 0
            ? translated.newPosition
            : null;
      }
      positionText = lineNumber ?? "outdated";
    }
    return {
      lineNumber,
      positionText,
    };
  }

  revealPendingThread() {
    this.revealObserver?.disconnect();
    this.revealObserver = null;
    if (!this.pendingThread || this.destroyed) return;
    const element = this.threadHolders.get(this.pendingThread)?.getOr(null);
    if (!element) return;
    // A dock can finish loading the requested thread before it is attached
    // or while another tab is active. Only consume a jump with real geometry.
    if (!element.isConnected || !element.offsetHeight) {
      const observer = new element.ownerDocument.defaultView.ResizeObserver(([entry]) => {
        if (observer === this.revealObserver && entry.contentRect.height)
          this.revealPendingThread();
      });
      this.revealObserver = observer;
      observer.observe(element);
      return;
    }
    this.pendingThread = null;
    element.scrollIntoView({ block: "nearest", container: "nearest" });
  }
  async resolveUnresolveThread(thread) {
    if (thread.isResolved) {
      await this.props.unresolveThread(thread);
    } else {
      await this.props.resolveThread(thread);
    }
  }
}
