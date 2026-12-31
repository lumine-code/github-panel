import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
export default class OfflineView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  didMount() {
    window.addEventListener("online", this.props.retry);
  }
  willDestroy() {
    window.removeEventListener("online", this.props.retry);
  }
  render() {
    return h(
      "div",
      { className: "github-panel-Offline github-panel-Message" },
      h(
        "div",
        { className: "github-panel-Message-wrapper" },
        h(Octicon, {
          className: "github-panel-Offline-logo",
          icon: "alignment-unalign",
          environment: this.props.environment,
        }),
        h("h1", { className: "github-panel-Message-title" }, "Offline"),
        h(
          "p",
          { className: "github-panel-Message-description" },
          "You don't seem to be connected to the Internet. When you're back online, we'll try again.",
        ),
        h(
          "p",
          { className: "github-panel-Message-action" },
          h(
            "button",
            { className: "github-panel-Message-button btn", onClick: this.props.retry },
            "Retry",
          ),
        ),
      ),
    );
  }
}
