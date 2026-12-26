/** @babel */
import { describe, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
// Ported from pulsar-edit/github test/models/ref-holder.test.js.
import RefHolder from "../../lib/models/ref-holder.js";

describe("RefHolder", () => {
  let sub;

  afterEach(() => {
    if (sub) {
      sub.dispose();
    }
  });

  it("begins empty", () => {
    const h = new RefHolder();
    assert.equal(h.isEmpty(), true);
    assert.throws(
      () => h.get(),
      (error) => error instanceof Error && /empty/.test(error.message),
    );
  });

  it("does not become populated when assigned null", () => {
    const h = new RefHolder();
    h.setter(null);
    assert.equal(h.isEmpty(), true);
  });

  it("provides synchronous access to its current value", () => {
    const h = new RefHolder();
    h.setter(1234);
    assert.equal(h.isEmpty(), false);
    assert.equal(h.get(), 1234);
  });

  describe("map", () => {
    it("returns an empty RefHolder as-is", () => {
      const h = new RefHolder();
      assert.equal(
        h.map(() => 14),
        h,
      );
    });

    it("returns a new RefHolder wrapping the value returned from its present block", () => {
      const h = new RefHolder();
      h.setter(12);
      assert.equal(h.map((x) => x + 1).get(), 13);
    });

    it("returns a RefHolder returned from its present block", () => {
      const h0 = new RefHolder();
      h0.setter(14);

      const o = h0.map(() => {
        const h1 = new RefHolder();
        h1.setter(12);
        return h1;
      });

      assert.equal(o.get(), 12);
    });

    it("returns a new RefHolder wrapping the value returned from its absent block", () => {
      const h = new RefHolder();
      const o = h.map(
        () => 1,
        () => 2,
      );
      assert.equal(o.get(), 2);
    });

    it("returns a RefHolder returned from its absent block", () => {
      const h0 = new RefHolder();
      const o = h0.map(
        () => 1,
        () => {
          const h1 = new RefHolder();
          h1.setter(1);
          return h1;
        },
      );
      assert.equal(o.get(), 1);
    });
  });

  describe("getOr", () => {
    it("returns the RefHolder's value if it is non-empty", () => {
      const h = new RefHolder();
      h.setter(1234);
      assert.equal(h.getOr(5678), 1234);
    });

    it("returns its argument if the RefHolder is empty", () => {
      const h = new RefHolder();
      assert.equal(h.getOr(5678), 5678);
    });
  });

  it("notifies subscribers when it becomes available", (t) => {
    const h = new RefHolder();
    const callback = t.mock.fn();
    sub = h.observe(callback);

    h.setter(1);
    assert.ok(callback.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [1])));

    h.setter(2);
    assert.ok(callback.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [2])));

    sub.dispose();

    h.setter(3);
    assert.ok(!callback.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [3])));
  });

  it("immediately notifies new subscribers if it is already available", (t) => {
    const h = new RefHolder();
    h.setter(12);

    const callback = t.mock.fn();
    sub = h.observe(callback);
    assert.ok(callback.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [12])));
  });

  it("does not notify subscribers when it is assigned the same value", (t) => {
    const h = new RefHolder();
    h.setter(12);

    const callback = t.mock.fn();
    sub = h.observe(callback);

    callback.mock.resetCalls();
    h.setter(12);
    assert.equal(callback.mock.callCount(), 0);
  });

  it("does not notify subscribers when it becomes empty", (t) => {
    const h = new RefHolder();
    h.setter(12);
    assert.equal(h.isEmpty(), false);

    const callback = t.mock.fn();
    sub = h.observe(callback);

    callback.mock.resetCalls();
    h.setter(null);
    assert.equal(h.isEmpty(), true);
    assert.equal(callback.mock.callCount(), 0);

    callback.mock.resetCalls();
    h.setter(undefined);
    assert.equal(h.isEmpty(), true);
    assert.equal(callback.mock.callCount(), 0);
  });

  it("resolves a promise when it becomes available", async () => {
    const thing = Symbol("Thing");
    const h = new RefHolder();

    const promise = h.getPromise();

    h.setter(thing);
    assert.equal(await promise, thing);
    assert.equal(await h.getPromise(), thing);
  });

  describe(".on()", () => {
    it("returns an existing RefHolder as-is", () => {
      const original = new RefHolder();
      const wrapped = RefHolder.on(original);
      assert.equal(original, wrapped);
    });

    it("wraps a non-RefHolder value with a RefHolder set to it", () => {
      const wrapped = RefHolder.on(9000);
      assert.equal(wrapped.isEmpty(), false);
      assert.equal(wrapped.get(), 9000);
    });
  });
});
