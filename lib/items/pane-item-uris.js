"use strict";

// Openers, links and session restoration share the same routing contract.
// Building a link must not load the destination pane or its controllers.
const GITHUB_TAB_URI = "lumine-github://dock-item/github";
const ISSUEISH_PREFIX = "lumine-github://issueish/";
const REVIEWS_PREFIX = "lumine-github://reviews/";
const ISSUEISH_URI_PATTERN =
  ISSUEISH_PREFIX + "{host}/{owner}/{repo}/{issueishNumber}?workdir={workingDirectory}";
const REVIEWS_URI_PATTERN = REVIEWS_PREFIX + "{host}/{owner}/{repo}/{number}?workdir={workdir}";

function buildURI(prefix, { host, owner, repo, number, workdir }) {
  const segments = [host, owner, repo, number].map(encodeURIComponent);
  return prefix + segments.join("/") + "?workdir=" + encodeURIComponent(workdir || "");
}

module.exports = {
  GITHUB_TAB_URI,
  ISSUEISH_PREFIX,
  REVIEWS_PREFIX,
  ISSUEISH_URI_PATTERN,
  REVIEWS_URI_PATTERN,
  buildIssueishURI: (params) => buildURI(ISSUEISH_PREFIX, params),
  buildReviewsURI: (params) => buildURI(REVIEWS_PREFIX, params),
};
