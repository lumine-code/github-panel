/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import GraphQLRequest from "../../lib/graphql/request.js";

export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
export function graphqlResponse(data) {
  return { status: 200, headers: { get: () => null }, json: () => Promise.resolve({ data }) };
}

describe("GraphQL request ownership", () => {
  let request, pending, environment;
  beforeEach((t) => {
    request = new GraphQLRequest();
    pending = [];
    environment = {
      endpoint: { getGraphQLRoot: () => "https://api.github.com/graphql" },
      token: "token",
    };
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(window, "fetch", (_url, options) => {
      const operation = { ...deferred(), options };
      pending.push(operation);
      return operation.promise;
    });
  });
  afterEach(() => request.destroy());

  it("aborts the previous HTTP operation and only publishes the current result", async (t) => {
    const publish = t.mock.fn();
    request.run(environment, "query a { node { id } }", {}, publish);
    request.run(environment, "query b { node { id } }", {}, publish);
    assert.equal(pending[0].options.signal.aborted, true);
    pending[1].resolve(graphqlResponse({ node: { id: "new" } }));
    await globalThis.flushMicrotasks();
    pending[0].resolve(graphqlResponse({ node: { id: "old" } }));
    await globalThis.flushMicrotasks();
    assert.equal(publish.mock.callCount(), 1);
    assert.deepEqual(publish.mock.calls.at(-1).arguments, [null, { node: { id: "new" } }]);
  });

  it("does not publish a body that completes after its owner is destroyed", async (t) => {
    const body = deferred();
    const publish = t.mock.fn();
    request.run(environment, "query a { node { id } }", {}, publish);
    pending[0].resolve({ ...graphqlResponse(null), json: () => body.promise });
    await globalThis.flushMicrotasks();
    request.destroy();
    body.resolve({ data: { node: { id: "old" } } });
    await globalThis.flushMicrotasks();
    assert.equal(pending[0].options.signal.aborted, true);
    assert.equal(publish.mock.callCount(), 0);
  });

  it("disposes only its own operation after a replacement begins", async (t) => {
    const old = request.run(environment, "query a { node { id } }", {}, () => {});
    const publish = t.mock.fn();
    request.run(environment, "query b { node { id } }", {}, publish);
    old.dispose();
    assert.equal(pending[1].options.signal.aborted, false);
    pending[1].resolve(graphqlResponse({ node: { id: "new" } }));
    await globalThis.flushMicrotasks();
    assert.ok(publish.mock.callCount() > 0);
  });
});
