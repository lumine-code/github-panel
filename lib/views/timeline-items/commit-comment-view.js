import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import Timeago from "../timeago.js";
import GithubDotcomMarkdown from "../github-dotcom-markdown.js";
import { GHOST_USER } from "../../helpers.js";
export class BareCommitCommentView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const comment = this.props.item;
    const author = comment.author || GHOST_USER;
    return h(
      "div",
      { className: "issue" },
      h(
        "div",
        { className: "info-row" },
        this.props.isReply
          ? null
          : h(Octicon, {
              className: "pre-timeline-item-icon",
              icon: "comment",
              environment: this.props.environment,
            }),
        h("img", {
          className: "author-avatar",
          src: author.avatarUrl || null,
          alt: author.login,
          title: author.login,
        }),
        this.renderHeader(comment, author),
      ),
      h(GithubDotcomMarkdown, {
        html: comment.bodyHTML,
        switchToIssueish: this.props.switchToIssueish,
        environment: this.props.environment,
      }),
    );
  }
  renderHeader(comment, author) {
    if (this.props.isReply) {
      return h(
        "span",
        { className: "comment-message-header" },
        author.login,
        " replied",
        " ",
        h(Timeago, { time: comment.createdAt, environment: this.props.environment }),
      );
    } else {
      return h(
        "span",
        { className: "comment-message-header" },
        author.login,
        " commented ",
        this.renderPath(),
        " in ",
        comment.commit.oid.substr(0, 7),
        " ",
        h(Timeago, { time: comment.createdAt, environment: this.props.environment }),
      );
    }
  }
  renderPath() {
    if (this.props.item.path) {
      return h("span", null, "on ", h("code", null, this.props.item.path));
    } else {
      return null;
    }
  }
}
export default BareCommitCommentView;
