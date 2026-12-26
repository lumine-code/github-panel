/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const requireCurrent = require("node:module").createRequire(__filename);

describe("accepted pull-request checkout repository ownership", () => {
  let scratch, scratchParent, coreRepositories, locals, view, Controller, release;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    t.mock.method(lumine.secrets, "get", async () => null);
    t.mock.method(globalThis, "fetch", () => Promise.reject(new Error("Unexpected HTTP request")));
    await lumine.packages.activatePackage("github-panel");
    const pack = lumine.packages.getActivePackage("github-panel");
    const controllerModule = requireCurrent(
      path.join(pack.path, "lib/controllers/pr-checkout-controller"),
    );
    Controller = controllerModule.BarePullRequestCheckoutController;
    const localModule = requireCurrent(path.join(pack.path, "lib/local-repository"));
    const LocalRepository = localModule.default || localModule;
    scratchParent = await fs.realpath(os.tmpdir());
    scratch = await fs.realpath(
      await fs.mkdtemp(path.join(scratchParent, "github-owned-checkout-")),
    );
    const hooksDirectory = path.join(scratch, "empty-hooks");
    await fs.mkdir(hooksDirectory);
    coreRepositories = [];
    locals = [];
    for (const name of ["source.git", "original", "replacement"]) {
      const directory = path.join(scratch, name);
      await fs.mkdir(directory);
      const core = await lumine.repositories.initialize(directory, { initialBranch: "main" });
      await core.getOperations().setConfig("core.autocrlf", "false");
      await core.getOperations().setConfig("core.hooksPath", hooksDirectory);
      await core.getOperations().setConfig("commit.gpgSign", "false");
      coreRepositories.push(core);
      locals.push(new LocalRepository(directory, core));
    }
    const source = coreRepositories[0];
    await source.getOperations().setConfig("user.name", "Owned Fixture");
    await source.getOperations().setConfig("user.email", "owned@example.invalid");
    await fs.writeFile(path.join(source.getWorkingDirectory(), "payload.txt"), "owned source\n");
    await source.getOperations().stageFiles(["payload.txt"]);
    await source.getOperations().commit("Create owned checkout source");
    const sourceURL = pathToFileURL(source.getWorkingDirectory()).href;
    await locals[2].addRemote("owned", sourceURL);
    view = new Controller(await propsFor(locals[1], sourceURL));
  });

  afterEach(async () => {
    release?.();
    await view?.destroy();
    for (const local of locals || []) local.destroy();
    for (const core of coreRepositories || []) lumine.repositories.forget(core);
    await lumine.packages.deactivatePackage("github-panel");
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
    scratch = view = release = null;
  });

  async function propsFor(localRepository, sourceURL) {
    return {
      repository: { id: "owned-repository", name: "fixture", owner: { login: "owned" } },
      pullRequest: {
        number: 1,
        headRefName: "main",
        headRepository: { name: "fixture", owner: { login: "owned" }, url: sourceURL.slice(0, -4) },
      },
      localRepository,
      branches: await localRepository.getBranches(),
      remotes: await localRepository.getRemotes(),
      isAbsent: false,
      isLoading: false,
      isPresent: true,
      isMerging: false,
      isRebasing: false,
      children: () => null,
    };
  }

  async function checkout(t, changeView) {
    let entered;
    const waiting = new Promise((resolve) => {
      entered = resolve;
    });
    const held = new Promise((resolve) => {
      release = resolve;
    });
    const original = locals[1].addRemote.bind(locals[1]);
    t.mock.method(locals[1], "addRemote", async (...args) => {
      const remote = await original(...args);
      entered();
      await held;
      return remote;
    });
    const operation = view.nextCheckoutOp().run();
    await waiting;
    if (changeView) await changeView();
    release();
    await operation;
    const originalStatus = await coreRepositories[1].refreshStatusSnapshot();
    const replacementStatus = await coreRepositories[2].refreshStatusSnapshot();
    assert.equal(originalStatus.head.name, "pr-1/owned/main");
    assert.equal(replacementStatus.head.name, "main");
    assert.equal(replacementStatus.head.unborn, true);
    assert.equal(
      await fs.readFile(path.join(scratch, "original/payload.txt"), "utf8"),
      "owned source\n",
    );
    assert.equal(globalThis.fetch.mock.callCount(), 0);
  }

  it("finishes in the original repository when the view selects another repository", async (t) => {
    const sourceURL = pathToFileURL(coreRepositories[0].getWorkingDirectory()).href;
    await checkout(t, async () => view.update(await propsFor(locals[2], sourceURL)));
  });

  it("finishes accepted checkout after its frontend is destroyed", async (t) => {
    await checkout(t, () => view.destroy());
  });

  it("keeps ordinary accepted checkout behavior", async (t) => {
    await checkout(t);
  });
});
