import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ServiceSelection } from "lumine";
import GithubPackage from "../../lib/github-package.js";
import path from "node:path";
import os from "node:os";
import GitHubBlankNoLocal from "../../lib/views/github-blank-nolocal.js";
import GitHubBlankUninitialized from "../../lib/views/github-blank-uninitialized.js";
import { flushViews } from "../../spec/helpers/etch.js";

describe("GitHub optional repository setup services", () => {
  it("routes local setup through its service and preserves a replacement provider", async (t) => {
    const owner = {
      openGitPanel: t.mock.fn(),
      notificationManager: { addWarning: t.mock.fn() },
      rerender: t.mock.fn(),
    };
    const first = {
      openCloneDialog: t.mock.fn(async () => "first"),
    };
    const replacement = {
      openCloneDialog: t.mock.fn(async () => "next"),
    };
    const retired = GithubPackage.prototype.consumeRepositorySetup.call(owner, first);
    const active = GithubPackage.prototype.consumeRepositorySetup.call(owner, replacement);
    retired.dispose();
    assert.equal(owner.rerender.mock.callCount(), 2);
    const options = { destinationPath: "/chosen" };
    assert.equal(
      await GithubPackage.prototype.openRepositorySetup.call(owner, "openCloneDialog", options),
      "next",
    );
    assert.deepEqual(globalThis.callArgs(replacement.openCloneDialog), [[options]]);
    assert.equal(owner.openGitPanel.mock.callCount(), 0);
    active.dispose();
    assert.equal(owner.rerender.mock.callCount(), 3);
    assert.equal(
      await GithubPackage.prototype.openRepositorySetup.call(owner, "openCloneDialog"),
      null,
    );
    assert.equal(owner.notificationManager.addWarning.mock.callCount(), 0);
    const returned = GithubPackage.prototype.consumeRepositorySetup.call(owner, first);
    assert.equal(owner.repositorySetup, first);
    assert.equal(owner.rerender.mock.callCount(), 4);
    returned.dispose();
  });

  it("disables generic clone and initialize while their provider is absent and restores them", async () => {
    const cloneView = new GitHubBlankNoLocal({ repositorySetupAvailable: false });
    const initializeView = new GitHubBlankUninitialized({ repositorySetupAvailable: false });
    try {
      assert.equal(cloneView.element.querySelector(".icon-repo-clone").disabled, true);
      assert.equal(cloneView.element.querySelector(".icon-repo-create").disabled, false);
      assert.equal(
        initializeView.element.querySelector(".github-panel-Blank-tabLink").disabled,
        true,
      );
      await flushViews(async () => {
        cloneView.update({ repositorySetupAvailable: true });
        initializeView.update({ repositorySetupAvailable: true });
      });
      assert.equal(cloneView.element.querySelector(".icon-repo-clone").disabled, false);
      assert.equal(
        initializeView.element.querySelector(".github-panel-Blank-tabLink").disabled,
        false,
      );
    } finally {
      await cloneView.destroy();
      await initializeView.destroy();
    }
  });

  it("drops exactly the retiring tree selection edge", () => {
    const owner = Object.create(GithubPackage.prototype);
    owner.treeProviders = new ServiceSelection();
    const previous = owner.consumeTreeViewSelection({ id: "old" });
    const selection = { id: "current" };
    const current = owner.consumeTreeViewSelection(selection);
    previous.dispose();
    assert.equal(owner.treeSelection, selection);
    const newer = owner.consumeTreeViewSelection({ id: "newer" });
    newer.dispose();
    assert.equal(owner.treeSelection, selection);
    current.dispose();
    assert.equal(owner.treeSelection, null);
    owner.treeProviders.dispose();
  });

  it("opens publication for its captured directory without following the pinned repository", async (t) => {
    const directory = path.join(os.tmpdir(), "github-context-directory");
    const resolve = t.mock.method(lumine.repositories, "resolveForPath", async () => null);
    const active = t.mock.method(lumine.repositories, "getActiveRepositoryContext", () => {
      throw new Error("Publication must not use the pinned context");
    });
    const owner = {
      activated: true,
      activationGeneration: 1,
      invokeRootController: t.mock.fn(async () => {}),
      notificationManager: { addError: t.mock.fn() },
    };
    await GithubPackage.prototype.openPublishFromContext.call(owner, {
      entries: [{ path: directory, kind: "directory" }],
    });
    assert.deepEqual(globalThis.callArgs(resolve), [[directory, { refresh: false }]]);
    assert.deepEqual(globalThis.callArgs(owner.invokeRootController), [
      [
        "openPublishDialog",
        {
          localDir: directory,
          directories: [directory],
          pathEditable: false,
        },
      ],
    ]);
    assert.equal(active.mock.callCount(), 0);
  });

  it("does not reopen a publication dialog after the package is deactivated during discovery", async (t) => {
    let finish;
    t.mock.method(
      lumine.repositories,
      "resolveForPath",
      globalThis.mockResult.value(new Promise((resolve) => (finish = resolve))),
    );
    const owner = {
      activated: true,
      activationGeneration: 1,
      invokeRootController: t.mock.fn(),
      notificationManager: { addError: t.mock.fn() },
    };
    const pending = GithubPackage.prototype.openPublishFromContext.call(owner, {
      entries: [{ path: path.join(os.tmpdir(), "late-discovery"), kind: "directory" }],
    });
    await globalThis.flushMicrotasks();
    owner.activated = false;
    finish(null);
    assert.equal(await pending, null);
    assert.equal(owner.invokeRootController.mock.callCount(), 0);
  });

  it("only opens the latest captured selection and drops obsolete queued paths", async (t) => {
    const root = path.join(os.tmpdir(), "synthetic-project");
    const pending = Promise.withResolvers();
    const latest = path.join(root, "latest");
    const read = t.mock.method(lumine.repositories, "resolveForPath", (dir) =>
      dir === latest ? Promise.resolve(null) : pending.promise,
    );
    const owner = {
      activated: true,
      activationGeneration: 1,
      invokeRootController: t.mock.fn(),
      notificationManager: { addError: t.mock.fn() },
    };
    const open = (entries) =>
      GithubPackage.prototype.openPublishFromContext.call(owner, { entries });
    const old = open(
      Array.from({ length: 100 }, (_, i) => ({
        kind: "directory",
        path: path.join(root, String(i)),
      })),
    );
    await globalThis.conditionPromise(() => read.mock.callCount() > 0);
    assert.equal(read.mock.callCount(), 5);
    await open([{ kind: "directory", path: latest }]);
    assert.equal(await old, null);
    pending.reject(new Error("Late failure"));
    await globalThis.flushMicrotasks();
    assert.equal(read.mock.callCount(), 6);
    assert.equal(owner.notificationManager.addError.mock.callCount(), 0);
    assert.deepEqual(globalThis.callArgs(owner.invokeRootController), [
      ["openPublishDialog", { localDir: latest, directories: [latest], pathEditable: false }],
    ]);
  });
});
