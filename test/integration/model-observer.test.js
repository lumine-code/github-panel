/** @babel */
import { mock, describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
// Ported from pulsar-edit/github test/models/model-observer.test.js.
import { Emitter } from "lumine";
import ModelObserver from "../../lib/models/model-observer.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function until(predicate) {
  for (let tick = 0; tick < 10000; tick++) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error("Model refresh did not finish");
}

class Model {
  constructor(a, b) {
    this.a = a;
    this.b = b;
    this.emitter = new Emitter();
    this.fetchA = mock.fn(() => Promise.resolve(this.a));
    this.fetchB = mock.fn(() => Promise.resolve(this.b));
  }

  onDidUpdate(cb) {
    return this.emitter.on("did-update", cb);
  }

  didUpdate() {
    return this.emitter.emit("did-update");
  }

  destroy() {
    this.emitter.dispose();
  }
}

describe("ModelObserver", () => {
  let model1, model2, observer, fetchDataStub, didUpdateStub;

  beforeEach((t) => {
    model1 = new Model("a", "b");
    model2 = new Model("A", "B");
    didUpdateStub = t.mock.fn();
    fetchDataStub = t.mock.fn(async (model) => ({
      a: await model.fetchA(),
      b: await model.fetchB(),
    }));
    observer = new ModelObserver({
      fetchData: fetchDataStub,
      didUpdate: didUpdateStub,
    });
  });

  afterEach(() => {
    observer.destroy();
    model1.destroy();
    model2.destroy();
  });

  it("fetches data asynchronously when the active model is set", async () => {
    observer.setActiveModel(model1);
    assert.equal(didUpdateStub.mock.callCount(), 1);
    assert.equal(observer.getActiveModel(), model1);
    assert.deepEqual(didUpdateStub.mock.calls[0].arguments, [model1]);
    assert.equal(observer.getActiveModelData(), null);

    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 1);
    assert.equal(model1.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 2);
    assert.deepEqual(didUpdateStub.mock.calls[1].arguments, [model1]);
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });

    observer.setActiveModel(model2);
    assert.equal(observer.getActiveModel(), model2);
    assert.equal(didUpdateStub.mock.callCount(), 3);
    assert.deepEqual(didUpdateStub.mock.calls[2].arguments, [model2]);
    assert.equal(observer.getActiveModelData(), null);

    await observer.lastFetchDataPromise;
    assert.equal(model2.fetchA.mock.callCount(), 1);
    assert.equal(model2.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 4);
    assert.deepEqual(observer.getActiveModelData(), { a: "A", b: "B" });

    observer.setActiveModel(null);
    assert.equal(observer.getActiveModel(), null);
    assert.equal(observer.getActiveModelData(), null);
    assert.equal(didUpdateStub.mock.callCount(), 5);
    assert.deepEqual(didUpdateStub.mock.calls[4].arguments, [null]);
  });

  it("fetches data asynchronously when the model is updated", async () => {
    observer.setActiveModel(model1);
    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 1);
    assert.equal(model1.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 2);
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });

    model1.a = "Ayy";
    model1.b = "Bee";
    model1.didUpdate();

    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 2);
    assert.equal(model1.fetchB.mock.callCount(), 2);
    assert.equal(didUpdateStub.mock.callCount(), 3);
    assert.deepEqual(observer.getActiveModelData(), { a: "Ayy", b: "Bee" });
  });

  it("enqueues a fetch if the model changes during a fetch", async () => {
    observer.setActiveModel(model1);
    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 1);
    assert.equal(model1.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 2);
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });

    fetchDataStub.mock.resetCalls();
    didUpdateStub.mock.resetCalls();
    // Update once...
    model1.didUpdate();
    // fetchData called immediately
    assert.equal(fetchDataStub.mock.callCount(), 1);

    // Update again on the same tick
    model1.didUpdate();
    // second fetchData not yet called
    assert.equal(fetchDataStub.mock.callCount(), 1);

    assert.ok(didUpdateStub.mock.callCount() === 0);
    await observer.lastFetchDataPromise;
    assert.ok(didUpdateStub.mock.callCount() === 0);
    // second fetchData started immediately after the previous one ends
    assert.equal(fetchDataStub.mock.callCount(), 2);

    await observer.lastFetchDataPromise;
    assert.equal(didUpdateStub.mock.callCount(), 1);
  });

  it("enqueues at most one pending fetch", async () => {
    observer.setActiveModel(model1);
    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 1);
    assert.equal(model1.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 2);
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });

    fetchDataStub.mock.resetCalls();
    didUpdateStub.mock.resetCalls();
    // Update once...
    model1.didUpdate();
    // fetchData called immediately
    assert.equal(fetchDataStub.mock.callCount(), 1);

    for (let i = 0; i < 10; i++) {
      model1.didUpdate();
    }

    // no updates triggered immediate fetches
    assert.equal(fetchDataStub.mock.callCount(), 1);

    assert.ok(didUpdateStub.mock.callCount() === 0);
    await observer.lastFetchDataPromise;
    assert.ok(didUpdateStub.mock.callCount() === 0);
    // second fetchData started immediately after the previous one ends
    assert.equal(fetchDataStub.mock.callCount(), 2);

    await observer.lastFetchDataPromise;
    assert.equal(didUpdateStub.mock.callCount(), 1);
    // none of the other 9 updates trigger, as they were essentially duplicates
    assert.equal(fetchDataStub.mock.callCount(), 2);
  });

  it("keeps accepted repository data while a queued update supersedes an older local diff", async () => {
    await observer.setActiveModel(model1);
    const accepted = observer.getActiveModelData();
    const stale = deferred();
    const latest = deferred();
    fetchDataStub.mock.mockImplementation(
      (
        (values) => () =>
          values.shift()
      )([stale.promise, latest.promise]),
    );
    didUpdateStub.mock.resetCalls();
    model1.didUpdate();
    model1.didUpdate();
    stale.resolve({ a: "old local diff", b: "unchanged file and PR SHA" });
    await until(() => fetchDataStub.mock.callCount() === 3);

    assert.equal(observer.getActiveModelData(), accepted);
    assert.equal(didUpdateStub.mock.callCount(), 0);
    latest.resolve({ a: "current local diff", b: "unchanged file and PR SHA" });
    await observer.getLastModelDataRefreshPromise();
    assert.equal(observer.getActiveModelData().a, "current local diff");
    assert.deepEqual(
      didUpdateStub.mock.calls.map((call) => call.arguments),
      [[model1]],
    );
  });

  for (const error of [
    Object.assign(new Error("Repository read was superseded"), { code: "ABORT_ERR" }),
    Object.assign(new Error("Repository read was superseded"), { name: "AbortError" }),
  ]) {
    it(`keeps accepted data during a live ${error.code || error.name} and publishes its pending replacement`, async (t) => {
      await observer.setActiveModel(model1);
      const accepted = observer.getActiveModelData();
      const superseded = deferred();
      const latest = deferred();
      fetchDataStub.mock.mockImplementation(
        (
          (values) => () =>
            values.shift()
        )([superseded.promise, latest.promise]),
      );
      didUpdateStub.mock.resetCalls();
      t.mock.method(console, "error", () => {});
      model1.didUpdate();
      model1.didUpdate();
      superseded.reject(error);
      await until(() => fetchDataStub.mock.callCount() === 3);

      assert.equal(observer.getActiveModelData(), accepted);
      assert.equal(didUpdateStub.mock.callCount(), 0);
      assert.equal(console.error.mock.callCount(), 0);
      latest.resolve({ a: "latest", b: "valid repository" });
      await observer.getLastModelDataRefreshPromise();
      assert.deepEqual(observer.getActiveModelData(), { a: "latest", b: "valid repository" });
      assert.deepEqual(
        didUpdateStub.mock.calls.map((call) => call.arguments),
        [[model1]],
      );
    });
  }

  it("does not retry a live aborted read without a newer model update", async (t) => {
    await observer.setActiveModel(model1);
    const accepted = observer.getActiveModelData();
    const error = Object.assign(new Error("Read canceled"), { name: "AbortError" });
    fetchDataStub.mock.mockImplementation(() => Promise.reject(error));
    didUpdateStub.mock.resetCalls();
    t.mock.method(console, "error", () => {});
    await observer.refreshModelData();

    assert.equal(observer.getActiveModelData(), accepted);
    assert.equal(didUpdateStub.mock.callCount(), 0);
    assert.equal(fetchDataStub.mock.callCount(), 2);
    assert.equal(console.error.mock.callCount(), 0);
  });

  it("clears accepted data for a terminal repository failure with an abort name and pending read", async () => {
    await observer.setActiveModel(model1);
    const terminal = deferred();
    const replacement = deferred();
    fetchDataStub.mock.mockImplementation(
      (
        (values) => () =>
          values.shift()
      )([terminal.promise, replacement.promise]),
    );
    didUpdateStub.mock.resetCalls();
    model1.didUpdate();
    model1.didUpdate();
    terminal.reject(
      Object.assign(new Error("Repository removed"), {
        code: "ERR_GIT_REPOSITORY_UNAVAILABLE",
        name: "AbortError",
      }),
    );
    await until(() => fetchDataStub.mock.callCount() === 3);

    assert.equal(observer.getActiveModelData(), null);
    assert.deepEqual(
      didUpdateStub.mock.calls.map((call) => call.arguments),
      [[model1]],
    );
    replacement.resolve({ a: "replacement", b: "repository" });
    await observer.getLastModelDataRefreshPromise();
    assert.equal(observer.getActiveModelData().a, "replacement");
  });

  it("does not restore an aborted model after a different model has published data", async () => {
    await observer.setActiveModel(model1);
    const old = deferred();
    fetchDataStub.mock.mockImplementation(
      (
        (values) => () =>
          values.shift()
      )([old.promise, Promise.resolve({ a: "current", b: "account" })]),
    );
    const oldRefresh = observer.refreshModelData();
    await observer.setActiveModel(model2);
    didUpdateStub.mock.resetCalls();
    old.reject(Object.assign(new Error("Previous read canceled"), { code: "ABORT_ERR" }));
    await oldRefresh;

    assert.equal(observer.getActiveModel(), model2);
    assert.deepEqual(observer.getActiveModelData(), { a: "current", b: "account" });
    assert.equal(didUpdateStub.mock.callCount(), 0);
  });

  it("clears any pending update and fetches immediately when the active model is set", async () => {
    observer.setActiveModel(model1);
    await observer.lastFetchDataPromise;
    assert.equal(model1.fetchA.mock.callCount(), 1);
    assert.equal(model1.fetchB.mock.callCount(), 1);
    assert.equal(didUpdateStub.mock.callCount(), 2);
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });

    fetchDataStub.mock.resetCalls();
    didUpdateStub.mock.resetCalls();
    // Update once...
    model1.didUpdate();
    // fetchData called immediately
    assert.equal(fetchDataStub.mock.callCount(), 1);
    // Update again...
    model1.didUpdate();
    const originalFetchPromise = observer.lastFetchDataPromise;

    observer.setActiveModel(model2);
    // Model changed, so we fetch new data immediately
    assert.equal(fetchDataStub.mock.callCount(), 2);
    assert.deepEqual(fetchDataStub.mock.calls[1].arguments, [model2]);
    await originalFetchPromise;
    // Original fetch data has been discarded as it is now stale
    assert.equal(observer.getActiveModelData(), null);
    await observer.lastFetchDataPromise;
    // The previously pending fetch does not occur
    assert.equal(fetchDataStub.mock.callCount(), 2);
    assert.deepEqual(observer.getActiveModelData(), { a: "A", b: "B" });
  });

  it("clears unavailable repository data and recovers on the next update", async (t) => {
    await observer.setActiveModel(model1);
    const request = deferred();
    fetchDataStub.mock.mockImplementation(() => request.promise);
    t.mock.method(console, "error", () => {});
    model1.didUpdate();
    request.reject(
      Object.assign(new Error("Git repository is unavailable during history"), {
        code: "ERR_GIT_REPOSITORY_UNAVAILABLE",
        reason: "working-directory-missing",
      }),
    );

    await assert.doesNotReject(observer.getLastModelDataRefreshPromise());
    assert.equal(observer.getActiveModelData(), null);
    assert.equal(console.error.mock.callCount(), 0);
    assert.deepEqual(didUpdateStub.mock.calls.at(-1).arguments, [model1]);

    fetchDataStub.mock.mockImplementation(
      ((value) => () => {
        return value;
      })(Promise.resolve({ a: "moved", b: "repository" })),
    );
    model1.didUpdate();
    await observer.getLastModelDataRefreshPromise();
    assert.deepEqual(observer.getActiveModelData(), { a: "moved", b: "repository" });
  });

  it("reports an unexpected background read failure and keeps the last valid data", async (t) => {
    await observer.setActiveModel(model1);
    const error = new Error("Permission denied reading Git config");
    fetchDataStub.mock.mockImplementation(
      ((value) => () => {
        return value;
      })(Promise.reject(error)),
    );
    t.mock.method(console, "error", () => {});
    model1.didUpdate();

    await assert.doesNotReject(observer.getLastModelDataRefreshPromise());
    assert.ok(
      console.error.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, ["GitHub panel model data refresh failed", error]),
      ),
    );
    assert.deepEqual(observer.getActiveModelData(), { a: "a", b: "b" });
  });

  it("clears data when repository destruction aborts an in-flight read", async (t) => {
    await observer.setActiveModel(model1);
    const request = deferred();
    fetchDataStub.mock.mockImplementation(() => request.promise);
    t.mock.method(console, "error", () => {});
    model1.didUpdate();
    model1.isDestroyed = () => true;
    request.reject(Object.assign(new Error("The operation was aborted"), { code: "ABORT_ERR" }));
    await assert.doesNotReject(observer.getLastModelDataRefreshPromise());

    assert.equal(observer.getActiveModelData(), null);
    assert.equal(console.error.mock.callCount(), 0);
    model1.didUpdate();
    assert.equal(fetchDataStub.mock.callCount(), 2);
  });

  it("does not restore a model cleared while its read is in flight", async () => {
    const request = deferred();
    fetchDataStub.mock.mockImplementation(() => request.promise);
    const refresh = observer.setActiveModel(model1);
    observer.setActiveModel(null);
    didUpdateStub.mock.resetCalls();
    request.resolve({ a: "old", b: "repository" });
    await refresh;

    assert.equal(observer.getActiveModel(), null);
    assert.equal(observer.getActiveModelData(), null);
    assert.equal(didUpdateStub.mock.callCount(), 0);
  });

  for (const outcome of ["resolve", "reject"]) {
    it(`does not drain a new model's queued refresh when an old read ${outcome}s`, async (t) => {
      const oldRequest = deferred();
      const currentRequest = deferred();
      const queuedRequest = deferred();
      fetchDataStub.mock.mockImplementation(
        (
          (values) => () =>
            values.shift()
        )([oldRequest.promise, currentRequest.promise, queuedRequest.promise]),
      );
      t.mock.method(console, "error", () => {});
      const oldRefresh = observer.setActiveModel(model1);
      const currentRefresh = observer.setActiveModel(model2);
      model2.didUpdate();
      didUpdateStub.mock.resetCalls();

      oldRequest[outcome](outcome === "resolve" ? { a: "stale" } : new Error("Old read failed"));
      await oldRefresh;
      assert.equal(fetchDataStub.mock.callCount(), 2);
      assert.equal(observer.hasPendingUpdate(), true);
      assert.equal(observer.getActiveModelData(), null);
      assert.equal(didUpdateStub.mock.callCount(), 0);
      assert.equal(console.error.mock.callCount(), 0);

      currentRequest.resolve({ a: "current" });
      await currentRefresh;
      assert.equal(fetchDataStub.mock.callCount(), 3);
      assert.deepEqual(fetchDataStub.mock.calls.at(-1).arguments, [model2]);
      queuedRequest.resolve({ a: "latest" });
      await observer.getLastModelDataRefreshPromise();
      assert.deepEqual(observer.getActiveModelData(), { a: "latest" });
    });
  }

  for (const outcome of ["resolve", "reject"]) {
    it(`discards a read that ${outcome}s after the observer is destroyed`, async (t) => {
      const request = deferred();
      fetchDataStub.mock.mockImplementation(() => request.promise);
      t.mock.method(console, "error", () => {});
      const refresh = observer.setActiveModel(model1);
      model1.didUpdate();
      observer.destroy();
      didUpdateStub.mock.resetCalls();

      request[outcome](outcome === "resolve" ? { a: "stale" } : new Error("Destroyed read failed"));
      await refresh;
      model1.didUpdate();
      observer.refreshModelData();
      observer.setActiveModel(model2);
      assert.equal(fetchDataStub.mock.callCount(), 1);
      assert.equal(didUpdateStub.mock.callCount(), 0);
      assert.equal(observer.getActiveModelData(), null);
      assert.equal(observer.hasPendingUpdate(), false);
      assert.equal(console.error.mock.callCount(), 0);
    });
  }
});
