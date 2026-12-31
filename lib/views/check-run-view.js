import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
import GithubDotcomMarkdown from "./github-dotcom-markdown.js";
import { buildStatusFromCheckResult } from "../models/build-status.js";
export class BareCheckRunView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { checkRun } = this.props;
    const { icon, classSuffix } = buildStatusFromCheckResult(checkRun);
    return h(
      "li",
      {
        className: "github-panel-PrStatuses-list-item github-panel-PrStatuses-list-item--checkRun",
      },
      h(
        "span",
        { className: "github-panel-PrStatuses-list-item-icon" },
        h(Octicon, {
          icon,
          className: `github-panel-PrStatuses--${classSuffix}`,
          environment: this.props.environment,
        }),
      ),
      h(
        "a",
        { className: "github-panel-PrStatuses-list-item-name", href: checkRun.permalink },
        checkRun.name,
      ),
      h(
        "div",
        { className: "github-panel-PrStatuses-list-item-context" },
        checkRun.title &&
          h("span", { className: "github-panel-PrStatuses-list-item-title" }, checkRun.title),
        checkRun.summary &&
          h(GithubDotcomMarkdown, {
            className: "github-panel-PrStatuses-list-item-summary",
            switchToIssueish: this.props.switchToIssueish,
            markdown: checkRun.summary,
            environment: this.props.environment,
          }),
      ),
      checkRun.detailsUrl &&
        h(
          "a",
          {
            className: "github-panel-PrStatuses-list-item-details-link",
            href: checkRun.detailsUrl,
          },
          "Details",
        ),
    );
  }
}
export default BareCheckRunView;
