/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, View, createViewHost, flushViews } from "../../spec/helpers/etch.js";
import GraphQLQuery from "../../lib/graphql/query.js";
import createPaginationView from "../../lib/graphql/pagination.js";
import createRefetchView from "../../lib/graphql/refetch.js";
import EmojiReactionsController from "../../lib/controllers/emoji-reactions-controller.js";
import ObserveModel from "../../lib/views/observe-model.js";
import { Disposable } from "lumine";

function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function response(data) {
  return { status: 200, headers: { get: () => null }, json: () => Promise.resolve({ data }) };
}
function resource(id, ids, hasMore = true) {
  return {
    id,
    connection: {
      edges: ids.map((value) => ({ cursor: value, node: { id: value } })),
      pageInfo: { hasNextPage: hasMore, endCursor: ids[ids.length - 1] },
    },
  };
}
class ResultView extends View {
  constructor(props, children) {
    super(props, children);
    this.initialize();
  }
  render() {
    return h(
      "span",
      {},
      this.props.label ||
        this.props.resource?.connection.edges.map((edge) => edge.node.id).join(","),
    );
  }
}

describe("native GraphQL data views", () => {
  let element, host, requests, environment;
  beforeEach((t) => {
    element = document.createElement("div");
    document.body.appendChild(element);
    host = createViewHost(element);
    requests = [];
    environment = {
      endpoint: { getGraphQLRoot: () => "https://api.github.com/graphql" },
      token: "token",
      variables: { commentCount: 17 },
    };
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(window, "fetch", (_url, options) => {
      const request = { ...deferred(), options };
      requests.push(request);
      return request.promise;
    });
  });
  afterEach(async () => {
    await host.destroy();
    element.remove();
  });

  it("replaces query variables without committing an old result or its environment", async () => {
    let childEnvironment;
    const props = (id) => ({
      environment,
      query: "query querySpec($id: ID!) { node(id:$id) { id } }",
      variables: { id },
      render: ({ props: data }) =>
        h(ResultView, {
          label: data?.node.id || "loading",
          ref: (view) => {
            if (view) childEnvironment = view.props.environment;
          },
        }),
    });
    await flushViews(() => host.update(h(GraphQLQuery, props("A"))));
    await flushViews(() => host.update(h(GraphQLQuery, props("B"))));
    assert.equal(requests[0].options.signal.aborted, true);
    requests[1].resolve(response({ node: { id: "B" } }));
    await flushViews(() => {});
    requests[0].resolve(response({ node: { id: "A" } }));
    await flushViews(() => {});
    assert.equal(element.textContent, "B");
    assert.equal(childEnvironment.token, "token");
    assert.deepEqual(childEnvironment.variables, { id: "B" });
  });

  it("passes base variables, appends immutable deduplicated pages and settles cancellation", async () => {
    let view;
    const config = {
      query: "query paginationSpec($id:ID!,$commentCount:Int!){ resource{id} }",
      getConnectionFromProps: (props) => props.resource.connection,
      getVariables: (props, { cursor }, base) => ({
        id: props.resource.id,
        cursor,
        commentCount: base.commentCount,
      }),
    };
    const Paginated = createPaginationView(ResultView, { resource: null }, config);
    const seed = resource("A", ["1"]);
    await flushViews(() =>
      host.update(
        h(Paginated, {
          environment,
          resource: seed,
          ref: (value) => {
            view = value;
          },
        }),
      ),
    );
    view.relay.loadMore(50);
    assert.equal(JSON.parse(requests[0].options.body).variables.commentCount, 17);
    requests[0].resolve(response({ resource: resource("A", ["1", "2"], false) }));
    await flushViews(() => {});
    assert.equal(element.textContent, "1,2");
    assert.equal(seed.connection.edges.length, 1);
    assert.equal(view.relay.hasMore(), false);
    await flushViews(() =>
      host.update(
        h(Paginated, {
          environment,
          resource: resource("B", ["3"]),
          ref: (value) => {
            view = value;
          },
        }),
      ),
    );
    const cancelled = view.relay.loadMore(50);
    cancelled.dispose();
    assert.equal(requests[1].options.signal.aborted, true);
    assert.equal(view.relay.isLoading(), false);
    view.relay.loadMore(50);
    requests[2].resolve(response({ resource: resource("B", ["4"], false) }));
    requests[1].resolve(response({ resource: resource("B", ["old"], false) }));
    await flushViews(() => {});
    assert.equal(element.textContent, "3,4");
  });

  it("refreshes all declared fragments and ignores a late previous refresh", async () => {
    class BothView extends View {
      constructor(props, children) {
        super(props, children);
        this.initialize();
      }
      render() {
        return h("span", {}, `${this.props.repository.id}:${this.props.pullRequest.id}`);
      }
    }
    const Refetched = createRefetchView(
      BothView,
      { repository: null, pullRequest: null },
      "query refetchSpec($id:ID!){ repository{id} pullRequest{id} }",
    );
    let view;
    await flushViews(() =>
      host.update(
        h(Refetched, {
          environment,
          repository: { id: "r0" },
          pullRequest: { id: "p0" },
          ref: (value) => {
            view = value;
          },
        }),
      ),
    );
    view.relay.refetch({ id: "old" });
    view.relay.refetch({ id: "new" });
    requests[1].resolve(response({ repository: { id: "r1" }, pullRequest: { id: "p1" } }));
    requests[0].resolve(response({ repository: { id: "old" }, pullRequest: { id: "old" } }));
    await flushViews(() => {});
    assert.equal(element.textContent, "r1:p1");
  });

  it("invalidates pagination immediately when a connection and token change", async () => {
    const Paginated = createPaginationView(
      ResultView,
      { resource: null },
      {
        query: "query pageIdentitySpec($id:ID!){ resource{id} }",
        getConnectionFromProps: (props) => props.resource.connection,
        getVariables: (props) => ({ id: props.resource.id }),
      },
    );
    let view;
    const first = {
      environment,
      resource: resource("A", ["a"]),
      ref: (value) => {
        if (value) view = value;
      },
    };
    await flushViews(() => host.update(h(Paginated, first)));
    view.relay.loadMore(50);
    view.update({
      ...first,
      resource: resource("B", ["b"]),
      environment: { ...environment, token: "new-token" },
    });
    assert.equal(requests[0].options.signal.aborted, true);
    assert.equal(view.relay.isLoading(), false);
    view.relay.loadMore(50);
    requests[0].resolve(response({ resource: resource("A", ["old"], false) }));
    requests[1].resolve(response({ resource: resource("B", ["new"], false) }));
    await flushViews(() => {});
    assert.equal(element.textContent, "b,new");
  });

  it("publishes reaction mutation results without a normalized React data store", async (t) => {
    let view;
    await flushViews(() =>
      host.update(
        h(EmojiReactionsController, {
          environment,
          reactable: { id: "comment", viewerCanReact: true, reactionGroups: [] },
          tooltips: lumine.tooltips,
          reportRelayError: t.mock.fn(),
          ref: (value) => {
            if (value) view = value;
          },
        }),
      ),
    );
    const added = view.addReaction("THUMBS_UP");
    const groups = [{ content: "THUMBS_UP", viewerHasReacted: true, users: { totalCount: 1 } }];
    requests[0].resolve(
      response({ addReaction: { subject: { id: "comment", reactionGroups: groups } } }),
    );
    await flushViews(() => added);
    assert.equal(element.querySelectorAll(".github-panel-EmojiReactions-group.selected").length, 1);
    const removed = view.removeReaction("THUMBS_UP");
    requests[1].resolve(
      response({ removeReaction: { subject: { id: "comment", reactionGroups: [] } } }),
    );
    await flushViews(() => removed);
    assert.ok(element.querySelectorAll(".github-panel-EmojiReactions-group.selected").length === 0);
  });

  it("passes a query environment through callbacks owned by a nested data view", async () => {
    let inherited;
    const model = { onDidUpdate: () => new Disposable(), isDestroyed: () => false };
    await flushViews(() =>
      host.update(
        h(GraphQLQuery, {
          environment,
          query: "query nestedEnvironment { node { id } }",
          variables: { id: "A" },
          render: () =>
            h(ObserveModel, {
              model,
              fetchData: () => Promise.resolve("nested"),
              children: (value) =>
                h(ResultView, {
                  label: value || "waiting",
                  environment: undefined,
                  ref: (view) => {
                    if (view) inherited = view.props.environment;
                  },
                }),
            }),
        }),
      ),
    );
    requests[0].resolve(response({ node: { id: "A" } }));
    await flushViews(() => {});
    assert.equal(element.textContent, "nested");
    assert.equal(inherited.token, "token");
    assert.deepEqual(inherited.variables, { id: "A" });
  });
});
