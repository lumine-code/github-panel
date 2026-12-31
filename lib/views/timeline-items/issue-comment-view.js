import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import Timeago from "../timeago.js";
import GithubDotcomMarkdown from "../github-dotcom-markdown.js";
import { GHOST_USER } from "../../helpers.js";
export class BareIssueCommentView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const comment = this.props.item;
    const author = comment.author || GHOST_USER;
    return h(
      "div",
      { className: "issue timeline-item" },
      h(
        "div",
        { className: "info-row" },
        h(Octicon, {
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
        h(
          "span",
          { className: "comment-message-header" },
          author.login,
          " commented",
          " ",
          h(
            "a",
            { href: comment.url },
            h(Timeago, { time: comment.createdAt, environment: this.props.environment }),
          ),
        ),
      ),
      h(GithubDotcomMarkdown, {
        html: comment.bodyHTML,
        switchToIssueish: this.props.switchToIssueish,
        environment: this.props.environment,
      }),
    );
  }
}
export default BareIssueCommentView;
