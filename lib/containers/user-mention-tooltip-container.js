import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
export class BareUserMentionTooltipContainer extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const owner = this.props.repositoryOwner;
    const { login, company, repositories, membersWithRole } = owner;
    return h(
      "div",
      { className: "github-panel-UserMentionTooltip" },
      h(
        "div",
        { className: "github-panel-UserMentionTooltip-avatar" },
        h("img", { alt: "repository owner's avatar", src: owner.avatarUrl || null }),
      ),
      h(
        "div",
        { className: "github-panel-UserMentionTooltip-info" },
        h(
          "div",
          { className: "github-panel-UserMentionTooltip-info-username" },
          h(Octicon, { icon: "mention", environment: this.props.environment }),
          h("strong", null, login),
        ),
        company &&
          h(
            "div",
            null,
            h(Octicon, { icon: "briefcase", environment: this.props.environment }),
            h("span", null, company),
          ),
        membersWithRole &&
          h(
            "div",
            null,
            h(Octicon, { icon: "organization", environment: this.props.environment }),
            h("span", null, membersWithRole.totalCount, " members"),
          ),
        h(
          "div",
          null,
          h(Octicon, { icon: "repo", environment: this.props.environment }),
          h("span", null, repositories.totalCount, " repositories"),
        ),
      ),
      h("div", { style: { clear: "both" } }),
    );
  }
}
export default BareUserMentionTooltipContainer;
