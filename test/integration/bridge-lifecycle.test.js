/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CompositeDisposable } from "lumine";
import GithubPackage from "../../lib/github-package.js";
import { getDiffService, setDiffService } from "../../lib/diff-service.js";

describe("native GitHub git-panel.diff edge ownership", () => {
  it("keeps a newer edge when the provider reuses its service object", (t) => {
    const previous = getDiffService();
    const owner = { rerender: t.mock.fn() };
    const service = {};
    const oldEdge = GithubPackage.prototype.consumeDiff.call(owner, service);
    const newEdge = GithubPackage.prototype.consumeDiff.call(owner, service);
    try {
      oldEdge.dispose();
      assert.equal(getDiffService(), service);
      newEdge.dispose();
      assert.equal(getDiffService(), null);
    } finally {
      oldEdge.dispose();
      newEdge.dispose();
      setDiffService(previous);
    }
  });

  it("disposes a disconnected provider without removing a replacement bridge", (t) => {
    const previous = getDiffService();
    const subscriptions = new CompositeDisposable();
    const owner = { subscriptions, rerender: t.mock.fn() };
    const provider = () => ({});
    try {
      const first = provider(),
        next = provider();
      const oldEdge = GithubPackage.prototype.consumeDiff.call(owner, first);
      const newEdge = GithubPackage.prototype.consumeDiff.call(owner, next);
      oldEdge.dispose();
      assert.equal(getDiffService(), next);
      newEdge.dispose();
      assert.equal(getDiffService(), null);
    } finally {
      subscriptions.dispose();
      setDiffService(previous);
    }
  });

  it("keeps the forge root and observations mounted while the renderer disappears and returns", (t) => {
    const previous = getDiffService();
    const subscriptions = new CompositeDisposable();
    const element = document.createElement("div");
    const roots = new WeakMap();
    let active = 0;
    const created = [];
    const owner = {
      subscriptions,
      element,
      _roots: roots,
      controller: {},
      rerender() {
        if (!roots.has(element)) {
          active++;
          const root = {
            destroy: t.mock.fn(() => active--),
          };
          created.push(root);
          roots.set(element, root);
        }
      },
    };
    const provider = () => ({});
    try {
      const first = GithubPackage.prototype.consumeDiff.call(owner, provider());
      assert.equal(active, 1);
      const root = roots.get(element);
      const controller = owner.controller;
      first.dispose();
      assert.equal(active, 1);
      assert.equal(root.destroy.mock.callCount(), 0);
      assert.equal(owner.controller, controller);
      assert.equal(getDiffService(), null);

      const returned = GithubPackage.prototype.consumeDiff.call(owner, provider());
      assert.equal(active, 1);
      returned.dispose();
      assert.equal(active, 1);
      assert.equal(created.length, 1);
      assert.equal(roots.get(element), root);
      assert.equal(root.destroy.mock.callCount(), 0);
    } finally {
      roots.get(element)?.destroy();
      subscriptions.dispose();
      setDiffService(previous);
    }
  });

  it("finishes a pending forge mount even when its renderer disappears before the callback", async (t) => {
    const previous = getDiffService();
    const subscriptions = new CompositeDisposable();
    let mountReady;
    const owner = {
      activated: true,
      activationGeneration: 0,
      subscriptions,
      rerender: t.mock.fn((callback) => {
        if (callback) mountReady = callback;
      }),
    };
    const bridge = {};
    const edge = GithubPackage.prototype.consumeDiff.call(owner, bridge);
    try {
      const pending = GithubPackage.prototype.ensureRootController.call(owner);
      await globalThis.conditionPromise(() => typeof mountReady === "function");
      edge.dispose();
      const controller = {};
      owner.controller = controller;
      mountReady();
      assert.equal(await pending, controller);
    } finally {
      edge.dispose();
      subscriptions.dispose();
      setDiffService(previous);
    }
  });
});
