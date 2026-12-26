/** @babel */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Disposable } from "lumine";
import InitialLoad from "../../lib/models/initial-load.js";
import { createEnvironment } from "../../lib/graphql/environment.js";
import ObserveModel from "../../lib/views/observe-model.js";
import GraphQLQuery from "../../lib/graphql/query.js";
import { createViewHost, flushViews, h } from "../../spec/helpers/etch.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function response(data) {
  return { status: 200, headers: { get: () => null }, json: () => Promise.resolve({ data }) };
}

describe("GitHub initial presentation data", () => {
  it("waits for nested reads and latches readiness for later refreshes", (t) => {
    const changed = t.mock.fn();
    const load = new InitialLoad({ onChange: changed });
    const bootstrap = load.retain();
    const parent = load.retain();
    bootstrap.dispose();
    const nested = load.retain();
    parent.dispose();
    assert.equal(load.ready, false);
    assert.equal(load.pending.size, 1);
    nested.dispose();
    assert.equal(load.ready, true);
    assert.equal(changed.mock.callCount(), 1);
    load.retain().dispose();
    nested.dispose();
    assert.equal(changed.mock.callCount(), 1);
  });

  it("settles a failed presentation and ignores late or disposed leases", (t) => {
    const changed = t.mock.fn();
    const load = new InitialLoad({ onChange: changed });
    const hold = load.retain();
    const error = new Error("Unable to read repository");
    load.fail(error);
    hold.dispose();
    load.fail(new Error("Late failure"));
    assert.equal(load.ready, true);
    assert.equal(load.error, error);
    assert.ok(load.pending.size === 0);
    assert.equal(changed.mock.callCount(), 1);

    const abandoned = new InitialLoad({ onChange: changed });
    const stale = abandoned.retain();
    abandoned.dispose();
    stale.dispose();
    abandoned.fail(error);
    abandoned.retain().dispose();
    assert.equal(abandoned.ready, false);
    assert.equal(changed.mock.callCount(), 1);
  });

  it("carries presentation ownership without inheriting another query's variables", () => {
    const initialLoad = new InitialLoad();
    const endpoint = {};
    assert.deepEqual(
      createEnvironment(endpoint, "token", { initialLoad, variables: { old: true } }),
      {
        endpoint,
        token: "token",
        initialLoad,
      },
    );
    assert.deepEqual(createEnvironment(endpoint, "token"), { endpoint, token: "token" });
  });
});

