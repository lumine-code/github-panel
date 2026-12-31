import View, { h } from "../etch/view.js";
import cx from "classnames";
import Octicon from "../lumine/octicon.js";
import { GHOST_USER } from "../helpers.js";
const typeAndStateToIcon = {
  Issue: {
    OPEN: "issue-opened",
    CLOSED: "issue-closed",
  },
  PullRequest: {
    OPEN: "git-pull-request",
    CLOSED: "git-pull-request",
    MERGED: "git-merge",
  },
};
export class BareIssueishTooltipContainer extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const resource = this.props.resource;
    const author = resource.author || GHOST_USER;
    const { repository, state, number, title, __typename } = resource;
    const icons = typeAndStateToIcon[__typename] || {};
    const icon = icons[state] || "";
    return h(
      "div",
      { className: "github-panel-IssueishTooltip" },
      h(
        "div",
        { className: "issueish-avatar-and-title" },
        h("img", {
          className: "author-avatar",
          src: author.avatarUrl || null,
          title: author.login,
          alt: author.login,
        }),
        h("h3", { className: "issueish-title" }, title),
      ),
      h(
        "div",
        { className: "issueish-badge-and-link" },
        h(
          "span",
          { className: cx("issueish-badge", "badge", state.toLowerCase()) },
          h(Octicon, { icon, environment: this.props.environment }),
          state.toLowerCase(),
        ),
        h(
          "span",
          { className: "issueish-link" },
          repository.owner.login,
          "/",
          repository.name,
          "#",
          number,
        ),
      ),
    );
  }
}
export default BareIssueishTooltipContainer;
