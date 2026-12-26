/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { Disposable, Emitter } from "lumine";
import fs from "fs";
import os from "os";
import path from "path";
import RepositoryObservation from "../../lib/repository-observation.js";
import RepositoryPool from "../../lib/repository-pool.js";
import { execFile } from "child_process";
import { promisify } from "util";
import ReviewsItem from "../../lib/items/reviews-item.js";
import IssueishDetailItem from "../../lib/items/issueish-detail-item.js";
import GitHubRootController from "../../lib/controllers/github-root-controller.js";
import { BareReviewsController } from "../../lib/controllers/reviews-controller.js";
import LoadingView from "../../lib/views/loading-view.js";
import ReviewsContainer from "../../lib/containers/reviews-container.js";
import GitHubTabItem from "../../lib/items/github-tab-item.js";
import GitHubTabContainer from "../../lib/containers/github-tab-container.js";
import GithubPackage from "../../lib/github-package.js";
import PaneItemHost from "../../lib/items/pane-item-host.js";
import { createViewModel, flushViews, h } from "../../spec/helpers/etch.js";
import { mount } from "../../lib/etch/view.js";
import { getDiffService, setDiffService } from "../../lib/diff-service.js";

function deferred() {
  let resolve;
  const promise = new Promise((finish) => (resolve = finish));
  return { promise, resolve };
}

function repository(t, directory) {
  return {
    getWorkingDirectoryPath: () => directory,
    isAbsent: () => false,
    hasGitHubRemote: t.mock.fn(async () => true),
  };
}

function poolFixture(t, directories) {
  const contexts = new Map();
  const callbacks = new Set();
  const counts = new Map();
  for (const directory of directories) {
    const model = repository(t, directory);
    contexts.set(directory, {
      repository: model,
      ready: Promise.resolve(),
      context: { getRepository: () => model },
    });
  }
  const pool = {
    counts,
    contexts,
    retain: t.mock.fn((directory) => {
      counts.set(directory, (counts.get(directory) || 0) + 1);
      let disposed = false;
      return {
        get context() {
          return contexts.get(directory).context;
        },
        get ready() {
          return contexts.get(directory).ready;
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          counts.set(directory, counts.get(directory) - 1);
        },
      };
    }),
    onDidChangePoolContexts: (callback) => {
      callbacks.add(callback);
      return new Disposable(() => callbacks.delete(callback));
    },
    notify: () => {
      for (const callback of callbacks) callback({ altered: new Set() });
    },
    getMatchingContext: t.mock.fn(),
  };
  return pool;
}