describe("GitHub initial presentation consumers", () => {
  let element, host, requests, endpoint;
  const loads = new Set();

  function initialLoad() {
    const load = new InitialLoad();
    loads.add(load);
    return load;
  }

  function model() {
    return { onDidUpdate: () => new Disposable() };
  }

  beforeEach((t) => {
    element = document.createElement("div");
    globalThis.attachToDOM(element);
    host = createViewHost(element);
    requests = [];
    endpoint = { getGraphQLRoot: () => "https://api.github.com/graphql" };
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(window, "fetch", (_url, options) => {
      const request = { ...deferred(), options };
      requests.push(request);
      return request.promise;
    });
  });

  afterEach(async () => {
    await host.destroy();
    for (const load of loads) load.dispose();
    loads.clear();
    element.remove();
  });

  it("keeps the model hold until its accepted view mounts a nested query", async () => {
    const load = initialLoad();
    const bootstrap = load.retain();
    const read = deferred();
    const environment = createEnvironment(endpoint, "token", { initialLoad: load });
    await flushViews(() =>
      host.update(
        h(ObserveModel, {
          model: model(),
          environment,
          fetchData: () => read.promise,
          children: (data) =>
            data
              ? h(GraphQLQuery, {
                  environment,
                  query: "query initialNested { viewer { login } }",
                  variables: {},
                  render: ({ props }) => h("div", {}, props?.viewer.login || "query loading"),
                })
              : h("div", {}, "model loading"),
        }),
      ),
    );
    bootstrap.dispose();
    assert.equal(load.ready, false);
    read.resolve({ accepted: true });
    await flushViews(() => {});
    assert.equal(requests.length, 1);
    assert.equal(load.ready, false);
    assert.equal(load.pending.size, 1);
    requests[0].resolve(response({ viewer: { login: "ready" } }));
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "ready");
  });

  it("ignores a previous model and releases cached data after a tracker change", async (t) => {
    const first = initialLoad();
    const next = initialLoad();
    const cached = initialLoad();
    const oldRead = deferred();
    const nextRead = deferred();
    const oldModel = model();
    const nextModel = model();
    const fetchData = t.mock.fn((active) =>
      active === oldModel ? oldRead.promise : nextRead.promise,
    );
    const node = (activeModel, load) =>
      h(ObserveModel, {
        model: activeModel,
        environment: { initialLoad: load },
        fetchData,
        children: (data) => h("div", {}, data?.value || "loading"),
      });
    await flushViews(() => host.update(node(oldModel, first)));
    await flushViews(() => host.update(node(nextModel, next)));
    oldRead.resolve({ value: "stale" });
    await flushViews(() => {});
    assert.equal(next.ready, false);
    nextRead.resolve({ value: "current" });
    await flushViews(() => {});
    assert.equal(next.ready, true);
    await flushViews(() => host.update(node(nextModel, cached)));
    assert.equal(cached.ready, true);
    assert.equal(fetchData.mock.callCount(), 2);
    assert.equal(element.textContent, "current");
  });

  it("reports an initial read failure without exposing provisional null data", async (t) => {
    t.mock.method(console, "error", () => {});
    const load = initialLoad();
    const read = deferred();
    const error = new Error("Repository read failed");
    await flushViews(() =>
      host.update(
        h(ObserveModel, {
          model: model(),
          environment: { initialLoad: load },
          fetchData: () => read.promise,
          children: () => h("div", {}, "provisional"),
        }),
      ),
    );
    read.reject(error);
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(load.error, error);
    assert.equal(console.error.mock.callCount(), 1);
  });

  it("does not release a model snapshot superseded before its DOM update", async (t) => {
    const load = initialLoad();
    const first = deferred();
    const next = deferred();
    const activeModel = model();
    const fetchData = t.mock.fn((_model, parameter) =>
      parameter === "first" ? first.promise : next.promise,
    );
    const node = (parameter) =>
      h(ObserveModel, {
        model: activeModel,
        environment: { initialLoad: load },
        fetchData,
        fetchParams: [parameter],
        children: (data) => h("div", {}, data?.value || "loading"),
      });
    await flushViews(() => host.update(node("first")));
    first.resolve({ value: "superseded" });
    await globalThis.flushMicrotasks();
    await flushViews(() => host.update(node("next")));
    assert.equal(fetchData.mock.callCount(), 2);
    assert.equal(load.ready, false);
    next.resolve({ value: "accepted" });
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "accepted");
  });

  it("waits for nested GraphQL results and keeps accepted content during a same-query retry", async () => {
    const load = initialLoad();
    const bootstrap = load.retain();
    const environment = createEnvironment(endpoint, "token", { initialLoad: load });
    let retry;
    const node = h(GraphQLQuery, {
      environment,
      query: "query initialParent { viewer { login } }",
      variables: {},
      render: ({ props, retry: retryQuery }) => {
        retry = retryQuery;
        return props
          ? h(GraphQLQuery, {
              environment,
              query: "query initialChild { viewer { login } }",
              variables: {},
              render: ({ props: child }) => h("div", {}, child?.viewer.login || "child loading"),
            })
          : h("div", {}, "parent loading");
      },
    });
    await flushViews(() => host.update(node));
    bootstrap.dispose();
    requests[0].resolve(response({ viewer: { login: "parent" } }));
    await flushViews(() => {});
    assert.equal(load.ready, false);
    assert.equal(requests.length, 2);
    requests[1].resolve(response({ viewer: { login: "accepted" } }));
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "accepted");
    await flushViews(() => retry());
    assert.equal(element.textContent, "accepted");
    requests[2].resolve(response({ viewer: { login: "refreshed" } }));
    await flushViews(() => {});
    assert.equal(element.textContent, "accepted");
    assert.equal(requests.length, 3);
  });

  it("releases an accepted query after moving to a new presentation tracker", async () => {
    const first = initialLoad();
    const next = initialLoad();
    const node = (load) =>
      h(GraphQLQuery, {
        environment: createEnvironment(endpoint, "token", { initialLoad: load }),
        query: "query initialCached { viewer { login } }",
        variables: {},
        render: ({ props }) => h("div", {}, props?.viewer.login || "loading"),
      });
    await flushViews(() => host.update(node(first)));
    requests[0].resolve(response({ viewer: { login: "cached" } }));
    await flushViews(() => {});
    await flushViews(() => host.update(node(next)));
    assert.equal(next.ready, true);
    assert.equal(requests.length, 1);
    assert.equal(element.textContent, "cached");
  });

  it("does not release the current tracker when an old query result arrives", async () => {
    const first = initialLoad();
    const next = initialLoad();
    const node = (load, id) =>
      h(GraphQLQuery, {
        environment: createEnvironment(endpoint, "token", { initialLoad: load }),
        query: "query initialStale($id: ID!) { node(id: $id) { id } }",
        variables: { id },
        render: ({ props }) => h("div", {}, props?.node.id || "loading"),
      });
    await flushViews(() => host.update(node(first, "old")));
    await flushViews(() => host.update(node(next, "current")));
    requests[0].resolve(response({ node: { id: "stale" } }));
    await flushViews(() => {});
    assert.equal(next.ready, false);
    assert.equal(element.textContent, "loading");
    requests[1].resolve(response({ node: { id: "accepted" } }));
    await flushViews(() => {});
    assert.equal(next.ready, true);
    assert.equal(element.textContent, "accepted");
  });

  it("keeps a cached query handoff pending when its variables change before the DOM flush", async () => {
    const first = initialLoad();
    const next = initialLoad();
    let view;
    const props = (load, id) => ({
      environment: createEnvironment(endpoint, "token", { initialLoad: load }),
      query: "query initialHandoff($id: ID!) { node(id: $id) { id } }",
      variables: { id },
      render: ({ props: data }) => h("div", {}, data?.node.id || "loading"),
      ref: (value) => {
        if (value) view = value;
      },
    });
    await flushViews(() => host.update(h(GraphQLQuery, props(first, "first"))));
    requests[0].resolve(response({ node: { id: "cached" } }));
    await flushViews(() => {});
    view.update(props(next, "first"));
    view.update(props(next, "next"));
    await flushViews(() => {});
    assert.equal(requests.length, 2);
    assert.equal(next.ready, false);
    requests[1].resolve(response({ node: { id: "accepted" } }));
    await flushViews(() => {});
    assert.equal(next.ready, true);
    assert.equal(element.textContent, "accepted");
  });

  for (const refresh of ["parameters", "model update"]) {
    it(`keeps a cached model handoff pending when ${refresh} change before the DOM flush`, async () => {
      const first = initialLoad();
      const next = initialLoad();
      const read = deferred();
      let updateModel,
        view,
        reads = 0;
      const activeModel = {
        onDidUpdate: (callback) => {
          updateModel = callback;
          return new Disposable();
        },
      };
      const props = (load, parameter) => ({
        model: activeModel,
        environment: { initialLoad: load },
        fetchParams: [parameter],
        fetchData: () => (++reads === 1 ? Promise.resolve({ value: "cached" }) : read.promise),
        children: (data) => h("div", {}, data?.value || "loading"),
        ref: (value) => {
          if (value) view = value;
        },
      });
      await flushViews(() => host.update(h(ObserveModel, props(first, "first"))));
      assert.equal(first.ready, true);
      view.update(props(next, "first"));
      if (refresh === "parameters") view.update(props(next, "next"));
      else updateModel();
      await flushViews(() => {});
      assert.equal(reads, 2);
      assert.equal(next.ready, false);
      read.resolve({ value: "accepted" });
      await flushViews(() => {});
      assert.equal(next.ready, true);
      assert.equal(element.textContent, "accepted");
    });
  }

  it("retains a refreshing query before removing its pending nested request", async () => {
    const load = initialLoad();
    const environment = createEnvironment(endpoint, "token", { initialLoad: load });
    let retry;
    await flushViews(() =>
      host.update(
        h(GraphQLQuery, {
          environment,
          query: "query initialRefreshParent { viewer { login } }",
          variables: {},
          render: ({ props, retry: retryQuery }) => {
            retry = retryQuery;
            return props
              ? h(GraphQLQuery, {
                  environment,
                  query: "query initialRefreshChild { viewer { login } }",
                  variables: {},
                  render: ({ props: child }) => h("div", {}, child?.viewer.login || "loading"),
                })
              : null;
          },
        }),
      ),
    );
    requests[0].resolve(response({ viewer: { login: "parent" } }));
    await flushViews(() => {});
    assert.equal(load.pending.size, 1);
    await flushViews(() => retry());
    assert.equal(requests[1].options.signal.aborted, true);
    assert.equal(load.ready, false);
    assert.equal(load.pending.size, 1);
    requests[2].resolve(response({ viewer: { login: "parent refreshed" } }));
    await flushViews(() => {});
    assert.equal(requests.length, 4);
    assert.equal(load.ready, false);
    requests[3].resolve(response({ viewer: { login: "accepted" } }));
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "accepted");
  });

  it("retains a refreshing model while its accepted view replaces a pending nested query", async () => {
    const load = initialLoad();
    const environment = createEnvironment(endpoint, "token", { initialLoad: load });
    const read = deferred();
    let updateModel,
      reads = 0;
    const activeModel = {
      onDidUpdate: (callback) => {
        updateModel = callback;
        return new Disposable();
      },
    };
    await flushViews(() =>
      host.update(
        h(ObserveModel, {
          model: activeModel,
          environment,
          fetchData: () => (++reads === 1 ? Promise.resolve({ stage: "first" }) : read.promise),
          children: (data) =>
            data
              ? h(
                  data.stage === "first" ? "div" : "section",
                  {},
                  h(GraphQLQuery, {
                    environment,
                    query: "query initialRefreshModelChild { viewer { login } }",
                    variables: {},
                    render: ({ props }) => h("div", {}, props?.viewer.login || "loading"),
                  }),
                )
              : null,
        }),
      ),
    );
    assert.equal(requests.length, 1);
    assert.equal(load.pending.size, 1);
    updateModel();
    assert.equal(load.pending.size, 2);
    read.resolve({ stage: "next" });
    await flushViews(() => {});
    assert.equal(requests[0].options.signal.aborted, true);
    assert.equal(requests.length, 2);
    assert.equal(load.ready, false);
    assert.equal(load.pending.size, 1);
    requests[1].resolve(response({ viewer: { login: "accepted" } }));
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "accepted");
  });

  it("shows progress when retrying a terminal query error after the presentation is ready", async () => {
    const load = initialLoad();
    let retry;
    await flushViews(() =>
      host.update(
        h(GraphQLQuery, {
          environment: createEnvironment(endpoint, "token", { initialLoad: load }),
          query: "query initialRetryError { viewer { login } }",
          variables: {},
          render: ({ error, props, retry: retryQuery }) => {
            retry = retryQuery;
            return h("div", {}, error ? "failed" : props?.viewer.login || "loading");
          },
        }),
      ),
    );
    requests[0].reject(new Error("Query failed"));
    await flushViews(() => {});
    assert.equal(load.ready, true);
    assert.equal(element.textContent, "failed");
    await flushViews(() => retry());
    assert.equal(element.textContent, "loading");
    requests[1].resolve(response({ viewer: { login: "accepted" } }));
    await flushViews(() => {});
    assert.equal(element.textContent, "accepted");
  });
});
