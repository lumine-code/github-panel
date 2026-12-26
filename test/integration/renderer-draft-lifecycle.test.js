/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { h, createViewHost, flushViews } from "../../spec/helpers/etch.js";

const require = createRequire(import.meta.url);
function deferred() {
  let resolve;
  const promise = new Promise((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function response(data) {
  return { status: 200, headers: { get: () => null }, json: async () => ({ data }) };
}

function failure() {
  return { status: 503, headers: { get: () => null }, text: async () => "Unavailable" };
}

const RAW_DIFF =
  "diff --git a/example.txt b/example.txt\n--- a/example.txt\n+++ b/example.txt\n@@ -1,3 +1,3 @@\n context\n-before\n+after\n tail\n";

describe("GitHub drafts without the patch renderer", () => {
  let host, element, owner, controller, patch, requests, restReads, service, edge, previous;
  let initialService;
  let packageMethods, holder, PatchContainer, ReviewsController, reviewProps;

  function moduleDefault(file) {
    const loaded = require(file);
    return loaded.default || loaded;
  }

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    packageMethods = moduleDefault("../../lib/github-package").prototype;
    holder = require("../../lib/diff-service");
    PatchContainer = moduleDefault("../../lib/containers/pr-patch-container");
    ReviewsController = moduleDefault("../../lib/controllers/reviews-controller");
    previous = holder.getDiffService();
    const provider = await lumine.packages.startPackage("git-panel");
    service = provider.mainModule.provideDiff();
    initialService = service;
    requests = [];
    restReads = 0;
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(lumine.contextMenu, "show", () => {});
    t.mock.method(window, "fetch", (_url, options) => {
      if (!options.body) {
        restReads++;
        return Promise.resolve({
          status: 200,
          ok: true,
          headers: { get: () => "etag" },
          text: async () => RAW_DIFF,
        });
      }
      const body = JSON.parse(options.body);
      const pending = deferred();
      const request = {
        name: /\bmutation\s+(\w+)/.exec(body.query)[1],
        variables: body.variables,
        options,
        settled: false,
        resolve(value) {
          this.settled = true;
          pending.resolve(value);
        },
      };
      requests.push(request);
      return pending.promise;
    });
    const endpoint = {
      getHost: () => "github.com",
      getGraphQLRoot: () => "https://api.github.com/graphql",
      getRestURI: (...parts) => `https://api.github.com/${parts.join("/")}`,
    };
    const comment = {
      id: "comment",
      path: "example.txt",
      position: 3,
      body: "Original comment",
      bodyHTML: "<p>Original comment</p>",
      createdAt: "2026-01-01T00:00:00Z",
      url: "https://github.com/a/b/pull/1",
      author: { login: "alice", avatarUrl: "", url: "https://github.com/alice" },
      viewerCanReact: false,
      viewerCanUpdate: true,
      reactionGroups: [],
    };
    reviewProps = {
      host: "github.com",
      owner: "a",
      repo: "b",
      number: 1,
      workdir: "/repository",
      endpoint,
      environment: { endpoint, token: "token" },
      viewer: { id: "viewer", login: "alice" },
      repository: { id: "repository" },
      pullRequest: { id: "pr" },
      isAbsent: true,
      summaries: [],
      commentTranslations: null,
      initThreadID: "thread",
      commentThreads: [{ thread: { id: "thread", isResolved: false }, comments: [comment] }],
      workspace: lumine.workspace,
      commands: lumine.commands,
      keymaps: lumine.keymaps,
      tooltips: lumine.tooltips,
      config: lumine.config,
      confirm() {},
      refetch: t.mock.fn(),
      reportRelayError: t.mock.fn(),
      ref(value) {
        if (value) {
          controller = value;
          owner.controller = value;
        }
      },
    };
    element = document.createElement("div");
    globalThis.attachToDOM(element);
    host = createViewHost(element);
    owner = {
      activated: true,
      element,
      _roots: new WeakMap([[element, host]]),
      controller: null,
      rerender() {
        return host.update(
          h(PatchContainer, {
            owner: "a",
            repo: "b",
            number: 1,
            endpoint,
            token: "token",
            children(error, current) {
              if (error) throw new Error(error);
              patch = current;
              return h(ReviewsController, { ...reviewProps, multiFilePatch: current });
            },
          }),
        );
      },
    };
    edge = packageMethods.consumeDiff.call(owner, service);
    await flushViews(() => {});
    await globalThis.conditionPromise(() => patch && replyEditor());
    t.mock.method(controller, "addSingleComment");
    await flushViews(() => controller.invalidate());
  });

  afterEach(async () => {
    await host?.destroy();
    edge?.dispose();
    holder.setDiffService(
      previous === initialService
        ? (lumine.packages.getActivePackage("git-panel")?.mainModule.provideDiff() ?? null)
        : previous,
    );
    element?.remove();
    for (let pass = 0; pass < 5; pass++) {
      const pending = requests.filter((request) => !request.settled);
      if (!pending.length) break;
      for (const request of pending) request.resolve(failure());
      await globalThis.flushMicrotasks();
    }
  });

  function replyEditor() {
    return element.querySelector(".github-panel-Review-reply lumine-text-editor")?.getModel();
  }

  async function removeRenderer() {
    edge.dispose();
    await flushViews(() => {});
    await globalThis.conditionPromise(() => patch === null);
    await lumine.packages.unloadPackage("git-panel");
  }

  async function restoreRenderer() {
    const provider = await lumine.packages.startPackage("git-panel");
    const current = provider.mainModule.provideDiff();
    assert.notEqual(current, service);
    service = current;
    edge = packageMethods.consumeDiff.call(owner, current);
    await flushViews(() => {});
    await globalThis.conditionPromise(() => patch !== null);
  }

  function submit(text) {
    const editor = replyEditor();
    editor.selectAll();
    editor.insertText(text);
    element.querySelector(".github-panel-Review-replyButton").click();
    return controller.addSingleComment.mock.calls.at(-1).result;
  }

  async function finishReviewCreation() {
    assert.equal(requests[0].name, "addPrReviewMutation");
    requests[0].resolve(
      response({ addPullRequestReview: { reviewEdge: { node: { id: "review" } } } }),
    );
    await flushViews(() => {});
    assert.equal(requests[1].name, "addPrReviewCommentMutation");
  }

  it("preserves typed reply and edited-comment buffers while replacing only the native preview", async () => {
    const originalController = controller;
    const reply = replyEditor();
    reply.insertText("Unsent reply draft");
    const actions = element.querySelector(".github-panel-Review-actionsMenu");
    actions.click();
    await flushViews(() => lumine.commands.dispatch(actions, "github-panel:edit-review"));
    const commentEditor = element
      .querySelector(".github-panel-Review-editable lumine-text-editor")
      .getModel();
    commentEditor.selectAll();
    commentEditor.insertText("Unsent edited comment");
    const originalPatch = patch;
    const replyBuffer = reply.getBuffer(),
      commentBuffer = commentEditor.getBuffer();

    await removeRenderer();

    assert.equal(owner._roots.get(element), host);
    assert.equal(controller, originalController);
    assert.equal(controller.destroyed, false);
    assert.equal(replyEditor(), reply);
    assert.equal(reply.getBuffer(), replyBuffer);
    assert.equal(replyBuffer.getText(), "Unsent reply draft");
    assert.equal(
      element.querySelector(".github-panel-Review-editable lumine-text-editor").getModel(),
      commentEditor,
    );
    assert.equal(commentBuffer.getText(), "Unsent edited comment");
    assert.equal(replyBuffer.isDestroyed(), false);
    assert.equal(commentBuffer.isDestroyed(), false);
    assert.equal(element.querySelector(".github-panel-PatchPreviewView"), null);
    assert.equal(originalPatch.getBuffer().isDestroyed(), true);

    await restoreRenderer();

    assert.equal(controller, originalController);
    assert.equal(replyEditor(), reply);
    assert.equal(replyBuffer.getText(), "Unsent reply draft");
    assert.equal(
      element.querySelector(".github-panel-Review-editable lumine-text-editor").getModel(),
      commentEditor,
    );
    assert.equal(commentBuffer.getText(), "Unsent edited comment");
    assert.notEqual(element.querySelector(".github-panel-PatchPreviewView"), null);
    assert.notEqual(patch, originalPatch);
    assert.equal(restReads, 1);
  });

  for (const succeeds of [false, true]) {
    it(`keeps an in-flight reply's context through renderer reload and ${succeeds ? "clears the confirmed draft" : "preserves the failed draft"}`, async () => {
      const originalController = controller;
      const reply = replyEditor();
      const buffer = reply.getBuffer();
      const submission = submit("Reply sent after renderer reload");
      const activeSubmission = controller.activeSubmission;
      await finishReviewCreation();
      await removeRenderer();
      assert.equal(controller, originalController);
      assert.equal(controller.activeSubmission, activeSubmission);
      assert.equal(controller.state.postingToThreadID, "thread");
      assert.equal(replyEditor(), reply);
      assert.equal(buffer.getText(), "Reply sent after renderer reload");
      await restoreRenderer();
      assert.equal(controller.activeSubmission, activeSubmission);
      assert.equal(controller.state.postingToThreadID, "thread");
      assert.equal(requests[1].variables.input.inReplyTo, "comment");
      assert.equal(requests[1].options.headers.Authorization, "bearer token");
      if (succeeds) {
        requests[1].resolve(
          response({
            addPullRequestReviewComment: { commentEdge: { node: { id: "new-comment" } } },
          }),
        );
        await flushViews(() => {});
        assert.equal(requests[2].name, "submitPrReviewMutation");
        assert.equal(buffer.getText(), "Reply sent after renderer reload");
        requests[2].resolve(
          response({ submitPullRequestReview: { pullRequestReview: { id: "review" } } }),
        );
      } else {
        requests[1].resolve(failure());
        await flushViews(() => {});
        assert.equal(requests[2].name, "deletePrReviewMutation");
        requests[2].resolve(response({ deletePullRequestReview: {} }));
      }
      assert.equal(await submission, succeeds);
      await flushViews(() => {});
      assert.equal(controller, originalController);
      assert.equal(controller.state.postingToThreadID, null);
      assert.equal(replyEditor(), reply);
      assert.equal(buffer.getText(), succeeds ? "" : "Reply sent after renderer reload");
      assert.equal(restReads, 1);
    });
  }
});
