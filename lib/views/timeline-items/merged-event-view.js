import View, { h, Fragment } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import Timeago from "../../views/timeago.js";
export class BareMergedEventView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { actor, mergeRefName, createdAt } = this.props.item;
    return h(
      "div",
      { className: "merged-event" },
      h(Octicon, {
        className: "pre-timeline-item-icon",
        icon: "git-merge",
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
        { className: "merged-event-header" },
        h("span", { className: "username" }, actor ? actor.login : "someone"),
        " merged",
        " ",
        this.renderCommit(),
        " into ",
        h("span", { className: "merge-ref" }, mergeRefName),
        " on",
        " ",
        h(Timeago, { time: createdAt, environment: this.props.environment }),
      ),
    );
  }
  renderCommit() {
    const { commit } = this.props.item;
    if (!commit) {
      return "a commit";
    }
    return h(Fragment, null, "commit ", h("span", { className: "sha" }, commit.oid.slice(0, 8)));
  }
}
export default BareMergedEventView;
