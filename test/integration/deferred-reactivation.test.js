/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const requireCurrent = require("node:module").createRequire(__filename);

const PACKAGE_NAME = "github-panel";
const PACKAGE_PATH = path.join(__dirname, "../..");
const COMMAND_NAME = "github-panel:toggle";

describe("github-panel reactivation", () => {
  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    if (lumine.packages.isPackageLoaded(PACKAGE_NAME)) {
      await lumine.packages.unloadPackage(PACKAGE_NAME);
    }
    await lumine.packages.startPackage(PACKAGE_PATH);
    const tabTrackerModule = requireCurrent("../../lib/controllers/tab-tracker");
    const TabTracker = tabTrackerModule.default || tabTrackerModule;
    t.mock.method(TabTracker.prototype, "toggle", async () => {});
  });

  const hasWorkspaceCommand = () =>
    lumine.commands
      .findCommands({ target: lumine.views.getView(lumine.workspace) })
      .some(({ name }) => name === COMMAND_NAME);

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded(PACKAGE_NAME)) {
      await lumine.packages.unloadPackage(PACKAGE_NAME);
    }
  });

  it("re-registers the exact cold-command handler after deactivate and start", async () => {
    const workspaceElement = lumine.views.getView(lumine.workspace);

    await lumine.commands.dispatch(workspaceElement, COMMAND_NAME);
    assert.equal(lumine.packages.getPackageLifecycleState(PACKAGE_NAME), "active");
    assert.equal(hasWorkspaceCommand(), true);

    await lumine.packages.deactivatePackage(PACKAGE_NAME);
    assert.equal(lumine.packages.getPackageLifecycleState(PACKAGE_NAME), "loaded");
    assert.equal(hasWorkspaceCommand(), false);

    await lumine.packages.startPackage(PACKAGE_NAME);
    assert.equal(lumine.packages.getPackageLifecycleState(PACKAGE_NAME), "active");

    await lumine.commands.dispatch(workspaceElement, COMMAND_NAME);
    assert.equal(lumine.packages.getPackageLifecycleState(PACKAGE_NAME), "active");
    assert.equal(hasWorkspaceCommand(), true);
  });

  it("opens the GitHub dock item on the first cold focus command", async () => {
    const workspaceElement = lumine.views.getView(lumine.workspace);
    const uri = "lumine-github://dock-item/github";

    await lumine.commands.dispatch(workspaceElement, "github-panel:toggle-focus");

    const pane = lumine.workspace.paneForURI(uri);
    assert.notEqual(pane, null);
    assert.equal(pane.getContainer().getLocation(), "right");

    const item = pane.itemForURI(uri);
    assert.equal(typeof item.getHydrationState, "function");
    assert.equal(item.getURI(), uri);
    assert.partialDeepStrictEqual(item.serialize(), { deserializer: "GithubDockItem" });

    await assert.rejects(
      lumine.workspace.movePaneItem(item, {
        targetPane: lumine.workspace.getCenter().getActivePane(),
      }),
      { code: "ITEM_LOCATION" },
    );

    await lumine.commands.dispatch(workspaceElement, "github-panel:toggle-focus");
    assert.equal(lumine.workspace.paneForURI(uri).getContainer().getLocation(), "right");
    assert.equal(lumine.workspace.paneForURI(uri).itemForURI(uri), item);
  });
});
