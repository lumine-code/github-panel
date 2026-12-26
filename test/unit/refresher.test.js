"use strict";

const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/refresher.test.js.
const { default: Refresher } = require("../../lib/models/refresher.js");

describe("Refresher", () => {
  let refresher;

  beforeEach(() => {
    refresher = new Refresher();
  });

  afterEach(() => {
    refresher.dispose();
  });

  it("calls the latest retry method registered per key instance when triggered", (t) => {
    const keyOne = Symbol("one");
    const keyTwo = Symbol("two");

    const one0 = t.mock.fn();
    const one1 = t.mock.fn();
    const two0 = t.mock.fn();

    refresher.setRetryCallback(keyOne, one0);
    refresher.setRetryCallback(keyOne, one1);
    refresher.setRetryCallback(keyTwo, two0);

    refresher.trigger();

    assert.equal(one0.mock.callCount(), 0);
    assert.ok(one1.mock.callCount() > 0);
    assert.ok(two0.mock.callCount() > 0);
  });

  it("deregisters a retry callback for a key", (t) => {
    const keyOne = Symbol("one");
    const keyTwo = Symbol("two");

    const one = t.mock.fn();
    const two = t.mock.fn();

    refresher.setRetryCallback(keyOne, one);
    refresher.setRetryCallback(keyTwo, two);

    refresher.deregister(keyOne);

    refresher.trigger();

    assert.equal(one.mock.callCount(), 0);
    assert.ok(two.mock.callCount() > 0);
  });

  it("deregisters all retry callbacks on dispose", (t) => {
    const keyOne = Symbol("one");
    const keyTwo = Symbol("two");

    const one = t.mock.fn();
    const two = t.mock.fn();

    refresher.setRetryCallback(keyOne, one);
    refresher.setRetryCallback(keyTwo, two);

    refresher.dispose();
    refresher.trigger();

    assert.equal(one.mock.callCount(), 0);
    assert.equal(two.mock.callCount(), 0);
  });
});
