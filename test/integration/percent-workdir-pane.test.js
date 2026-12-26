/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const requireCurrent = require("node:module").createRequire(__filename);

describe("GitHub review pane URI working-directory spelling", () => {
  let scratch, scratchParent, coreRepository, pack;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    t.mock.method(lumine.secrets, "get", async () => null);
    t.mock.method(lumine.secrets, "set", () => {
      throw new Error("Unexpected credential write");
    });
    t.mock.method(lumine.secrets, "delete", () => {
      throw new Error("Unexpected credential removal");
    });
    t.mock.method(globalThis, "fetch", () =>
      Promise.reject(new Error("Unexpected network request")),
    );
    await lumine.packages.activatePackage("git-panel");
    await lumine.packages.activatePackage("github-panel");
    pack = lumine.packages.getActivePackage("github-panel");
    await pack.mainModule.ensureRootController();
    scratchParent = await fs.realpath(os.tmpdir());
    scratch = await fs.realpath(await fs.mkdtemp(path.join(scratchParent, "github-percent-pane-")));
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("github-panel");
    if (coreRepository) lumine.repositories.forget(coreRepository);
    if (scratch) {
      const resolved = await fs.realpath(scratch);
      const relative = path.relative(scratchParent, resolved);
      if (
        !relative ||
        relative === ".." ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
      )
        throw new Error("Fixture cleanup escaped its owned temporary root.");
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
    scratch = coreRepository = pack = null;
  });

  async function openReviews(directoryName) {
    const workdir = path.join(scratch, directoryName);
    await fs.mkdir(workdir);
    coreRepository = await lumine.repositories.initialize(workdir, { initialBranch: "main" });
    const loaded = requireCurrent(path.join(pack.path, "lib/items/reviews-item"));
    const ReviewsItem = loaded.default || loaded;
    const uri = ReviewsItem.buildURI({
      host: "github.com",
      owner: "owned",
      repo: "fixture",
      number: 1,
      workdir,
    });
    const item = await lumine.workspace.open(uri, { pending: false });
    assert.equal(typeof item?.getHydrationState, "function");
    if (typeof item?.getHydrationState !== "function") return;
    const view = await item.whenHydrated();
    assert.equal(view?.props.workdir, workdir);
    assert.equal(item.getURI(), uri);
    assert.notEqual(lumine.workspace.paneForItem(item), null);
    assert.equal(globalThis.fetch.mock.callCount(), 0);
  }

  it("reveals and reuses a Reviews tab in the same call without changing focus", async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    const editor = await lumine.workspace.open();
    lumine.views.getView(editor).focus();
    const focused = document.activeElement;
    const { default: ReviewsItem } = requireCurrent(path.join(pack.path, "lib/items/reviews-item"));
    const uri = ReviewsItem.buildURI({
      host: "github.com",
      owner: "owned",
      repo: "fixture",
      number: 1,
      workdir: scratch,
    });
    const open = t.mock.method(lumine.workspace, "open");
    const item = ReviewsItem.reveal(lumine.workspace, uri);
    const pane = lumine.workspace.paneForItem(item);
    const dock = lumine.workspace.paneContainerForItem(item);

    assert.equal(pane.getActiveItem(), item);
    assert.equal(dock.isVisible(), true);
    assert.equal(document.activeElement, focused);
    assert.equal(open.mock.callCount(), 0);
    dock.hide();
    assert.equal(ReviewsItem.reveal(lumine.workspace, uri), item);
    assert.equal(dock.isVisible(), true);
    assert.equal(document.activeElement, focused);
  });

  it("opens a repository whose name contains a literal percent character", async () => {
    await openReviews("percent%project");
  });

  it("keeps literal percent-encoded text in the directory name", async () => {
    await openReviews("literal%2Fproject");
  });

  it("keeps ordinary Unicode, spaces and plus signs in a repository path", async () => {
    await openReviews("zażółć + project");
  });
});
