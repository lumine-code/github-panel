/** @babel */
import { describe, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import {
  executeQuery,
  expectGraphQLQuery,
  clearGraphQLExpectations,
} from "../../lib/graphql/client.js";
import * as queries from "../../lib/graphql/queries.js";

function fakeEndpoint() {
  return { getGraphQLRoot: () => "https://api.github.com/graphql" };
}

describe("graphql client", () => {
  afterEach(() => clearGraphQLExpectations());

  it("resolves a registered expectation with its data payload in spec mode", async () => {
    const query = "query remoteContainerQuery($owner: String!) {\n  repository { id }\n}";
    const { resolve } = expectGraphQLQuery(
      { name: "remoteContainerQuery", variables: { owner: "me" } },
      { repository: { id: "1" } },
    );
    const promise = executeQuery(fakeEndpoint(), "tok", { query, variables: { owner: "me" } });
    resolve();
    const payload = await promise;
    assert.equal(payload.data.repository.id, "1");
  });

  it("throws an Unexpected GraphQL query error when nothing matches", async () => {
    let message = null;
    try {
      await executeQuery(fakeEndpoint(), "tok", {
        query: "query nopeQuery { x }",
        variables: {},
      });
    } catch (e) {
      message = e.message;
    }
    assert.match(message, /Unexpected GraphQL query: nopeQuery/);
  });

  it("exposes every Relay operation text as an extracted query string", () => {
    assert.equal(typeof queries.remoteContainerQuery, "string");
    assert.match(queries.remoteContainerQuery, /query remoteContainerQuery/);
    assert.equal(typeof queries.createRepositoryMutation, "string");
    assert.equal(typeof queries.issueishDetailContainerQuery, "string");
  });
});
