import View, { h, iconClasses } from "../etch/view.js";
export default class RemoteSelectorView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    const { remotes, currentBranch, selectRemote } = this.props;
    return h(
      "div",
      { className: "github-panel-RemoteSelector" },
      h("div", { className: `github-panel-LargeIcon ${iconClasses("mirror")}` }),
      h("h1", null, "Select a Remote"),
      h(
        "div",
        { className: "initialize-repo-description" },
        h(
          "span",
          null,
          "This repository has multiple remotes hosted at GitHub.com. Select a remote to see pull requests associated with the ",
          h("strong", null, currentBranch.getName()),
          " branch:",
        ),
      ),
      h(
        "ul",
        null,
        Array.from(remotes, (remote) =>
          h(
            "li",
            { key: remote.getName() },
            h(
              "button",
              { className: "btn btn-primary", onClick: (e) => selectRemote(e, remote) },
              remote.getName(),
              " (",
              remote.getOwner(),
              "/",
              remote.getRepo(),
              ")",
            ),
          ),
        ),
      ),
    );
  }
}
