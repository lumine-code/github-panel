/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { Disposable } = require("lumine");
const exec = promisify(execFile);
const PACKAGE_PATH = path.join(__dirname, "../..");

function deferred() {
  let resolve;
  const promise = new Promise((finish) => (resolve = finish));
  return { promise, resolve };
}

describe("GitHub initial repository context", () => {
  let loaded, scratch, editor;

  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    if (lumine.packages.isPackageLoaded("github-panel"))
      await lumine.packages.unloadPackage("github-panel");
    lumine.config.set("github-panel.openGitHubTabOnStart", false);
    t.mock.method(lumine.secrets, "get", async () => null);
    t.mock.method(lumine.secrets, "onDidChange", () => new Disposable());
    loaded = deferred();
    t.mock.method(lumine.window, "whenLoaded", () => loaded.promise);
  });

  afterEach(async () => {
    if (lumine.packages.isPackageLoaded("github-panel"))
      await lumine.packages.unloadPackage("github-panel");
    editor?.destroy();
    editor = null;
    if (scratch) {
      lumine.project.setPaths([]);
      const relative = path.relative(await fs.realpath(os.tmpdir()), scratch);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
        throw new Error("Unsafe startup-context fixture cleanup");
      await fs.rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
      scratch = null;
    }
  });

  async function runtime() {
    const pack = await lumine.packages.startPackage(PACKAGE_PATH);
    const main = pack.mainModule;
    assert.equal(main.startupContextPending, true);
    return main;
  }

  it("settles an empty window after restoration without starting discovery", async (t) => {
    t.mock.method(lumine.project, "getPaths", globalThis.mockResult.value([]));
    t.mock.method(
      lumine.repositories,
      "getActiveRepositoryContext",
      globalThis.mockResult.value({
        workingDirectory: null,
      }),
    );
    t.mock.method(lumine.workspace.getCenter(), "getActivePaneItem", () => null);
    const discover = t.mock.method(lumine.repositories, "resolveForPath", async () => null);
    const main = await runtime();
    assert.equal(discover.mock.callCount(), 0);

    loaded.resolve();
    await main.startupContextReadyPromise;

    assert.equal(main.startupContextPending, false);
    assert.equal(discover.mock.callCount(), 0);
  });

  it("waits for project roots and the restored active file before automatically opening", async (t) => {
    const roots = [path.join(PACKAGE_PATH, "first"), path.join(PACKAGE_PATH, "second")];
    const activeFile = path.join(PACKAGE_PATH, "outside", "example.js");
    t.mock.method(lumine.project, "getPaths", () => roots);
    t.mock.method(
      lumine.repositories,
      "getActiveRepositoryContext",
      globalThis.mockResult.value({
        workingDirectory: roots[0],
      }),
    );
    t.mock.method(
      lumine.workspace.getCenter(),
      "getActivePaneItem",
      globalThis.mockResult.value({
        getPath: () => activeFile,
      }),
    );
    t.mock.method(lumine.repositories, "add", async () => null);
    const gates = new Map([...roots, activeFile].map((p) => [p, deferred()]));
    const discover = t.mock.method(
      lumine.repositories,
      "resolveForPath",
      (p) => gates.get(p).promise,
    );
    const open = t.mock.method(lumine.workspace, "open");
    lumine.config.set("github-panel.openGitHubTabOnStart", true);
    const main = await runtime();
    loaded.resolve();
    await globalThis.flushMicrotasks();

    assert.deepEqual(
      globalThis.callArgs(discover),
      [roots[0], activeFile, roots[1]].map((p) => [p, { refresh: false }]),
    );
    for (const root of roots) gates.get(root).resolve(null);
    await globalThis.flushMicrotasks();
    assert.equal(main.startupContextPending, true);
    assert.equal(open.mock.callCount(), 0);

    gates.get(activeFile).resolve(null);
    await main.startupContextReadyPromise;
    await globalThis.conditionPromise(() => open.mock.callCount() === 1);

    assert.equal(main.startupContextPending, false);
    await globalThis.conditionPromise(() => main.controller?.props.startupContextPending === false);
  });

  it("includes a newer active directory selected while discovery is pending", async (t) => {
    const first = path.join(PACKAGE_PATH, "first");
    const next = path.join(PACKAGE_PATH, "next");
    const context = { workingDirectory: first };
    t.mock.method(lumine.project, "getPaths", globalThis.mockResult.value([]));
    t.mock.method(lumine.repositories, "getActiveRepositoryContext", () => context);
    t.mock.method(lumine.workspace.getCenter(), "getActivePaneItem", () => null);
    const gates = new Map([first, next].map((p) => [p, deferred()]));
    const discover = t.mock.method(
      lumine.repositories,
      "resolveForPath",
      (p) => gates.get(p).promise,
    );
    const main = await runtime();
    loaded.resolve();
    await globalThis.flushMicrotasks();
    context.workingDirectory = next;
    gates.get(first).resolve(null);
    await globalThis.flushMicrotasks();

    globalThis.assertCalledWith(discover, next, { refresh: false });
    assert.equal(main.startupContextPending, true);
    gates.get(next).resolve(null);
    await main.startupContextReadyPromise;
    assert.equal(main.startupContextPending, false);
  });

  it("retires queued roots when the project and active document change mid-discovery", async (t) => {
    const { default: GithubPackage } = require("../../lib/github-package");
    let roots = Array.from({ length: 100 }, (_, i) => path.join(os.tmpdir(), "root-" + i));
    let active = roots.at(-1);
    let invalidate;
    const owner = {
      activated: true,
      activationGeneration: 1,
      project: {
        getPaths: () => roots,
        onDidChangePaths(callback) {
          invalidate = callback;
          return new Disposable(() => {
            invalidate = null;
          });
        },
      },
      workspace: { getCenter: () => ({ getActivePaneItem: () => ({ getPath: () => active }) }) },
      rerender: t.mock.fn(),
    };
    t.mock.method(lumine.repositories, "getActiveRepositoryContext", () => ({}));
    const gate = deferred();
    const discover = t.mock.method(lumine.repositories, "resolveForPath", () => gate.promise);
    const loading = GithubPackage.prototype.resolveStartupContext.call(owner, Promise.resolve(), {
      generation: 1,
    });
    await globalThis.flushMicrotasks();
    assert.equal(discover.mock.callCount(), 5);
    assert.equal(discover.mock.calls[0].arguments[0], active);
    roots = [path.join(os.tmpdir(), "new-root")];
    active = path.join(roots[0], "active.js");
    invalidate();
    gate.resolve();
    await loading;
    assert.deepEqual(globalThis.callArgs(discover).slice(5), [
      [active, { refresh: false }],
      [roots[0], { refresh: false }],
    ]);
    assert.equal(owner.rerender.mock.callCount(), 1);
    assert.equal(invalidate, null);
  });

  it("does not release a new activation when an earlier discovery completes", async (t) => {
    const oldDiscovery = deferred();
    const newDiscovery = deferred();
    const nextLoaded = deferred();
    lumine.window.whenLoaded.mock.mockImplementation(
      globalThis.mockResult.sequence([loaded.promise, nextLoaded.promise]),
    );
    t.mock.method(lumine.project, "getPaths", globalThis.mockResult.value([PACKAGE_PATH]));
    t.mock.method(
      lumine.repositories,
      "getActiveRepositoryContext",
      globalThis.mockResult.value({
        workingDirectory: null,
      }),
    );
    t.mock.method(lumine.workspace.getCenter(), "getActivePaneItem", () => null);
    t.mock.method(
      lumine.repositories,
      "resolveForPath",
      globalThis.mockResult.sequence([oldDiscovery.promise, newDiscovery.promise]),
    );
    const main = await runtime();
    const oldReady = main.startupContextReadyPromise;
    loaded.resolve();
    await globalThis.flushMicrotasks();
    await lumine.packages.deactivatePackage("github-panel");
    await lumine.packages.startPackage("github-panel");
    const reactivated = lumine.packages.getLoadedPackage("github-panel").mainModule;
    oldDiscovery.resolve(null);
    await oldReady;
    assert.equal(reactivated.startupContextPending, true);

    nextLoaded.resolve();
    await globalThis.flushMicrotasks();
    assert.equal(reactivated.startupContextPending, true);
    newDiscovery.resolve(null);
    await reactivated.startupContextReadyPromise;
    assert.equal(reactivated.startupContextPending, false);
  });

  it("lets core adopt the initial project repository before releasing its startup gate", async (t) => {
    scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "github-startup-")));
    await exec("git", ["init", scratch]);
    lumine.project.setPaths([scratch]);
    const filePath = path.join(scratch, "example.js");
    await fs.writeFile(filePath, "const startup = true;\n");
    editor = await lumine.workspace.open(filePath);
    const discover = t.mock.method(lumine.repositories, "resolveForPath");
    const select = t.mock.method(lumine.repositories, "setActiveRepositoryForPath");
    const main = await runtime();
    loaded.resolve();
    await main.startupContextReadyPromise;

    globalThis.assertCalledWith(discover, scratch, { refresh: false });
    assert.equal(
      path.normalize(
        lumine.repositories.getActiveRepositoryContext().repository.getWorkingDirectory(),
      ),
      path.normalize(scratch),
    );
    assert.equal(main.startupContextPending, false);
    assert.equal(select.mock.callCount(), 0);
  });
});
