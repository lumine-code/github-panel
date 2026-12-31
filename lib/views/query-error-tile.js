import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
export default class QueryErrorTile extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  didMount() {
    console.error("Error encountered in subquery", this.props.error);
  }
  render() {
    return h(
      "div",
      { className: "github-panel-QueryErrorTile" },
      h("div", { className: "github-panel-QueryErrorTile-messages" }, this.renderMessages()),
    );
  }
  renderMessages() {
    if (this.props.error.errors) {
      return this.props.error.errors.map((error, index) => {
        return this.renderMessage(error.message, index, "alert");
      });
    }
    if (this.props.error.response) {
      return this.renderMessage(this.props.error.responseText, "0", "alert");
    }
    if (this.props.error.network) {
      return this.renderMessage("Offline", "0", "alignment-unalign");
    }
    return this.renderMessage(this.props.error.toString(), "0", "alert");
  }
  renderMessage(body, key, icon) {
    return h(
      "p",
      { key, className: "github-panel-QueryErrorTile-message" },
      h(Octicon, { icon, environment: this.props.environment }),
      body,
    );
  }
}
