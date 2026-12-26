/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import {
  executeQuery,
  expectGraphQLQuery,
  clearGraphQLExpectations,
} from "../../lib/graphql/client.js";
const endpoint = {
  getGraphQLRoot() {
    assert.fail("A registered GraphQL expectation must not resolve a network endpoint");
  },
};

describe("graphql client", () => {
  beforeEach((t) => {
    assert.equal(globalThis.lumine?.window?.isSpecMode?.(), true, "Requires Lumine spec mode");
    const fetch = t.mock.method(globalThis, "fetch", () =>
      assert.fail("Unexpected network request"),
    );
    t.after(() => assert.equal(fetch.mock.callCount(), 0));
  });
  afterEach(() => clearGraphQLExpectations());

  it("resolves a registered expectation with its data payload in spec mode", async () => {
    const query = "query remoteContainerQuery($owner: String!) {\n  repository { id }\n}";
    const { resolve } = expectGraphQLQuery(
      { name: "remoteContainerQuery", variables: { owner: "me" } },
      { repository: { id: "1" } },
    );
    const promise = executeQuery(endpoint, "tok", { query, variables: { owner: "me" } });
    resolve();
    const payload = await promise;
    assert.equal(payload.data.repository.id, "1");
  });

  it("throws an Unexpected GraphQL query error when nothing matches", async () => {
    await assert.rejects(
      executeQuery(endpoint, "tok", {
        query: "query nopeQuery { x }",
        variables: {},
      }),
      /Unexpected GraphQL query: nopeQuery/,
    );
  });
});
