import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import Timeago from "../../views/timeago.js";
import CrossReferencedEventView from "./cross-referenced-event-view.js";
export class BareCrossReferencedEventsView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(
      "div",
      { className: "timeline-item cross-referenced-events" },
      h(
        "div",
        { className: "info-row" },
        h(Octicon, {
          className: "pre-timeline-item-icon",
          icon: "bookmark",
          environment: this.props.environment,
        }),
        h("span", { className: "cross-referenced-event-header" }, this.renderSummary()),
      ),
      this.renderEvents(),
    );
  }
  renderSummary() {
    const first = this.props.nodes[0];
    if (this.props.nodes.length > 1) {
      return h(
        "span",
        null,
        "This was referenced",
        " ",
        h(Timeago, { time: first.referencedAt, environment: this.props.environment }),
      );
    } else {
      const type = {
        PullRequest: "a pull request",
        Issue: "an issue",
      }[first.source.__typename];
      let xrefClause = "";
      if (first.isCrossRepository) {
        const repo = first.source.repository;
        xrefClause = h(
          "span",
          null,
          "in",
          " ",
          h("strong", null, repo.owner.login, "/", repo.name),
        );
      }
      return h(
        "span",
        null,
        h("img", {
          className: "author-avatar",
          src: first.actor.avatarUrl || null,
          alt: first.actor.login,
          title: first.actor.login,
        }),
        h("strong", null, first.actor.login),
        " referenced this from ",
        type,
        " ",
        xrefClause,
        h(Timeago, { time: first.referencedAt, environment: this.props.environment }),
      );
    }
  }
  renderEvents() {
    return this.props.nodes.map((node) => {
      return h(CrossReferencedEventView, {
        key: node.id,
        item: node,
        environment: this.props.environment,
      });
    });
  }
}
export default BareCrossReferencedEventsView;
