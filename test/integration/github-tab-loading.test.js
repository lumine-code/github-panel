/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { Disposable, Emitter } from "lumine";
import GitHubTabItem from "../../lib/items/github-tab-item.js";
import Remote from "../../lib/models/remote.js";
import RemoteSet from "../../lib/models/remote-set.js";
import Branch from "../../lib/models/branch.js";
import BranchSet from "../../lib/models/branch-set.js";
import TabPresentation from "../../lib/models/tab-presentation.js";
import { UNAUTHENTICATED } from "../../lib/shared/token-status.js";
import { flushViews } from "../../spec/helpers/etch.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("GitHub tab initial presentation", () => {
  let item, repository, emitter, requests, token, remotes, pushing, loginModel;
  const workdir = "C:/github-loading-spec";
  const viewer = {
    viewer: { email: "user@example.com", name: "User", login: "user", avatarUrl: null },
  };

  beforeEach((t) => {
    emitter = new Emitter();
    requests = new Map();
    token = deferred();
    remotes = deferred();
    loginModel = { getToken: () => token.promise, onDidUpdate: () => new Disposable() };
    pushing = false;
    const tracking = Branch.createRemoteTracking(
      "refs/remotes/origin/feature",
      "origin",
      "refs/heads/feature",
    );
    repository = {
      isLoading: () => false,
      isPresent: () => true,
      isAbsent: () => false,
      isAbsentGuess: () => false,
      isEmpty: () => false,
      onDidUpdate: (callback) => emitter.on("did-update", callback),
      getWorkingDirectoryPath: () => workdir,
      getRemotes: t.mock.fn(() => remotes.promise),
      getBranches: async () => new BranchSet([new Branch("feature", tracking, tracking, true)]),
      getConfig: async () => "origin",
      getAheadCount: async () => 0,
      getOperationStates: () => ({
        isPushInProgress: () => pushing,
        isPullInProgress: () => false,
        isFetchInProgress: () => false,
      }),
    };
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(window, "fetch", (_url, options) => {
      const name = JSON.parse(options.body).query.match(/^query (\w+)/)[1];
      const read = deferred();
      requests.set(name, read);
      return read.promise;
    });
  });

  afterEach(async () => {
    await item?.destroy();
    item = null;
    emitter.dispose();
  });

  async function mount(props = {}) {
    item = new GitHubTabItem({
      repository,
      repositoryIsReady: true,
      currentWorkDir: workdir,
      workspace: lumine.workspace,
      commands: lumine.commands,
      loginModel,
      getCurrentWorkDirs: () => [workdir],
      onDidChangeWorkDirs: () => new Disposable(),
      ...props,
    });
    globalThis.attachToDOM(item.element);
    await flushViews(async () => {});
    return item.element.querySelector(".github-panel-GitHubTabItem-loading .dock-loading-icon");
  }

  function expectLoading(spinner) {
    assert.equal(item.element.getAttribute("aria-busy"), "true");
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-content").hidden, true);
    assert.equal(
      item.element.querySelector(".github-panel-GitHubTabItem-loading .dock-loading-icon"),
      spinner,
    );
  }

  async function answer(name, data) {
    await globalThis.conditionPromise(() => requests.has(name));
    requests.get(name).resolve({
      status: 200,
      headers: { get: () => null },
      json: async () => ({ data }),
    });
    await flushViews(async () => {});
  }

  it("keeps one full loader through startup, local data, credentials and the header request", async () => {
    const spinner = await mount({ startupContextPending: true });
    expectLoading(spinner);
    assert.equal(repository.getRemotes.mock.callCount(), 0);
    await flushViews(() => item.update({ ...item.props, startupContextPending: false }));
    expectLoading(spinner);

    token.resolve("token");
    await flushViews(async () => {});
    expectLoading(spinner);
    assert.ok(requests.size === 0);

    remotes.resolve(new RemoteSet());
    await flushViews(async () => {});
    await globalThis.conditionPromise(() => requests.has("githubTabHeaderContainerQuery"));
    expectLoading(spinner);
    assert.notEqual(item.element.querySelector(".github-panel-Project"), null);

    await answer("githubTabHeaderContainerQuery", viewer);
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");

    assert.equal(item.element.getAttribute("aria-busy"), "false");
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-content").hidden, false);
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-loading"), null);
    assert.notEqual(item.element.querySelector(".github-panel-Blank"), null);
  });

  it("reveals the selector and both PR sections only after their nested initial reads settle", async () => {
    const spinner = await mount();
    remotes.resolve(new RemoteSet([new Remote("origin", "https://github.com/owner/repo.git")]));
    token.resolve("token");
    await flushViews(async () => {});
    expectLoading(spinner);

    await answer("githubTabHeaderContainerQuery", viewer);
    expectLoading(spinner);
    await answer("remoteContainerQuery", {
      repository: { id: "repo", defaultBranchRef: { prefix: "refs/heads/", name: "main" } },
    });
    expectLoading(spinner);
    await answer("issueishSearchContainerQuery", { search: { issueCount: 0, nodes: [] } });
    expectLoading(spinner);
    await answer("currentPullRequestContainerQuery", {
      repository: { ref: { associatedPullRequests: { totalCount: 0, nodes: [] } } },
    });
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");

    assert.equal(item.element.getAttribute("aria-busy"), "false");
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-content").hidden, false);
    assert.equal(item.element.querySelectorAll(".github-panel-Accordion").length, 2);
    assert.equal(item.element.querySelector(".github-panel-IssueishList-loading"), null);
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-loading"), null);
  });

  it("treats the login screen as a complete presentation after local discovery", async () => {
    const spinner = await mount();
    token.resolve(UNAUTHENTICATED);
    await flushViews(async () => {});
    expectLoading(spinner);
    remotes.resolve(new RemoteSet());
    await flushViews(async () => {});
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");

    assert.equal(item.element.getAttribute("aria-busy"), "false");
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-content").hidden, false);
    assert.ok(requests.size === 0);
  });

  it("restores the complete panel before painting while reopened reads refresh in the background", async () => {
    const presentationCache = new TabPresentation();
    await mount({ presentationCache });
    remotes.resolve(new RemoteSet([new Remote("origin", "https://github.com/owner/repo.git")]));
    token.resolve("token");
    const metadata = {
      repository: { id: "repo", defaultBranchRef: { prefix: "refs/heads/", name: "main" } },
    };
    const current = {
      repository: { ref: { associatedPullRequests: { totalCount: 0, nodes: [] } } },
    };
    const search = { search: { issueCount: 0, nodes: [] } };
    await answer("githubTabHeaderContainerQuery", viewer);
    await answer("remoteContainerQuery", metadata);
    await answer("issueishSearchContainerQuery", search);
    await answer("currentPullRequestContainerQuery", current);
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");
    const previous = item;
    await item.destroy();
    requests.clear();
    token = deferred();
    remotes = deferred();

    // Inspect the constructor's first presentation, before any queued render.
    item = new GitHubTabItem({ ...previous.props, presentationCache });
    globalThis.attachToDOM(item.element);
    assert.notEqual(item, previous);
    assert.equal(previous.destroyed, true);
    assert.equal(item.element.getAttribute("aria-busy"), "false");
    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-content").hidden, false);
    assert.equal(item.element.querySelector(".dock-loading"), null);
    assert.equal(item.element.querySelectorAll(".github-panel-Accordion").length, 2);
    assert.equal(item.element.querySelector(".github-panel-Project-avatar").title, "@user");

    await flushViews(async () => {});
    assert.equal(repository.getRemotes.mock.callCount(), 2);
    assert.equal(item.element.querySelector(".dock-loading"), null);
    token.resolve("token");
    remotes.resolve(new RemoteSet([new Remote("origin", "https://github.com/owner/repo.git")]));
    await answer("githubTabHeaderContainerQuery", {
      viewer: { ...viewer.viewer, login: "refreshed" },
    });
    await answer("remoteContainerQuery", metadata);
    await answer("issueishSearchContainerQuery", search);
    await answer("currentPullRequestContainerQuery", current);
    assert.equal(item.element.querySelector(".github-panel-Project-avatar").title, "@refreshed");
    assert.equal(item.element.querySelector(".dock-loading"), null);
  });

  it("keeps initial loading when reopening an incomplete or invalidated presentation", async () => {
    const presentationCache = new TabPresentation();
    await mount({ presentationCache });
    remotes.resolve(new RemoteSet());
    token.resolve("token");
    await globalThis.conditionPromise(() => requests.has("githubTabHeaderContainerQuery"));
    const props = item.props;
    await item.destroy();
    item = new GitHubTabItem(props);
    assert.equal(item.element.getAttribute("aria-busy"), "true");
    assert.notEqual(item.element.querySelector(".dock-loading"), null);
    await answer("githubTabHeaderContainerQuery", viewer);
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");

    await item.destroy();
    presentationCache.clear();
    remotes = deferred();
    token = deferred();
    item = new GitHubTabItem(props);
    assert.equal(item.element.getAttribute("aria-busy"), "true");
    assert.equal(item.element.querySelector(".github-panel-Project-avatar"), null);
  });

  it("refreshes both PR lists after a Git operation while keeping the accepted panel mounted", async () => {
    await mount();
    remotes.resolve(new RemoteSet([new Remote("origin", "https://github.com/owner/repo.git")]));
    token.resolve("token");
    const metadata = {
      repository: { id: "repo", defaultBranchRef: { prefix: "refs/heads/", name: "main" } },
    };
    const current = {
      repository: { ref: { associatedPullRequests: { totalCount: 0, nodes: [] } } },
    };
    const search = { search: { issueCount: 0, nodes: [] } };
    await answer("githubTabHeaderContainerQuery", viewer);
    await answer("remoteContainerQuery", metadata);
    await answer("issueishSearchContainerQuery", search);
    await answer("currentPullRequestContainerQuery", current);
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");
    const sections = [...item.element.querySelectorAll(".github-panel-Accordion")];
    assert.equal(sections.length, 2);

    pushing = true;
    emitter.emit("did-update");
    await flushViews(async () => {});
    requests.clear();
    pushing = false;
    emitter.emit("did-update");
    await globalThis.conditionPromise(
      () =>
        requests.has("remoteContainerQuery") &&
        requests.has("issueishSearchContainerQuery") &&
        requests.has("currentPullRequestContainerQuery"),
    );

    assert.equal(item.element.getAttribute("aria-busy"), "false");
    assert.equal(item.element.querySelectorAll(".github-panel-Accordion").length, 2);
    for (const [index, section] of item.element
      .querySelectorAll(".github-panel-Accordion")
      .entries())
      assert.equal(section, sections[index]);
    assert.equal(item.element.querySelector(".github-panel-IssueishList-loading"), null);
    await answer("remoteContainerQuery", metadata);
    await answer("issueishSearchContainerQuery", search);
    await answer("currentPullRequestContainerQuery", current);
    assert.equal(item.element.querySelectorAll(".github-panel-Accordion").length, 2);
    for (const [index, section] of item.element
      .querySelectorAll(".github-panel-Accordion")
      .entries())
      assert.equal(section, sections[index]);
  });

  it("shows an initial read failure and retries without leaving the loader stuck", async (t) => {
    t.mock.method(console, "error", () => {});
    await mount();
    token.resolve(UNAUTHENTICATED);
    remotes.reject(new Error("Unable to read repository remotes"));
    await globalThis.conditionPromise(() => item.element.getAttribute("aria-busy") === "false");
    assert.match(item.element.textContent, /Unable to read repository remotes/);

    repository.getRemotes.mock.mockImplementation(
      ((value) => () => {
        return Promise.resolve(value);
      })(new RemoteSet()),
    );
    item.element.querySelector(".github-panel-Message-button").click();
    await globalThis.conditionPromise(
      () =>
        item.element.getAttribute("aria-busy") === "false" &&
        !item.element.textContent.includes("Unable to read repository remotes"),
    );

    assert.equal(item.element.querySelector(".github-panel-GitHubTabItem-loading"), null);
    assert.doesNotMatch(item.element.textContent, /Unable to read repository remotes/);
  });
});
