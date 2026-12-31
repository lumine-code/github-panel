import View, { h } from "../etch/view.js";
import Octicon from "../lumine/octicon.js";
export default class CreatePullRequestTile extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    if (this.isRepositoryNotFound()) {
      return h(
        "div",
        { className: "github-panel-CreatePullRequestTile-message" },
        h("strong", null, "Repository not found"),
        " for the remote",
        " ",
        h("code", null, this.props.remote.getName()),
        ".",
        h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
        h(Octicon, { icon: "link", environment: this.props.environment }),
        "Do you need to update your ",
        h("strong", null, "remote URL"),
        "?",
      );
    }
    if (this.isDetachedHead()) {
      return h(
        "div",
        { className: "github-panel-CreatePullRequestTile-message" },
        "You are not currently on ",
        h("strong", null, "any branch"),
        ".",
        h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
        h(Octicon, { icon: "git-branch", environment: this.props.environment }),
        h("strong", null, "Create a new branch"),
        "\xA0 to share your work with a pull request.",
      );
    }
    if (this.hasNoDefaultRef()) {
      return h(
        "div",
        { className: "github-panel-CreatePullRequestTile-message" },
        "The repository at remote ",
        h("code", null, this.props.remote.getName()),
        " is",
        " ",
        h("strong", null, "empty"),
        ".",
        h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
        h(Octicon, { icon: "arrow-up", environment: this.props.environment }),
        h("strong", null, "Push a main branch"),
        " to begin sharing your work.",
      );
    }
    if (this.isOnDefaultRef()) {
      return h(
        "div",
        { className: "github-panel-CreatePullRequestTile-message" },
        "You are currently on your repository's ",
        h("strong", null, "default branch"),
        ".",
        h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
        h(Octicon, { icon: "git-branch", environment: this.props.environment }),
        h("strong", null, "Checkout or create a new branch"),
        "\xA0 to share your work with a pull request.",
      );
    }
    if (this.isSameAsDefaultRef()) {
      return h(
        "div",
        { className: "github-panel-CreatePullRequestTile-message" },
        "Your current branch ",
        h("strong", null, "has not moved"),
        " from the repository's default branch.",
        h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
        h(Octicon, { icon: "git-commit", environment: this.props.environment }),
        h("strong", null, "Make some commits"),
        "\xA0 to share your work with a pull request.",
      );
    }
    let message = "Open new pull request";
    let disable = false;
    const differentRemote = this.pushesToDifferentRemote();
    if (this.props.pushInProgress) {
      message = "Pushing...";
      disable = true;
    } else if (!this.hasUpstreamBranch() || differentRemote) {
      message = "Publish + open new pull request";
    } else if (this.props.aheadCount > 0) {
      message = "Push + open new pull request";
    }
    return h(
      "div",
      null,
      differentRemote &&
        h(
          "div",
          { className: "github-panel-CreatePullRequestTile-message" },
          "Your current branch is ",
          h("strong", null, "configured"),
          " to push to the remote",
          " ",
          h("code", null, this.props.branches.getHeadBranch().getPush().getRemoteName()),
          ".",
          h("hr", { className: "github-panel-CreatePullRequestTile-divider" }),
          h(Octicon, { icon: "cloud-upload", environment: this.props.environment }),
          h("strong", null, "Publish"),
          " it to ",
          h("code", null, this.props.remote.getName()),
          " instead?",
        ),
      h(
        "div",
        { className: "github-panel-CreatePullRequestTile-controls" },
        h(
          "button",
          {
            className: "github-panel-CreatePullRequestTile-createPr btn btn-primary",
            onClick: this.props.onCreatePr,
            disabled: disable,
          },
          message,
        ),
      ),
    );
  }
  isRepositoryNotFound() {
    return !this.props.repository;
  }
  isDetachedHead() {
    return !this.props.branches.getHeadBranch().isPresent();
  }
  hasNoDefaultRef() {
    return !this.props.repository.defaultBranchRef;
  }
  isOnDefaultRef() {
    /* istanbul ignore if */
    if (!this.props.repository) {
      return false;
    }
    const defaultRef = this.props.repository.defaultBranchRef;
    /* istanbul ignore if */
    if (!defaultRef) {
      return false;
    }
    const currentBranch = this.props.branches.getHeadBranch();
    return currentBranch.getPush().getRemoteRef() === `${defaultRef.prefix}${defaultRef.name}`;
  }
  isSameAsDefaultRef() {
    /* istanbul ignore if */
    if (!this.props.repository) {
      return false;
    }
    const defaultRef = this.props.repository.defaultBranchRef;
    /* istanbul ignore if */
    if (!defaultRef) {
      return false;
    }
    const currentBranch = this.props.branches.getHeadBranch();
    const mainBranches = this.props.branches.getPushSources(
      this.props.remote.getName(),
      `${defaultRef.prefix}${defaultRef.name}`,
    );
    return mainBranches.some((branch) => branch.getSha() === currentBranch.getSha());
  }
  pushesToDifferentRemote() {
    const p = this.props.branches.getHeadBranch().getPush();
    if (!p.isRemoteTracking()) {
      return false;
    }
    const pushRemoteName = p.getRemoteName();
    return pushRemoteName !== this.props.remote.getName();
  }
  hasUpstreamBranch() {
    return this.props.branches.getHeadBranch().getUpstream().isPresent();
  }
}
