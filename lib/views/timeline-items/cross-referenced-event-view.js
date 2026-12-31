import View, { h } from "../../etch/view.js";
import Octicon from "../../lumine/octicon.js";
import IssueishBadge from "../../views/issueish-badge.js";
import IssueishLink from "../../views/issueish-link.js";
export class BareCrossReferencedEventView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const xref = this.props.item;
    const repo = xref.source.repository;
    const repoLabel = `${repo.owner.login}/${repo.name}`;
    return h(
      "div",
      { className: "cross-referenced-event" },
      h(
        "div",
        { className: "cross-referenced-event-label" },
        h("span", { className: "cross-referenced-event-label-title" }, xref.source.title),
        h(IssueishLink, {
          url: xref.source.url,
          className: "cross-referenced-event-label-number",
          children: this.getIssueishNumberDisplay(xref),
          environment: this.props.environment,
        }),
      ),
      repo.isPrivate
        ? h(
            "div",
            { className: "cross-referenced-event-private" },
            h(Octicon, {
              icon: "lock",
              title: `Only people who can see ${repoLabel} will see this reference.`,
              environment: this.props.environment,
            }),
          )
        : "",
      h(
        "div",
        { className: "cross-referenced-event-state" },
        h(IssueishBadge, {
          type: xref.source.__typename,
          state: xref.source.issueState || xref.source.prState,
          environment: this.props.environment,
        }),
      ),
    );
  }
  getIssueishNumberDisplay(xref) {
    const { source } = xref;
    if (!xref.isCrossRepository) {
      return `#${source.number}`;
    } else {
      const { repository } = source;
      return `${repository.owner.login}/${repository.name}#${source.number}`;
    }
  }
}
export default BareCrossReferencedEventView;
