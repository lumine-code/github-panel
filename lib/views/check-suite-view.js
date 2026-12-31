import View, { h, Fragment } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
import CheckRunView from "./check-run-view.js";
import { buildStatusFromCheckResult } from "../models/build-status.js";
export class BareCheckSuiteView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { icon, classSuffix } = buildStatusFromCheckResult(this.props.checkSuite);
    return h(
      "span",
      { style: { display: "contents" } },
      h(
        Fragment,
        null,
        h(
          "li",
          { className: "github-panel-PrStatuses-list-item" },
          h(
            "span",
            { className: "github-panel-PrStatuses-list-item-icon" },
            h(Octicon, {
              icon,
              className: `github-panel-PrStatuses--${classSuffix}`,
              environment: this.props.environment,
            }),
          ),
          this.props.checkSuite.app &&
            h(
              "span",
              { className: "github-panel-PrStatuses-list-item-context" },
              h("strong", null, this.props.checkSuite.app.name),
            ),
        ),
        this.props.checkRuns.map((run) =>
          h(CheckRunView, {
            key: run.id,
            checkRun: run,
            switchToIssueish: this.props.switchToIssueish,
            environment: this.props.environment,
          }),
        ),
      ),
    );
  }
}
export default BareCheckSuiteView;
