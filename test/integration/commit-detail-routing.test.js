/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const requireCurrent = require("node:module").createRequire(__filename);

describe("GitHub commit navigation into the Git panel", () => {
  let scratch, scratchParent, coreRepository, view;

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
    t.mock.method(globalThis, "fetch", () => Promise.reject(new Error("Unexpected HTTP request")));
    await lumine.packages.activatePackage("git-panel");
    const gitPack = lumine.packages.getActivePackage("git-panel");
    const authorModule = requireCurrent(path.join(gitPack.path, "lib/models/author"));
    const Author = authorModule.default || authorModule;
    t.mock.method(Author.prototype, "getAvatarUrl", () => "");
    await gitPack.mainModule.ensureRootController();
    await lumine.packages.activatePackage("github-panel");
    scratchParent = await fs.realpath(os.tmpdir());
    scratch = await fs.realpath(await fs.mkdtemp(path.join(scratchParent, "github-commit-route-")));
    const hooksDirectory = path.join(scratch, "empty-hooks");
    await fs.mkdir(hooksDirectory);
    coreRepository = await lumine.repositories.initialize(scratch, { initialBranch: "main" });
    const operations = coreRepository.getOperations();
    await operations.setConfig("core.hooksPath", hooksDirectory);
    await operations.setConfig("commit.gpgSign", "false");
    await operations.setConfig("core.autocrlf", "false");
    await operations.setConfig("user.name", "Owned Fixture");
    await operations.setConfig("user.email", "owned@example.invalid");
    await fs.writeFile(path.join(scratch, "payload.txt"), "owned commit\n");
    await operations.stageFiles(["payload.txt"]);
    await operations.commit("Create owned commit navigation source");
    const githubPack = lumine.packages.getActivePackage("github-panel");
    const module = requireCurrent(
      path.join(githubPack.path, "lib/controllers/issueish-detail-controller"),
    );
    view = new module.BareIssueishDetailController({
      repository: null,
      workdirPath: scratch,
      workspace: lumine.workspace,
    });
  });

  afterEach(async () => {
    await view?.destroy();
    await lumine.packages.deactivatePackage("github-panel");
    await lumine.packages.deactivatePackage("git-panel");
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
    scratch = coreRepository = view = null;
  });

  it("opens the selected local commit through the Git panel's public patch URI service", async () => {
    const status = await coreRepository.refreshStatusSnapshot();
    const sha = status.head.oid;
    const gitPack = lumine.packages.getActivePackage("git-panel");
    const expectedURI = gitPack.mainModule.provideDiff().buildPatchURI({
      kind: "commit",
      workingDirectory: scratch,
      sha,
    });
    await view.openCommit({ sha });
    const item = lumine.workspace
      .getPaneItems()
      .find((candidate) => candidate.getURI?.() === expectedURI);
    assert.equal(typeof item?.whenHydrated, "function");
    if (typeof item?.whenHydrated !== "function") return;
    const detail = await item.whenHydrated();
    assert.equal(detail.getWorkingDirectory(), scratch);
    assert.equal(detail.getSha(), sha);
    assert.notEqual(lumine.workspace.paneForItem(item), null);
  });

  it("explains the missing renderer when the Git panel provider is inactive", async (t) => {
    await lumine.packages.deactivatePackage("git-panel");
    const warning = t.mock.method(lumine.notifications, "addWarning", () => {});
    const open = t.mock.method(lumine.workspace, "open", () => {});
    await view.openCommit({ sha: "inactive-provider-commit" });
    assert.equal(open.mock.callCount(), 0);
    assert.deepEqual(
      warning.mock.calls.map((call) => call.arguments),
      [["Enable Git Panel to view this local commit."]],
    );
  });
});
