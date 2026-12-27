const GITHUB_TAB_URI = "lumine-github://dock-item/github";

function isGithubPaneItem(item) {
  const uri = item?.getURI?.();
  return (
    uri === GITHUB_TAB_URI ||
    uri?.startsWith("lumine-github://issueish/") ||
    uri?.startsWith("lumine-github://reviews/")
  );
}

function findGithubPaneItem(workspace) {
  // Reviews and issue details survive a session restore without a main tab.
  return (
    workspace.getPaneItemForURI(GITHUB_TAB_URI) ?? workspace.getPaneItems().find(isGithubPaneItem)
  );
}

function createGitHubPaneItem({ uri, deserialized = {} } = {}) {
  if (uri !== GITHUB_TAB_URI) throw new Error(`Invalid GitHub pane item URI: ${uri}`);
  const { location, allowedLocations } = require("./dock-item-location");
  const { default: PaneItemHost } = require("./pane-item-host");
  return PaneItemHost.create("github", {
    classPrefix: "github-panel",
    title: "GitHub",
    iconName: "mark-github",
    loadingMessage: "Loading GitHub…",
    copyable: false,
    singletonKey: "github-panel:github",
    defaultLocation: location,
    allowedLocations,
    uri,
    hydrationProps: deserialized,
    serializeFallback: () => ({ deserializer: "GithubDockItem", uri }),
  });
}

function createReviewsPaneItem({ uri, deserialized = {} } = {}) {
  const { location, allowedLocations } = require("./dock-item-location");
  const { default: PaneItemHost } = require("./pane-item-host");
  return PaneItemHost.create("github-panel-reviews", {
    classPrefix: "github-panel",
    title: "Reviews",
    iconName: "comment-discussion",
    loadingMessage: "Loading reviews…",
    copyable: false,
    singletonKey: uri,
    uri,
    hydrationProps: deserialized,
    defaultLocation: location,
    allowedLocations,
    serializeFallback: () => ({ deserializer: "ReviewsStub", uri }),
  });
}

module.exports = {
  GITHUB_TAB_URI,
  isGithubPaneItem,
  findGithubPaneItem,
  createGitHubPaneItem,
  createReviewsPaneItem,
};
