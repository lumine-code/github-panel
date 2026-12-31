import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
import { buildStatusFromStatusContext } from "../models/build-status.js";
export class BarePrStatusContextView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { context, description, state, targetUrl } = this.props.context;
    const { icon, classSuffix } = buildStatusFromStatusContext({
      state,
    });
    return h(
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
      h(
        "span",
        { className: "github-panel-PrStatuses-list-item-context" },
        h("strong", null, context),
        " ",
        description,
      ),
      h(
        "span",
        { className: "github-panel-PrStatuses-list-item-details-link" },
        h("a", { href: targetUrl }, "Details"),
      ),
    );
  }
}
export default BarePrStatusContextView;
