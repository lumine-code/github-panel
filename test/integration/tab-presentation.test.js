/** @babel */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Disposable } from "lumine";
import TabPresentation from "../../lib/models/tab-presentation.js";
import InitialLoad from "../../lib/models/initial-load.js";
import ObserveModel from "../../lib/views/observe-model.js";
import { createViewHost, flushViews, h } from "../../spec/helpers/etch.js";

describe("GitHub tab presentation snapshots", () => {
  it("matches model, parameters, query variables and authentication identities", () => {
    const cache = new TabPresentation();
    const model = {};
    const endpoint = {};
    const environment = { endpoint, token: "first" };
    const data = { value: "accepted" };
    cache.writeModel("token", model, [endpoint], data);
    assert.deepEqual(cache.readModel("token", model, [endpoint]), { data });
    assert.equal(cache.readModel("token", {}, [endpoint]), null);
    assert.equal(cache.readModel("token", model, [{}]), null);
    assert.equal(cache.readModel("repository", model, [endpoint]), null);

    cache.writeQuery(environment, "query", { owner: "one", name: "repo" }, data);
    assert.deepEqual(cache.readQuery(environment, "query", { name: "repo", owner: "one" }), {
      data,
    });
    assert.equal(cache.readQuery(environment, "other", { owner: "one", name: "repo" }), null);
    assert.equal(cache.readQuery(environment, "query", { owner: "two", name: "repo" }), null);
    assert.equal(
      cache.readQuery({ endpoint, token: "second" }, "query", { owner: "one", name: "repo" }),
      null,
    );
    assert.equal(
      cache.readQuery({ endpoint: {}, token: "first" }, "query", { owner: "one", name: "repo" }),
      null,
    );
  });

  it("ignores failed values and responses from before invalidation", () => {
    const cache = new TabPresentation();
    const model = {};
    const environment = { endpoint: {}, token: "token" };
    const revision = cache.revision;
    cache.writeModel("repository", model, [], { old: true });
    cache.writeQuery(environment, "query", {}, { old: true });
    cache.clear();
    cache.writeModel("repository", model, [], { late: true }, revision);
    cache.writeQuery(environment, "query", {}, { late: true }, revision);
    assert.equal(cache.readModel("repository", model, []), null);
    assert.equal(cache.readQuery(environment, "query", {}), null);
    for (const data of [null, undefined, new Error("Failed")]) {
      cache.writeModel("repository", model, [], data);
      cache.writeQuery(environment, "query", {}, data);
    }
    assert.equal(cache.readModel("repository", model, []), null);
    assert.equal(cache.readQuery(environment, "query", {}), null);
    cache.writeModel("repository", model, [], { restored: true });
    cache.writeModel("repository", model, [], null);
    assert.equal(cache.readModel("repository", model, []), null);
  });

  it("evicts the least recently read or written query after 64 identities", () => {
    const cache = new TabPresentation();
    const environment = { endpoint: {}, token: "token" };
    for (let branch = 0; branch < 64; branch++) {
      cache.writeQuery(environment, "query", { branch }, { branch });
    }
    cache.readQuery(environment, "query", { branch: 0 });
    cache.writeQuery(environment, "query", { branch: 1 }, { updated: true });
    cache.writeQuery(environment, "query", { branch: 64 }, { branch: 64 });
    assert.equal(cache.readQuery(environment, "query", { branch: 2 }), null);
    assert.deepEqual(cache.readQuery(environment, "query", { branch: 0 }), { data: { branch: 0 } });
    assert.deepEqual(cache.readQuery(environment, "query", { branch: 1 }), {
      data: { updated: true },
    });
    assert.deepEqual(cache.readQuery(environment, "query", { branch: 64 }), {
      data: { branch: 64 },
    });
  });
});

describe("GitHub tab repository snapshot acceptance", () => {
  let element, host, cache, load, loading, destroyed, model, settle;

  beforeEach(() => {
    element = document.createElement("div");
    globalThis.attachToDOM(element);
    host = createViewHost(element);
    cache = new TabPresentation();
    load = new InitialLoad();
    load.presentationCache = cache;
    loading = false;
    destroyed = false;
    model = {
      isLoading: () => loading,
      isDestroyed: () => destroyed,
      onDidUpdate: () => new Disposable(),
    };
  });

  afterEach(async () => {
    await host.destroy();
    load.dispose();
    element.remove();
  });

  async function mountRead() {
    await flushViews(() =>
      host.update(
        h(ObserveModel, {
          model,
          snapshotKey: "repository",
          environment: { initialLoad: load },
          fetchData: () => new Promise((resolve) => (settle = resolve)),
          children: (data) => h("div", {}, data?.value || "loading"),
        }),
      ),
    );
  }

  it("does not cache a provisional read that settles after the repository is ready", async () => {
    loading = true;
    await mountRead();
    loading = false;
    await flushViews(() => settle({ value: "provisional" }));
    assert.equal(cache.readModel("repository", model, []), null);
  });

  it("does not cache a read whose repository was destroyed while it was pending", async () => {
    await mountRead();
    destroyed = true;
    await flushViews(() => settle({ value: "discarded" }));
    assert.equal(cache.readModel("repository", model, []), null);
    assert.equal(element.textContent, "loading");
  });

  it("caches an accepted live read and rejects its late write after invalidation", async () => {
    await mountRead();
    await flushViews(() => settle({ value: "accepted" }));
    assert.deepEqual(cache.readModel("repository", model, []), { data: { value: "accepted" } });
    await host.destroy();
    host = createViewHost(element);
    cache.clear();
    await mountRead();
    cache.clear();
    await flushViews(() => settle({ value: "old generation" }));
    assert.equal(cache.readModel("repository", model, []), null);
  });
});
