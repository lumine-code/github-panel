const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { Disposable } = require("lumine");
const requireCurrent = require("node:module").createRequire(__filename);

const PACKAGE_NAME = "github-panel";
const PACKAGE_PATH = path.join(__dirname, "../..");
const GITHUB_URI = "lumine-github://dock-item/github";

describe("GitHub pane item restoration", () => {
  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    if (lumine.packages.isPackageLoaded(PACKAGE_NAME))
      await lumine.packages.unloadPackage(PACKAGE_NAME);
    lumine.config.set("github-panel.openGitHubTabOnStart", false);
    t.mock.method(lumine.secrets, "get", async () => null);
    t.mock.method(lumine.secrets, "onDidChange", () => new Disposable());
    t.mock.method(lumine.window, "whenLoaded", globalThis.mockResult.value(new Promise(() => {})));
  });

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded(PACKAGE_NAME))
      await lumine.packages.unloadPackage(PACKAGE_NAME);
  });

  it("shows a lightweight GitHub tab before the deferred package and renderer run", async (t) => {
    let paint;
    t.mock.method(lumine.views, "afterNextPaint", (callback) => {
      paint = callback;
      return new Disposable(() => {
        if (paint === callback) paint = null;
      });
    });
    await lumine.packages.startPackage(PACKAGE_PATH);
    const editor = await lumine.workspace.open();
    lumine.views.getView(editor).focus();
    const focused = document.activeElement;
    const target = lumine.workspace.getElement();
    const dispatch = lumine.commands.dispatch(target, "github-panel:toggle");

    const pane = lumine.workspace.paneForURI(GITHUB_URI);
    const item = pane.itemForURI(GITHUB_URI);
    assert.equal(pane.getActiveItem(), item);
    assert.equal(lumine.workspace.paneContainerForItem(item).isVisible(), true);
    assert.equal(item.getElement().querySelector(".dock-loading")?.textContent, "Loading GitHub…");
    assert.equal(item.isHydrated(), false);
    assert.equal(document.activeElement, focused);
    assert.equal(lumine.views.afterNextPaint.mock.callCount(), 1);

    paint();
    await item.whenHydrated();
    await dispatch;
    assert.equal(item.isHydrated(), true);
    assert.equal(lumine.workspace.paneForURI(GITHUB_URI).itemForURI(GITHUB_URI), item);
    assert.equal(document.activeElement, focused);

    await lumine.commands.dispatch(target, "github-panel:toggle-focus");
    assert.equal(item.getElement().contains(document.activeElement), true);
    await lumine.commands.dispatch(target, "github-panel:toggle-focus");
    assert.equal(document.activeElement, focused);
  });

  it("retires a pending GitHub tab between loads and hydrates a new request", async (t) => {
    let paint;
    t.mock.method(lumine.views, "afterNextPaint", (callback) => {
      paint = callback;
      return new Disposable();
    });
    await lumine.packages.startPackage(PACKAGE_PATH);
    const { default: GitHubPackage } = requireCurrent("../../lib/github-package");
    const activate = t.mock.method(GitHubPackage.prototype, "activate");
    const target = lumine.workspace.getElement();
    await lumine.commands.dispatch(target, "github-panel:toggle-focus");
    const pane = lumine.workspace.paneForURI(GITHUB_URI);
    const first = pane.itemForURI(GITHUB_URI);
    const start = paint();
    assert.equal(activate.mock.callCount(), 0);
    await pane.destroyItem(first, true);
    await start;
    assert.ok((await first.whenHydrated()) === null, "never mounts the closed tab");
    assert.equal(activate.mock.callCount(), 0);

    await lumine.commands.dispatch(target, "github-panel:toggle-focus");
    const second = lumine.workspace.getPaneItemForURI(GITHUB_URI);
    assert.ok(second && second !== first, "opens a new GitHub tab");
    await paint();
    assert.ok(await second.whenHydrated());
    assert.equal(activate.mock.callCount(), 1);
  });

  for (const runtimeLoaded of [false, true]) {
    it(`replaces a deferred GitHub renderer failure with an error (runtime loaded: ${runtimeLoaded})`, async (t) => {
      let paint;
      const schedule = t.mock.method(lumine.views, "afterNextPaint", (callback) => {
        paint = callback;
        return new Disposable();
      });
      const pack = await lumine.packages.startPackage(PACKAGE_PATH);
      if (runtimeLoaded) assert.equal(pack.mainModule.controller, undefined);
      const { default: GitHubPackage } = requireCurrent("../../lib/github-package");
      t.mock.method(GitHubPackage.prototype, "rerender", () => {
        throw new Error("GitHub renderer failed");
      });
      const notify = t.mock.method(lumine.notifications, "addError", () => {});
      const target = lumine.workspace.getElement();
      await lumine.commands.dispatch(target, "github-panel:toggle");
      const pane = lumine.workspace.paneForURI(GITHUB_URI);
      const item = pane.itemForURI(GITHUB_URI);

      paint();
      assert.equal(await item.whenHydrated(), null);
      assert.equal(pane.getActiveItem(), item);
      assert.equal(item.getElement().querySelector(".dock-loading"), null);
      assert.equal(
        item.getElement().querySelector("[role=status]").textContent,
        "Unable to load GitHub.",
      );
      assert.deepEqual(globalThis.callArgs(notify), [
        [
          "Unable to load GitHub.",
          {
            detail: "GitHub renderer failed",
          },
        ],
      ]);

      await pane.destroyItem(item, true);
      await lumine.commands.dispatch(target, "github-panel:toggle");
      const reopened = pane.itemForURI(GITHUB_URI);
      assert.equal(await reopened.whenHydrated(), null);
      assert.equal(
        reopened.getElement().querySelector("[role=status]").textContent,
        "Unable to load GitHub.",
      );
      assert.equal(schedule.mock.callCount(), 1);
    });
  }

  it("cancels the deferred runtime and removes the lightweight tab on deactivation", async (t) => {
    const lease = new Disposable();
    const cancel = t.mock.method(lease, "dispose");
    t.mock.method(lumine.views, "afterNextPaint", () => lease);
    await lumine.packages.startPackage(PACKAGE_PATH);
    const dispatch = lumine.commands.dispatch(lumine.workspace.getElement(), "github-panel:toggle");
    const item = lumine.workspace.paneForURI(GITHUB_URI).itemForURI(GITHUB_URI);
    assert.equal(item.isHydrated(), false);

    await lumine.packages.deactivatePackage(PACKAGE_NAME);
    await dispatch;
    assert.equal(cancel.mock.callCount(), 1);
    assert.equal(item.isDestroyed(), true);
    assert.equal(lumine.workspace.paneForURI(GITHUB_URI), undefined);
  });

  it("uses the remembered left dock for a cold focus command without a restored tab", async () => {
    const workspace = lumine.workspace;
    workspace.beginInitialDockRestore({ dockItemLocations: [[GITHUB_URI, "left"]] });
    workspace.endInitialDockRestore();
    await lumine.packages.startPackage(PACKAGE_PATH);
    assert.equal(workspace.getPaneItemForURI(GITHUB_URI), undefined);
    await lumine.commands.dispatch(workspace.getElement(), "github-panel:toggle-focus");
    const item = workspace.getPaneItemForURI(GITHUB_URI);
    assert.equal(item.getDefaultLocation(), "right");
    assert.equal(workspace.paneContainerForItem(item), workspace.getLeftDock());
  });

  it("restores the GitHub panel before initial activation and hydrates the same item", async (t) => {
    t.mock.method(lumine.packages, "hasActivatedInitialPackages", () => false);
    lumine.packages.loadPackage(PACKAGE_PATH);
    const initial = lumine.deserializers.deserialize({
      deserializer: "GithubDockItem",
      uri: GITHUB_URI,
    });
    const state = JSON.parse(JSON.stringify(initial.serialize()));
    initial.destroy();
    const item = lumine.deserializers.deserialize(state);
    assert.deepEqual(item.serialize(), state);
    assert.equal(item.getHydrationState(), "pending");
    await lumine.workspace.open(item, { location: "left", activatePane: false });

    await lumine.packages.startPackage(PACKAGE_NAME);
    await globalThis.conditionPromise(() => item.isHydrated());

    assert.equal(lumine.workspace.paneForURI(GITHUB_URI).itemForURI(GITHUB_URI), item);
    assert.equal(lumine.workspace.paneForItem(item).getContainer().getLocation(), "left");
    assert.deepEqual(item.serialize(), state);
    const controller = lumine.packages.getLoadedPackage(PACKAGE_NAME).mainModule.controller;
    assert.notEqual(controller, undefined);
    assert.notEqual(item.getHydratedView(), null);
  });

  for (const state of [
    { deserializer: "GithubDockItem", uri: GITHUB_URI },
    {
      deserializer: "IssueishDetailItem",
      uri: "lumine-github://issueish/github.com/owner/repo/1?workdir=",
      selectedTab: 3,
    },
    {
      deserializer: "ReviewsStub",
      uri: "lumine-github://reviews/github.com/owner/repo/1?workdir=",
    },
  ]) {
    it(`restores ${state.deserializer} after bootstrap and survives another workspace round trip`, async () => {
      await lumine.packages.startPackage(PACKAGE_PATH);
      const serialized = JSON.parse(JSON.stringify(lumine.workspace.serialize()));
      const location = state.deserializer === "IssueishDetailItem" ? "center" : "left";
      const dock = serialized.paneContainers[location];
      const container = location === "center" ? (dock.main ?? dock) : dock.paneContainer;
      container.root = { deserializer: "Pane", items: [state], activeItemIndex: 0 };
      if (location !== "center") Object.assign(dock, { visible: true, size: 387 });
      lumine.workspace.deserialize(serialized, lumine.deserializers);
      const item = lumine.workspace.paneForURI(state.uri).itemForURI(state.uri);
      await globalThis.conditionPromise(() => item.isHydrated());
      assert.deepEqual(item.serialize(), state);
      assert.equal(lumine.workspace.paneForItem(item).getContainer().getLocation(), location);

      const hydratedState = JSON.parse(JSON.stringify(lumine.workspace.serialize()));
      await lumine.packages.unloadPackage(PACKAGE_NAME);
      if (state.deserializer === "GithubDockItem")
        lumine.config.set("github-panel.openGitHubTabOnStart", true);
      await lumine.packages.startPackage(PACKAGE_PATH);
      lumine.workspace.deserialize(hydratedState, lumine.deserializers);
      const restored = lumine.workspace.paneForURI(state.uri).itemForURI(state.uri);
      await globalThis.conditionPromise(() => restored.isHydrated());

      assert.notEqual(restored, item);
      assert.deepEqual(restored.serialize(), state);
      assert.equal(lumine.workspace.paneForItem(restored).getContainer().getLocation(), location);
      assert.deepEqual(
        lumine.workspace.getPaneItems().filter((item) => item.getURI?.() === state.uri),
        [restored],
      );
      if (state.selectedTab != null)
        assert.equal(restored.getHydratedView().state.selectedTab, state.selectedTab);
    });
  }

  it("restores the selected pull request tab through its registered deserializer", (t) => {
    t.mock.method(lumine.packages, "hasActivatedInitialPackages", () => false);
    lumine.packages.loadPackage(PACKAGE_PATH);
    const state = {
      deserializer: "IssueishDetailItem",
      uri: "lumine-github://issueish/github.com/owner/repo/1?workdir=",
      selectedTab: 3,
    };
    const item = lumine.deserializers.deserialize(state);
    assert.equal(item.getHydrationProps().initSelectedTab, 3);
    assert.deepEqual(item.serialize(), state);
    item.destroy();
  });

  it("opens its startup panel after restoring a layout without one", async (t) => {
    let loaded;
    lumine.window.whenLoaded.mock.mockImplementation(
      globalThis.mockResult.value(new Promise((resolve) => (loaded = resolve))),
    );
    lumine.config.set("github-panel.openGitHubTabOnStart", true);
    const open = t.mock.method(lumine.workspace, "open");
    const saved = JSON.parse(JSON.stringify(lumine.workspace.serialize()));
    lumine.workspace.beginInitialDockRestore(saved);

    await lumine.packages.startPackage(PACKAGE_PATH);
    assert.equal(open.mock.callCount(), 0);
    assert.equal(lumine.workspace.paneForURI(GITHUB_URI), undefined);
    lumine.workspace.deserialize(saved, lumine.deserializers);
    lumine.workspace.endInitialDockRestore();
    loaded();
    await globalThis.conditionPromise(() => lumine.workspace.paneForURI(GITHUB_URI));

    const item = lumine.workspace.paneForURI(GITHUB_URI).itemForURI(GITHUB_URI);
    await item.whenHydrated();
    assert.equal(item.isHydrated(), true);
    assert.equal(item.isDestroyed(), false);
    assert.equal(open.mock.callCount(), 1);
    assert.deepEqual(item.serialize(), { deserializer: "GithubDockItem", uri: GITHUB_URI });
  });

  it("leaves a restored hidden startup panel and its selected sibling unchanged", async (t) => {
    let loaded;
    lumine.window.whenLoaded.mock.mockImplementation(
      globalThis.mockResult.value(new Promise((resolve) => (loaded = resolve))),
    );
    lumine.config.set("github-panel.openGitHubTabOnStart", true);
    const open = t.mock.method(lumine.workspace, "open");
    const saved = JSON.parse(JSON.stringify(lumine.workspace.serialize()));
    const reviewURI = "lumine-github://reviews/github.com/owner/repo/1?workdir=";
    const left = saved.paneContainers.left;
    left.visible = false;
    left.size = 387;
    left.paneContainer.root = {
      deserializer: "Pane",
      items: [
        { deserializer: "GithubDockItem", uri: GITHUB_URI },
        { deserializer: "ReviewsStub", uri: reviewURI },
      ],
      activeItemIndex: 1,
    };
    lumine.workspace.beginInitialDockRestore(saved);

    await lumine.packages.startPackage(PACKAGE_PATH);
    lumine.workspace.deserialize(saved, lumine.deserializers);
    lumine.workspace.endInitialDockRestore();
    const pane = lumine.workspace.paneForURI(GITHUB_URI);
    const item = pane.itemForURI(GITHUB_URI);
    loaded();
    await globalThis.flushMicrotasks();

    assert.equal(open.mock.callCount(), 0);
    assert.equal(pane.itemForURI(GITHUB_URI), item);
    assert.equal(item.isDestroyed(), false);
    assert.equal(pane.getActiveItem().getURI(), reviewURI);
    assert.equal(pane.getContainer().getLocation(), "left");
    assert.equal(lumine.workspace.getLeftDock().isVisible(), false);
    assert.equal(lumine.workspace.getLeftDock().serialize().size, 387);
  });

  it("cancels automatic opening when its activation ends before the window loads", async (t) => {
    let loaded;
    lumine.window.whenLoaded.mock.mockImplementation(
      globalThis.mockResult.value(new Promise((resolve) => (loaded = resolve))),
    );
    lumine.config.set("github-panel.openGitHubTabOnStart", true);
    const open = t.mock.method(lumine.workspace, "open");
    await lumine.packages.startPackage(PACKAGE_PATH);
    await lumine.packages.deactivatePackage(PACKAGE_NAME);
    loaded();
    await globalThis.flushMicrotasks();

    assert.equal(open.mock.callCount(), 0);
    assert.equal(lumine.workspace.paneForURI(GITHUB_URI), undefined);
  });

  it("keeps restored panels alive while the initial repository becomes available", async (t) => {
    const context = { workingDirectory: null };
    t.mock.method(lumine.repositories, "getActiveRepositoryContext", () => context);
    let repositoryReady;
    t.mock.method(
      lumine.repositories,
      "add",
      globalThis.mockResult.value(new Promise((resolve) => (repositoryReady = resolve))),
    );
    const pack = await lumine.packages.startPackage(PACKAGE_PATH);
    const { flushViews } = requireCurrent("../../spec/helpers/etch");
    const states = [
      { deserializer: "GithubDockItem", uri: GITHUB_URI },
      {
        deserializer: "IssueishDetailItem",
        uri: "lumine-github://issueish/github.com/owner/repo/1?workdir=",
        selectedTab: 3,
      },
      {
        deserializer: "ReviewsStub",
        uri: "lumine-github://reviews/github.com/owner/repo/1?workdir=",
      },
    ];
    const restored = [];
    for (const state of states) {
      const item = lumine.deserializers.deserialize(state);
      const location = state.deserializer === "IssueishDetailItem" ? "center" : "left";
      await lumine.workspace.open(item, { location, activatePane: false, activateItem: false });
      restored.push({ item, location, state });
    }
    await flushViews(() => {});
    const main = pack.mainModule;
    for (const entry of restored) entry.view = await entry.item.whenHydrated();
    assert.equal(main.controller.repositoryObservation.isReady, true);

    context.workingDirectory = PACKAGE_PATH;
    await flushViews(() => main.rerender());

    assert.equal(main.controller.repositoryObservation.isReady, false);
    for (const { item, location, view } of restored) {
      assert.equal(item.isDestroyed(), false);
      assert.equal(lumine.workspace.paneForItem(item)?.getContainer().getLocation(), location);
      assert.equal(item.getHydratedView(), view);
    }
    assert.notEqual(restored[0].item.getElement().querySelector(".dock-loading"), null);

    await flushViews(() => repositoryReady(null));

    assert.equal(main.controller.repositoryObservation.isReady, true);
    for (const { item, state, view } of restored) {
      assert.equal(item.isDestroyed(), false);
      assert.equal(lumine.workspace.paneForURI(state.uri).itemForURI(state.uri), item);
      assert.equal(item.getHydratedView(), view);
      assert.deepEqual(item.serialize(), state);
    }
  });

  it("keeps a closed panel lazy and ignores the previous activation's window load", async (t) => {
    let loaded;
    lumine.window.whenLoaded.mock.mockImplementation(
      globalThis.mockResult.sequence([
        new Promise((resolve) => (loaded = resolve)),
        new Promise(() => {}),
      ]),
    );
    const schedule = t.mock.method(globalThis, "requestIdleCallback", () => 1);
    const pack = await lumine.packages.startPackage(PACKAGE_PATH);
    const main = pack.mainModule;
    assert.equal(main.startupComplete, false);
    assert.equal(main.controller, undefined);

    await lumine.packages.deactivatePackage(PACKAGE_NAME);
    await lumine.packages.startPackage(PACKAGE_NAME);
    const reactivated = lumine.packages.getLoadedPackage(PACKAGE_NAME).mainModule;
    loaded();
    await Promise.resolve();

    assert.equal(schedule.mock.callCount(), 0);
    assert.equal(reactivated.startupComplete, false);
    assert.equal(reactivated.controller, null);
  });
});
