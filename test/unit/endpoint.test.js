"use strict";

const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/endpoint.test.js.
const { getEndpoint } = require("../../lib/models/endpoint.js");

describe("Endpoint", () => {
  describe("on dotcom", () => {
    let dotcom;

    beforeEach(() => {
      dotcom = getEndpoint("github.com");
    });

    it("identifies the GraphQL resource URI", () => {
      assert.equal(dotcom.getGraphQLRoot(), "https://api.github.com/graphql");
    });

    it("identifies the REST base resource URI", () => {
      assert.equal(dotcom.getRestRoot(), "https://api.github.com");
      assert.equal(dotcom.getRestURI(), "https://api.github.com");
    });

    it("joins additional path segments to a REST URI", () => {
      assert.equal(dotcom.getRestURI("sub", "re?source"), "https://api.github.com/sub/re%3Fsource");
    });

    it("accesses the hostname", () => {
      assert.equal(dotcom.getHost(), "github.com");
    });

    it("accesses a login model account", () => {
      assert.equal(dotcom.getLoginAccount(), "https://api.github.com");
    });
  });

  describe("an enterprise instance", () => {
    let enterprise;

    beforeEach(() => {
      enterprise = getEndpoint("github.horse");
    });

    it("identifies the GraphQL resource URI", () => {
      assert.equal(enterprise.getGraphQLRoot(), "https://github.horse/api/v3/graphql");
    });

    it("identifies the REST base resource URI", () => {
      assert.equal(enterprise.getRestRoot(), "https://github.horse/api/v3");
      assert.equal(enterprise.getRestURI(), "https://github.horse/api/v3");
    });

    it("joins additional path segments to the REST URI", () => {
      assert.equal(
        enterprise.getRestURI("sub", "re?source"),
        "https://github.horse/api/v3/sub/re%3Fsource",
      );
    });

    it("accesses the hostname", () => {
      assert.equal(enterprise.getHost(), "github.horse");
    });

    it("accesses a login model key", () => {
      assert.equal(enterprise.getLoginAccount(), "https://github.horse");
    });
  });
});
