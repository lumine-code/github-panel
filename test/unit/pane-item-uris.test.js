"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildIssueishURI, buildReviewsURI } = require("../../lib/items/pane-item-uris");

test("issue and review links encode each segment and the workdir exactly once", () => {
  const item = { host: "host:443", owner: "owner/name", repo: "project #1", number: 7 };
  for (const [prefix, build] of [
    ["issueish", buildIssueishURI],
    ["reviews", buildReviewsURI],
  ]) {
    const uri = "lumine-github://" + prefix + "/host%3A443/owner%2Fname/project%20%231/7?workdir=";
    assert.equal(build(item), uri);
    assert.equal(build({ ...item, workdir: "disk/a%2Fb + c" }), uri + "disk%2Fa%252Fb%20%2B%20c");
    assert.equal(build({ ...item, workdir: null }), uri);
  }
});
