import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import Timeago from "../timeago.js";
export class BareHeadRefForcePushedEventView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { actor, beforeCommit, afterCommit, createdAt } = this.props.item;
    const { headRefName, headRepositoryOwner, repository } = this.props.issueish;
    const branchPrefix =
      headRepositoryOwner.login !== repository.owner.login ? `${headRepositoryOwner.login}:` : "";
    return h(
      "div",
      { className: "head-ref-force-pushed-event" },
      h(Octicon, {
        className: "pre-timeline-item-icon",
        icon: "repo-force-push",
        environment: this.props.environment,
      }),
      actor &&
        h("img", {
          className: "author-avatar",
          src: actor.avatarUrl || null,
          alt: actor.login,
          title: actor.login,
        }),
      h(
        "span",
        { className: "head-ref-force-pushed-event-header" },
        h("span", { className: "username" }, actor ? actor.login : "someone"),
        " force-pushed the",
        " ",
        branchPrefix + headRefName,
        " branch from",
        " ",
        this.renderCommit(beforeCommit, "an old commit"),
        " to",
        " ",
        this.renderCommit(afterCommit, "a new commit"),
        " at",
        " ",
        h(Timeago, { time: createdAt, environment: this.props.environment }),
      ),
    );
  }
  renderCommit(commit, description) {
    if (!commit) {
      return description;
    }
    return h("span", { className: "sha" }, commit.oid.slice(0, 8));
  }
}
export default BareHeadRefForcePushedEventView;
