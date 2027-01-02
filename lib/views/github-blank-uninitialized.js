import View, { h, iconClasses } from "../etch/view.js";
/* istanbul ignore file */

import Octicon from "../lumine/octicon.js";
export default class GitHubBlankUninitialized extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const props = this.props;
    return h(
      "div",
      { className: "github-panel-Local-Uninit github-panel-Blank" },
      h(
        "main",
        { className: "github-panel-Blank-body" },
        h("div", { className: `github-panel-LargeIcon ${iconClasses("mark-github")}` }),
        h(
          "p",
          { className: "github-panel-Blank-context" },
          "This repository is not yet version controlled by git.",
        ),
        h(
          "p",
          { className: "github-panel-Blank-option" },
          h(
            "button",
            {
              className: `github-panel-Blank-actionBtn btn ${iconClasses("globe")}`,
              onClick: props.openBoundPublishDialog,
            },
            "Initialize and publish on GitHub...",
          ),
        ),
        h(
          "p",
          { className: "github-panel-Blank-explanation" },
          "Create a new GitHub repository, then track the existing content within this directory as a git repository configured to push there.",
        ),
        h(
          "p",
          { className: "github-panel-Blank-footer github-panel-Blank-explanation" },
          "To initialize this directory as a git repository without publishing it to GitHub, use",
          h(
            "button",
            {
              className: "github-panel-Blank-tabLink",
              disabled: !props.repositorySetupAvailable,
              onClick: props.openInitializeDialog,
            },
            h(Octicon, { icon: "git-commit" }),
            "Initialize repository…",
          ),
        ),
      ),
    );
  }
}
