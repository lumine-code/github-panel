"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const queries = require("../../lib/graphql/queries.js");

test("exposes every Relay operation text as an extracted query string", () => {
  assert.equal(typeof queries.remoteContainerQuery, "string");
  assert.match(queries.remoteContainerQuery, /query remoteContainerQuery/);
  assert.equal(typeof queries.createRepositoryMutation, "string");
  assert.equal(typeof queries.issueishDetailContainerQuery, "string");
});
