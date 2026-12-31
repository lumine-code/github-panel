import View, { h } from "../etch/view.js";
export default class ErrorView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  static defaultProps = {
    title: "Error",
    descriptions: ["An unknown error occurred"],
    preformatted: false,
  };
  render() {
    return h(
      "div",
      { className: "github-panel-Message" },
      h(
        "div",
        { className: "github-panel-Message-wrapper" },
        h("h1", { className: "github-panel-Message-title" }, this.props.title),
        this.props.descriptions.map(this.renderDescription),
        h(
          "div",
          { className: "github-panel-Message-action" },
          this.props.retry &&
            h(
              "button",
              {
                className: "github-panel-Message-button btn btn-primary",
                onClick: this.props.retry,
              },
              "Try Again",
            ),
          this.props.logout &&
            h(
              "button",
              {
                className: "github-panel-Message-button btn btn-logout",
                onClick: this.props.logout,
              },
              "Logout",
            ),
        ),
      ),
    );
  }
  renderDescription = (description, key) => {
    if (this.props.preformatted) {
      return h("pre", { key, className: "github-panel-Message-description" }, description);
    } else {
      return h("p", { key, className: "github-panel-Message-description" }, description);
    }
  };
}
