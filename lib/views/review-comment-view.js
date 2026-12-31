import View, { h } from "../etch/view.js";
import cx from "classnames";
import RefHolder from "../models/ref-holder.js";
import Timeago from "./timeago.js";
import Octicon from "../lumine/octicon.js";
import GithubDotcomMarkdown from "./github-dotcom-markdown.js";
import EmojiReactionsController from "../controllers/emoji-reactions-controller.js";
import { GHOST_USER } from "../helpers.js";
import ActionableReviewView from "./actionable-review-view.js";
export default class ReviewCommentView extends View {
  constructor(props, children) {
    super(props, children);
    this.refEditor = new RefHolder();
    this.initialize();
  }
  render() {
    return h(ActionableReviewView, {
      originalContent: this.props.comment,
      isPosting: this.props.isPosting,
      confirm: this.props.confirm,
      commands: this.props.commands,
      contentUpdater: this.props.updateComment,
      render: this.renderComment,
      environment: this.props.environment,
    });
  }
  renderComment = (showActionsMenu) => {
    const comment = this.props.comment;
    if (comment.isMinimized) {
      return h(
        "div",
        {
          className: "github-panel-Review-comment github-panel-Review-comment--hidden",
          key: comment.id,
        },
        h(Octicon, {
          icon: "fold",
          className: "github-panel-Review-icon",
          environment: this.props.environment,
        }),
        h("em", null, "This comment was hidden"),
      );
    }
    const commentClass = cx("github-panel-Review-comment", {
      "github-panel-Review-comment--pending": comment.state === "PENDING",
    });
    const author = comment.author || GHOST_USER;
    return h(
      "div",
      { className: commentClass },
      h(
        "header",
        { className: "github-panel-Review-header" },
        h(
          "div",
          { className: "github-panel-Review-header-authorData" },
          h("img", {
            className: "github-panel-Review-avatar",
            src: author.avatarUrl || null,
            alt: author.login,
          }),
          h("a", { className: "github-panel-Review-username", href: author.url }, author.login),
          h(
            "a",
            { className: "github-panel-Review-timeAgo", href: comment.url },
            h(Timeago, {
              displayStyle: "long",
              time: comment.createdAt,
              environment: this.props.environment,
            }),
          ),
          this.props.renderEditedLink(comment),
          this.props.renderAuthorAssociation(comment),
          comment.state === "PENDING" &&
            h(
              "span",
              { className: "github-panel-Review-pendingBadge badge badge-warning" },
              "pending",
            ),
        ),
        h(Octicon, {
          icon: "ellipses",
          className: "github-panel-Review-actionsMenu",
          onClick: (event) => showActionsMenu(event, comment, author),
          environment: this.props.environment,
        }),
      ),
      h(
        "div",
        { className: "github-panel-Review-text" },
        h(GithubDotcomMarkdown, {
          html: comment.bodyHTML,
          switchToIssueish: this.props.openIssueish,
          openIssueishLinkInNewTab: this.props.openIssueishLinkInNewTab,
          environment: this.props.environment,
        }),
        h(EmojiReactionsController, {
          reactable: comment,
          tooltips: this.props.tooltips,
          reportRelayError: this.props.reportRelayError,
          environment: this.props.environment,
        }),
      ),
    );
  };
}
