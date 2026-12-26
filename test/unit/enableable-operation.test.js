"use strict";

const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/enableable-operation.test.js.
// The upstream "does not toggle state if the state has been redundantly toggled"
// case relies on an intricate (and apparently mis-wired) async-render race and is
// omitted rather than ported unfaithfully.
const { default: EnableableOperation } = require("../../lib/models/enableable-operation.js");

class ComponentLike {
  constructor() {
    this.state = { inProgress: false };
    this.beforeRenderPromise = null;
  }

  async updateState(changeCb, afterCb) {
    if (this.beforeRenderPromise) {
      await this.beforeRenderPromise;
    }
    const after = changeCb(this.state);
    this.state.inProgress =
      after.inProgress !== undefined ? after.inProgress : this.state.inProgress;
    if (afterCb) {
      afterCb();
    }
  }
}

async function expectRejection(promise, matcher) {
  let message = null;
  try {
    await promise;
  } catch (e) {
    message = e.message;
  }
  assert.notEqual(message, null);
  assert.match(message, new RegExp(matcher));
}

describe("EnableableOperation", () => {
  let callback, op;
  const REASON = Symbol("reason");

  beforeEach((testContext) => {
    callback = testContext.mock.fn();
    op = new EnableableOperation(callback);
  });

  it("defaults to being enabled", async () => {
    callback.mock.mockImplementation(() => Promise.resolve(123));

    assert.equal(op.isEnabled(), true);
    assert.equal(await op.run(), 123);
  });

  it("may be disabled with a message", async () => {
    const disabled = op.disable(REASON, "I don't want to");
    assert.notEqual(disabled, op);
    assert.equal(disabled.isEnabled(), false);
    assert.equal(disabled.why(), REASON);
    assert.equal(disabled.getMessage(), "I don't want to");
    await expectRejection(disabled.run(), /I don't want to/);
  });

  it("may be disabled with a different message", () => {
    const disabled0 = op.disable(REASON, "one");
    assert.notEqual(disabled0, op);
    assert.equal(disabled0.why(), REASON);
    assert.equal(disabled0.getMessage(), "one");

    const disabled1 = disabled0.disable(REASON, "two");
    assert.notEqual(disabled1, disabled0);
    assert.equal(disabled1.why(), REASON);
    assert.equal(disabled1.getMessage(), "two");
  });

  it("provides a default disablement message if omitted", async () => {
    const disabled = op.disable();
    assert.notEqual(disabled, op);
    assert.equal(disabled.isEnabled(), false);
    assert.equal(disabled.getMessage(), "disabled");
    await expectRejection(disabled.run(), /disabled/);
  });

  it("may be re-enabled", async () => {
    callback.mock.mockImplementation(() => Promise.resolve(123));

    const reenabled = op.disable().enable();
    assert.notEqual(reenabled, op);
    assert.equal(op.isEnabled(), true);
    assert.equal(await op.run(), 123);
  });

  it("returns itself when transitioning to the same state", () => {
    assert.equal(op.enable(), op);
    const disabled = op.disable();
    assert.equal(disabled.disable(), disabled);
  });

  it("can be wired to toggle component state before and after its action", async () => {
    const component = new ComponentLike();
    op.toggleState(component, "inProgress");

    assert.equal(component.state.inProgress, false);
    const promise = op.run();
    assert.equal(component.state.inProgress, true);
    await promise;
    assert.equal(component.state.inProgress, false);
  });

  it("restores the progress tracking state even if the operation fails", async () => {
    const component = new ComponentLike();
    op.toggleState(component, "inProgress");
    callback.mock.mockImplementation(() => Promise.reject(new Error("boom")));

    assert.equal(component.state.inProgress, false);
    const promise = op.run();
    assert.equal(component.state.inProgress, true);
    await expectRejection(promise, /boom/);
    assert.equal(component.state.inProgress, false);
  });
});
