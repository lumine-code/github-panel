const { GITHUB_TAB_URI, ISSUEISH_PREFIX, REVIEWS_PREFIX } = require("./pane-item-uris");

function isGithubPaneItem(item) {
  const uri = item?.getURI?.();
  return (
    uri === GITHUB_TAB_URI || uri?.startsWith(ISSUEISH_PREFIX) || uri?.startsWith(REVIEWS_PREFIX)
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

function revealReviews(workspace, uri) {
  const existing = workspace.getPaneItemForURI(uri);
  if (existing) return workspace.showDockItem(existing);

  const item = createReviewsPaneItem({ uri });
  try {
    return workspace.showDockItem(item);
  } finally {
    if (!workspace.paneForItem(item)) item.destroy();
  }
}

module.exports = {
  revealReviews,
  GITHUB_TAB_URI,
  isGithubPaneItem,
  findGithubPaneItem,
  createGitHubPaneItem,
  createReviewsPaneItem,
};