describe("GitHub repository observation ownership", () => {
  const views = new Set();
  let previousBridge;

  beforeEach(() => {
    previousBridge = getDiffService();
    setDiffService({ getAbsentRepository: () => ({ isAbsent: () => true }) });
  });

  afterEach(async () => {
    for (const view of views) await view.destroy();
    views.clear();
    setDiffService(previousBridge);
  });

  function view(Type, props) {
    const instance = createViewModel(Type, props);
    views.add(instance);
    return instance;
  }

  it("keeps independent active, issue and review edges until each consumer closes", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const active = pool.retain("/repository");
    const review = view(ReviewsItem, { workdir: "/repository", workdirContextPool: pool });
    const issue = view(IssueishDetailItem, {
      workingDirectory: "/repository",
      workdirContextPool: pool,
      owner: "owner",
      repo: "repo",
      issueishNumber: 1,
    });
    assert.equal(pool.counts.get("/repository"), 3);
    await issue.destroy();
    assert.equal(pool.counts.get("/repository"), 2);
    await review.destroy();
    assert.equal(pool.counts.get("/repository"), 1);
    active.dispose();
    assert.equal(pool.counts.get("/repository"), 0);
  });

  it("copies the current issue resource and tab and detects navigation back to the original URI", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const issue = view(IssueishDetailItem, {
      host: "github.com",
      workingDirectory: "/repository",
      workdirContextPool: pool,
      owner: "first",
      repo: "repo",
      issueishNumber: 1,
    });
    const packageInstance = { controller: null };
    const host = GithubPackage.prototype.createIssueishPaneItem.call(packageInstance, {
      uri: issue.getURI(),
    });
    const firstURI = host.getURI();
    const changed = t.mock.fn();
    lumine.workspace.getCenter().getActivePane().addItem(host);
    host.onDidChangeURI(changed);
    host.hydrate(issue);
    issue.onTabSelected(IssueishDetailItem.tabs.FILES);
    await issue.switchToIssueish("next", "repo", 2);
    const copy = host.copy();
    assert.ok(copy.getURI().includes("/next/repo/2?"));
    assert.equal(copy.getHydrationProps().initSelectedTab, IssueishDetailItem.tabs.FILES);
    assert.equal(host.serialize().uri, copy.getURI());
    assert.equal(lumine.workspace.getPaneItemForURI(firstURI), undefined);
    assert.equal(lumine.workspace.getPaneItemForURI(copy.getURI()), host);
    await issue.switchToIssueish("first", "repo", 1);
    assert.equal(host.getURI(), firstURI);
    assert.equal(lumine.workspace.getPaneItemForURI(firstURI), host);
    assert.equal(lumine.workspace.getPaneItemForURI(copy.getURI()), undefined);
    assert.deepEqual(globalThis.callArgs(changed), [
      [{ oldURI: firstURI, newURI: copy.getURI() }],
      [{ oldURI: copy.getURI(), newURI: firstURI }],
    ]);
    assert.ok(host.getPaneItemRevision() > 0);
    copy.destroy();
    host.destroy();
    assert.equal(pool.counts.get("/repository"), 0);
  });

  it("waits for fresh resumed data before exposing the review model", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const ready = deferred();
    pool.contexts.get("/repository").ready = ready.promise;
    const review = view(ReviewsItem, {
      workdir: "/repository",
      workdirContextPool: pool,
      host: "github.com",
    });
    assert.equal(review.render().tag, LoadingView);
    ready.resolve();
    await ready.promise;
    const rendered = review.render();
    assert.equal(rendered.tag, ReviewsContainer);
    assert.equal(rendered.props.repository, pool.contexts.get("/repository").repository);
  });

  it("retargets the root without leaving the previous active repository observed", async (t) => {
    const pool = poolFixture(t, ["/first", "/second"]);
    const root = view(GitHubRootController, {
      currentWorkDir: "/first",
      workdirContextPool: pool,
      repository: pool.contexts.get("/first").repository,
    });
    assert.equal(pool.counts.get("/first"), 1);
    await root.update({
      currentWorkDir: "/second",
      workdirContextPool: pool,
      repository: pool.contexts.get("/second").repository,
    });
    root.render();
    assert.equal(pool.counts.get("/first"), 0);
    assert.equal(pool.counts.get("/second"), 1);
    await root.destroy();
    assert.equal(pool.counts.get("/second"), 0);
  });

  it("follows a replaced context and ignores completion from its old generation", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const first = deferred();
    pool.contexts.get("/repository").ready = first.promise;
    const onReady = t.mock.fn();
    const observation = new RepositoryObservation({ onReady });
    observation.select(pool, "/repository");
    const next = deferred();
    const current = repository(t, "/repository");
    pool.contexts.set("/repository", {
      repository: current,
      ready: next.promise,
      context: { getRepository: () => current },
    });
    pool.notify();
    first.resolve();
    await first.promise;
    assert.equal(onReady.mock.callCount(), 0);
    next.resolve();
    await next.promise;
    assert.deepEqual(globalThis.callArgs(onReady), [[current]]);
    assert.equal(pool.retain.mock.callCount(), 1);
    observation.dispose();
    assert.equal(pool.counts.get("/repository"), 0);
  });

  it("reuses the current observation when switching within the same repository", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const issue = view(IssueishDetailItem, {
      workingDirectory: "/repository",
      workdirContextPool: pool,
      owner: "owner",
      repo: "repo",
      issueishNumber: 1,
    });

    await issue.switchToIssueish("owner", "repo", 2);
    assert.equal(issue.state.issueishNumber, 2);
    assert.deepEqual(globalThis.callArgs(pool.retain), [["/repository"]]);
    assert.equal(pool.getMatchingContext.mock.callCount(), 0);
    assert.equal(pool.counts.get("/repository"), 1);
  });

  it("releases a pending issue switch immediately when the item closes", async (t) => {
    const pool = poolFixture(t, ["/first", "/next"]);
    pool.contexts
      .get("/first")
      .repository.hasGitHubRemote.mock.mockImplementation(async () => false);
    pool.getMatchingContext.mock.mockImplementation(
      globalThis.mockResult.resolve({
        getRepository: () => pool.contexts.get("/next").repository,
      }),
    );
    const ready = deferred();
    pool.contexts.get("/next").ready = ready.promise;
    const issue = view(IssueishDetailItem, {
      workingDirectory: "/first",
      workdirContextPool: pool,
      owner: "first",
      repo: "repo",
      issueishNumber: 1,
    });
    const switching = issue.switchToIssueish("next", "repo", 2);
    await globalThis.conditionPromise(() => pool.counts.get("/next") === 1);
    await issue.destroy();
    assert.equal(pool.counts.get("/first"), 0);
    assert.equal(pool.counts.get("/next"), 0);
    ready.resolve();
    await switching;
    assert.equal(issue.state.owner, "first");
  });

  it("does not start a matching scan after a newer issue supersedes the local check", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const local = pool.contexts.get("/repository").repository;
    const pending = deferred();
    local.hasGitHubRemote.mock.mockImplementation((_host, owner) =>
      owner === "old" ? pending.promise : Promise.resolve(true),
    );
    const issue = view(IssueishDetailItem, {
      workingDirectory: "/repository",
      workdirContextPool: pool,
      owner: "initial",
      repo: "repo",
      issueishNumber: 1,
    });
    const old = issue.switchToIssueish("old", "repo", 2);
    await globalThis.flushMicrotasks();
    const { signal } = local.hasGitHubRemote.mock.calls[0].arguments[3];
    await issue.switchToIssueish("new", "repo", 3);
    assert.equal(signal.aborted, true);
    pending.resolve(false);
    await old;
    assert.equal(pool.getMatchingContext.mock.callCount(), 0);
    assert.equal(issue.state.issueishNumber, 3);
  });

  it("cancels a review link when the review changes and ignores its late match", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    const found = deferred();
    pool.getMatchingContext.mock.mockImplementation(() => found.promise);
    const props = {
      workdirContextPool: pool,
      workspace: { open: t.mock.fn() },
      endpoint: { getHost: () => "github.com" },
      localRepository: { hasGitHubRemote: async () => false },
      owner: "first",
      repo: "repo",
      number: 1,
    };
    const reviews = view(BareReviewsController, props);
    const opening = reviews.openIssueish("owner", "repo", 4);
    await globalThis.flushMicrotasks();
    const { signal } = pool.getMatchingContext.mock.calls[0].arguments[3];
    await reviews.update({ ...props, number: 2 });
    assert.equal(signal.aborted, true);
    found.resolve(pool.contexts.get("/repository").context);
    await opening;
    assert.equal(props.workspace.open.mock.callCount(), 0);
  });

  it("releases a superseded issue lookup before its readiness promise completes", async (t) => {
    const pool = poolFixture(t, ["/first", "/older", "/latest"]);
    pool.contexts
      .get("/first")
      .repository.hasGitHubRemote.mock.mockImplementation(async () => false);
    pool.getMatchingContext.mock.mockImplementation((_host, owner) =>
      Promise.resolve(pool.contexts.get(`/${owner}`).context),
    );
    const older = deferred();
    const latest = deferred();
    pool.contexts.get("/older").ready = older.promise;
    pool.contexts.get("/latest").ready = latest.promise;
    const issue = view(IssueishDetailItem, {
      workingDirectory: "/first",
      workdirContextPool: pool,
      owner: "first",
      repo: "repo",
      issueishNumber: 1,
    });
    const oldRequest = issue.switchToIssueish("older", "repo", 2);
    await globalThis.conditionPromise(() => pool.counts.get("/older") === 1);
    const currentRequest = issue.switchToIssueish("latest", "repo", 3);
    await globalThis.conditionPromise(() => pool.counts.get("/latest") === 1);
    assert.equal(pool.counts.get("/older"), 0);
    older.resolve();
    await oldRequest;
    assert.equal(issue.state.owner, "first");
    latest.resolve();
    await currentRequest;
    assert.equal(issue.state.owner, "latest");
    assert.equal(pool.counts.get("/first"), 0);
    assert.equal(pool.counts.get("/latest"), 1);
  });

  it("keeps the hydrated GitHub tab identity while local repository data is loading", async (t) => {
    t.mock.method(GitHubTabContainer, "deriveState", () => null);
    t.mock.method(
      GitHubTabContainer.prototype,
      "render",
      globalThis.mockResult.value(h("div", { className: "ready-repository" })),
    );
    const item = new GitHubTabItem({ repositoryIsReady: false });
    views.add(item);
    const host = PaneItemHost.create("github", { uri: GitHubTabItem.buildURI() });
    host.hydrate(item);
    try {
      assert.notEqual(item.element.querySelector(".dock-loading"), null);
      await flushViews(() => item.update({ repositoryIsReady: true }));
      assert.notEqual(item.element.querySelector(".ready-repository"), null);
      await flushViews(() => item.update({ repositoryIsReady: false }));
      assert.notEqual(item.element.querySelector(".dock-loading"), null);
      assert.equal(host.getHydratedView(), item);
      assert.equal(host.isDestroyed(), false);
    } finally {
      host.destroy();
    }
  });

  it("keeps a mounted repository observation when its renderer disappears and returns", async (t) => {
    const pool = poolFixture(t, ["/repository"]);
    pool.contexts.get("/repository").ready = deferred().promise;
    const element = document.createElement("div");
    const roots = new WeakMap();
    const workspace = {
      getPaneItems: () => [],
      onDidAddPaneItem: () => new Disposable(),
      onDidDestroyPaneItem: () => new Disposable(),
      addOpener: () => new Disposable(),
    };
    const owner = {
      element,
      _roots: roots,
      subscriptions: { add() {}, remove() {} },
      rerender() {
        if (roots.has(element)) return;
        roots.set(
          element,
          mount(
            h(GitHubRootController, {
              workspace,
              currentWorkDir: "/repository",
              workdirContextPool: pool,
              repository: pool.contexts.get("/repository").repository,
            }),
            element,
          ),
        );
      },
    };
    const provider = () => ({ onDidUpdate: () => new Disposable() });
    const first = GithubPackage.prototype.consumeDiff.call(owner, provider());
    try {
      assert.equal(pool.counts.get("/repository"), 1);
      const root = roots.get(element);
      first.dispose();
      assert.equal(pool.counts.get("/repository"), 1);
      assert.equal(roots.get(element), root);
      const returned = GithubPackage.prototype.consumeDiff.call(owner, provider());
      assert.equal(pool.counts.get("/repository"), 1);
      returned.dispose();
      assert.equal(pool.counts.get("/repository"), 1);
      assert.equal(roots.get(element), root);
    } finally {
      first.dispose();
      await roots.get(element)?.destroy();
      assert.equal(pool.counts.get("/repository"), 0);
      element.remove();
    }
  });
  it("invalidates tab snapshots when credentials or the active repository change", async (t) => {
    t.mock.method(GitHubRootController.prototype, "renderCommentDecorations", () => null);
    const pool = poolFixture(t, ["/first", "/second"]);
    const emitter = new Emitter();
    const subscriptions = [];
    const loginModel = {
      onDidUpdate: (callback) => {
        const subscription = emitter.on("did-update", callback);
        t.mock.method(subscription, "dispose");
        subscriptions.push(subscription);
        return subscription;
      },
    };
    const props = {
      workspace: {
        getPaneItems: () => [],
        onDidAddPaneItem: () => new Disposable(),
        onDidDestroyPaneItem: () => new Disposable(),
        addOpener: () => new Disposable(),
      },
      currentWorkDir: "/first",
      repository: pool.contexts.get("/first").repository,
      workdirContextPool: pool,
      loginModel,
    };
    const root = new GitHubRootController(props);
    views.add(root);
    try {
      await flushViews(async () => {});
      root.tabPresentation.writeModel("token", loginModel, [], "token");
      assert.equal(root.tabPresentation.readModel("token", loginModel, []).data, "token");
      emitter.emit("did-update");
      assert.equal(root.tabPresentation.readModel("token", loginModel, []), null);

      root.tabPresentation.writeModel("token", loginModel, [], "replacement");
      await flushViews(() =>
        root.update({
          ...props,
          currentWorkDir: "/second",
          repository: pool.contexts.get("/second").repository,
        }),
      );
      assert.equal(root.tabPresentation.readModel("token", loginModel, []), null);
      assert.equal(subscriptions.length, 1);
      await root.destroy();
      assert.equal(subscriptions[0].dispose.mock.callCount(), 1);
    } finally {
      emitter.dispose();
    }
  });
  it(
    "reopens the same resident model with external Git changes refreshed",
    { timeout: 30000 },
    async () => {
      const pane = lumine.workspace.getCenter().getActivePane();
      const placeholder = {
        element: document.createElement("div"),
        canCopy: () => false,
        getTitle: () => "Repository observation test",
        getURI: () => "lumine-test://repository-observation",
      };
      pane.addItem(placeholder);
      pane.activateItem(placeholder);
      const pool = new RepositoryPool();
      const directory = fs.realpathSync.native(
        fs.mkdtempSync(path.join(os.tmpdir(), "github-observation-resume-")),
      );
      const core = await lumine.repositories.initialize(directory, { initialBranch: "main" });
      const first = new RepositoryObservation();
      const reopened = new RepositoryObservation();
      try {
        await core
          .getOperations()
          .addRemote("origin", "https://github.com/previous/repository.git");
        first.select(pool, directory);
        await first.ready;
        const model = first.repository;
        assert.equal(
          (await model.getRemotes()).withName("origin").getUrl(),
          "https://github.com/previous/repository.git",
        );
        assert.equal((await model.getBranches()).getHeadBranch().getName(), "main");
        first.dispose();
        assert.equal(core.statusSnapshotSubscriberCount, 0);
        assert.equal(core.refsSnapshotSubscriberCount, 0);
        const git = promisify(execFile);
        await git(
          lumine.config.get("git.path") || "git",
          ["remote", "set-url", "origin", "https://github.com/current/repository.git"],
          { cwd: directory },
        );
        await git(
          lumine.config.get("git.path") || "git",
          ["symbolic-ref", "HEAD", "refs/heads/after-close"],
          { cwd: directory },
        );

        reopened.select(pool, directory);
        await reopened.ready;
        assert.equal(reopened.repository, model);
        assert.equal(
          (await model.getRemotes()).withName("origin").getUrl(),
          "https://github.com/current/repository.git",
        );
        assert.equal((await model.getBranches()).getHeadBranch().getName(), "after-close");
      } finally {
        first.dispose();
        reopened.dispose();
        pool.clear();
        lumine.repositories.forget(core);
        await pane.destroyItem(placeholder, true);
        await fs.promises.rm(directory, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        });
      }
    },
  );
});
