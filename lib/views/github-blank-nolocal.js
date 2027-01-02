import View, { h, iconClasses } from "../etch/view.js";
/* istanbul ignore file */

export default class GitHubBlankNoLocal extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const props = this.props;
    return h(
      "div",
      { className: "github-panel-NoLocal github-panel-Blank" },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
      h("h1", { className: "github-panel-Blank-banner" }, "Welcome"),
      h(
        "p",
        { className: "github-panel-Blank-context" },
        "How would you like to get started today?",
      ),
      h(
        "p",
        { className: "github-panel-Blank-option" },
        h(
          "button",
          {
            className: `github-panel-Blank-actionBtn btn ${iconClasses("repo-create")}`,
            onClick: props.openCreateDialog,
          },
          "Create a new GitHub repository...",
        ),
      ),
      h(
        "p",
        { className: "github-panel-Blank-option" },
        h(
          "button",
          {
            className: `github-panel-Blank-actionBtn btn ${iconClasses("repo-clone")}`,
            disabled: !props.repositorySetupAvailable,
            onClick: props.openCloneDialog,
          },
          "Clone an existing GitHub repository...",
        ),
      ),
    );
  }
}
