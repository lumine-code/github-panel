import View, { h, iconClasses } from "../etch/view.js";
/* istanbul ignore file */

export default class GitHubBlankNoRemote extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const props = this.props;
    return h(
      "div",
      { className: "github-panel-Local-NoRemotes github-panel-Blank" },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
      h(
        "p",
        { className: "github-panel-Blank-context" },
        "This repository has no remotes on GitHub.",
      ),
      h(
        "p",
        { className: "github-panel-Blank-option github-panel-Blank-option--explained" },
        h(
          "button",
          {
            className: `github-panel-Blank-actionBtn btn ${iconClasses("globe")}`,
            onClick: props.openBoundPublishDialog,
          },
          "Publish on GitHub...",
        ),
      ),
      h(
        "p",
        { className: "github-panel-Blank-explanation" },
        "Create a new GitHub repository and configure this git repository configured to push there.",
      ),
    );
  }
}
