/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, createViewHost, flushViews } from "../../spec/helpers/etch.js";
import ReviewsController from "../../lib/controllers/reviews-controller.js";

function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function response(data) {
  return { status: 200, headers: { get: () => null }, json: () => Promise.resolve({ data }) };
}
function failure() {
  return { status: 503, headers: { get: () => null }, text: () => Promise.resolve("Unavailable") };
}

describe("mounted review submission draft safety", () => {
  let host, element, controller, props, requests;

  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    element = document.createElement("div");
    document.body.appendChild(element);
    host = createViewHost(element);
    requests = [];
    t.mock.method(lumine.window, "isSpecMode", () => false);
    t.mock.method(window, "fetch", (_url, options) => {
      const body = JSON.parse(options.body);
      const name = /\bmutation\s+(\w+)/.exec(body.query)[1];
      const pending = deferred();
      const request = {
        promise: pending.promise,
        settled: false,
        name,
        variables: body.variables,
        options,
      };
      request.resolve = (value) => {
        request.settled = true;
        pending.resolve(value);
      };
      requests.push(request);
      return request.promise;
    });
    const endpoint = {
      getHost: () => "github.com",
      getGraphQLRoot: () => "https://api.github.com/graphql",
    };
    const comment = {
      id: "comment",
      path: "example.txt",
      position: null,
      bodyHTML: "<p>Review</p>",
      body: "Review",
      createdAt: "2026-01-01T00:00:00Z",
      url: "https://github.com/a/b/pull/1",
      author: { login: "reviewer", avatarUrl: "", url: "https://github.com/reviewer" },
      viewerCanReact: false,
      viewerCanUpdate: false,
      reactionGroups: [],
    };
    props = {
      host: "github.com",
      owner: "a",
      repo: "b",
      number: 1,
      workdir: "C:/repo",
      endpoint,
      environment: { endpoint, token: "token" },
      viewer: { id: "viewer", login: "alice" },
      repository: { id: "repository" },
      pullRequest: { id: "pr" },
      isAbsent: true,
      summaries: [],
      commentTranslations: null,
      commentThreads: [{ thread: { id: "thread", isResolved: false }, comments: [comment] }],
      commands: lumine.commands,
      tooltips: lumine.tooltips,
      config: lumine.config,
      confirm: () => {},
      refetch: t.mock.fn(),
      reportRelayError: t.mock.fn(),
      ref: (view) => {
        if (view) controller = view;
      },
    };
    await flushViews(() => host.update(h(ReviewsController, props)));
    t.mock.method(controller, "addSingleComment");
    await flushViews(() => controller.showThreadID("thread"));
  });

  afterEach(async () => {
    await host.destroy();
    element.remove();
    for (let pass = 0; pass < 4; pass++) {
      const pending = requests.filter((request) => !request.settled);
      if (!pending.length) break;
      pending.forEach((request) => request.resolve(failure()));
      await globalThis.flushMicrotasks();
    }
  });

  function editor() {
    return element.querySelector("lumine-text-editor").getModel();
  }
  function submit(text = "Unsaved reply") {
    editor().setText(text);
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
  async function finishCleanup(index) {
    assert.equal(requests[index].name, "deletePrReviewMutation");
    requests[index].resolve(response({ deletePullRequestReview: {} }));
    await flushViews(() => {});
  }
  async function finishComment(index = 1) {
    assert.equal(requests[index].name, "addPrReviewCommentMutation");
    requests[index].resolve(
      response({ addPullRequestReviewComment: { commentEdge: { node: { id: "new-comment" } } } }),
    );
    await flushViews(() => {});
    assert.equal(requests[index + 1].name, "submitPrReviewMutation");
  }
  async function finishSubmission(index = 2, reviewID = "review") {
    assert.equal(requests[index].name, "submitPrReviewMutation");
    requests[index].resolve(
      response({ submitPullRequestReview: { pullRequestReview: { id: reviewID } } }),
    );
    await flushViews(() => {});
  }
  async function changeProps(changes) {
    props = { ...props, ...changes };
    await flushViews(() => host.update(h(ReviewsController, props)));
  }

  it("preserves a draft when a comment request fails after the thread collapses", async () => {
    // Do not await the returned mutation until the mocked HTTP stages settle.
    const submission = submit();
    await globalThis.flushMicrotasks();
    await finishReviewCreation();
    await flushViews(() => controller.hideThreadID("thread"));
    assert.equal(element.querySelector("lumine-text-editor"), null);
    requests[1].resolve(failure());
    await flushViews(() => {});
    await finishCleanup(2);
    await submission;
    await flushViews(() => controller.showThreadID("thread"));
    assert.equal(editor().getText(), "Unsaved reply");
  });

  it("keeps the draft when creating the pending review fails", async () => {
    const submission = submit();
    await flushViews(() => controller.hideThreadID("thread"));
    requests[0].resolve(failure());
    assert.equal(await submission, false);
    assert.equal(requests.length, 1);
    await flushViews(() => controller.showThreadID("thread"));
    assert.equal(editor().getText(), "Unsaved reply");
    assert.equal(props.reportRelayError.mock.callCount(), 1);
  });

  it("keeps the draft and deletes the pending review when submitting it fails", async () => {
    const submission = submit();
    await finishReviewCreation();
    await finishComment();
    await flushViews(() => controller.hideThreadID("thread"));
    requests[2].resolve(failure());
    await flushViews(() => {});
    await finishCleanup(3);
    assert.equal(await submission, false);
    await flushViews(() => controller.showThreadID("thread"));
    assert.equal(editor().getText(), "Unsaved reply");
    assert.equal(props.reportRelayError.mock.callCount(), 1);
  });

  it("clears a collapsed draft only after GitHub confirms the submitted review", async () => {
    const buffer = editor().getBuffer();
    const submission = submit();
    await finishReviewCreation();
    assert.equal(buffer.getText(), "Unsaved reply");
    await flushViews(() => controller.hideThreadID("thread"));
    await finishComment();
    assert.equal(buffer.getText(), "Unsaved reply");
    await finishSubmission();
    assert.equal(await submission, true);
    assert.equal(buffer.getText(), "");
    assert.equal(element.querySelector("lumine-text-editor"), null);
    await flushViews(() => controller.showThreadID("thread"));
    assert.equal(editor().getText(), "");
    assert.equal(props.refetch.mock.callCount(), 1);
  });

  for (const newerText of ["A newer draft", "Unsaved reply"]) {
    it(`preserves a newer buffer revision containing ${JSON.stringify(newerText)}`, async () => {
      const buffer = editor().getBuffer();
      const submission = submit();
      await finishReviewCreation();
      await flushViews(() => controller.hideThreadID("thread"));
      buffer.setText("An intervening edit");
      buffer.setText(newerText);
      await finishComment();
      await finishSubmission();
      assert.equal(await submission, true);
      await flushViews(() => controller.showThreadID("thread"));
      assert.equal(editor().getText(), newerText);
    });
  }

  it("never writes to a draft after its owner was destroyed", async (t) => {
    const buffer = editor().getBuffer();
    const submission = submit();
    await finishReviewCreation();
    await finishComment();
    await host.destroy();
    assert.equal(buffer.isDestroyed(), true);
    t.mock.method(buffer, "setText");
    await finishSubmission();
    assert.equal(await submission, true);
    assert.equal(buffer.setText.mock.callCount(), 0);
    assert.equal(props.refetch.mock.callCount(), 0);
  });

  it("cancels remaining submission stages after the owner disappears", async (t) => {
    const buffer = editor().getBuffer();
    const submission = submit();
    await finishReviewCreation();
    await host.destroy();
    assert.equal(buffer.isDestroyed(), true);
    t.mock.method(buffer, "setText");
    requests[1].resolve(
      response({ addPullRequestReviewComment: { commentEdge: { node: { id: "new-comment" } } } }),
    );
    await flushViews(() => {});
    await finishCleanup(2);
    assert.equal(await submission, false);
    assert.equal(
      requests.some((request) => request.name === "submitPrReviewMutation"),
      false,
    );
    assert.equal(buffer.setText.mock.callCount(), 0);
    assert.equal(props.reportRelayError.mock.callCount(), 0);
  });

  it("does not clear a replacement draft when a removed thread reappears", async (t) => {
    const originalThreads = props.commentThreads;
    const oldBuffer = editor().getBuffer();
    const submission = submit();
    await finishReviewCreation();
    await finishComment();
    await changeProps({ commentThreads: [] });
    assert.equal(oldBuffer.isDestroyed(), true);
    t.mock.method(oldBuffer, "setText");
    await changeProps({ commentThreads: originalThreads });
    const replacement = editor().getBuffer();
    replacement.setText("Replacement draft");
    await finishSubmission();
    assert.equal(await submission, true);
    assert.notEqual(replacement, oldBuffer);
    assert.equal(replacement.getText(), "Replacement draft");
    assert.equal(oldBuffer.setText.mock.callCount(), 0);
  });

  it("keeps a new PR draft and its posting state when an old response arrives", async () => {
    const oldBuffer = editor().getBuffer();
    const oldSubmission = submit();
    await finishReviewCreation();
    await finishComment();
    await changeProps({
      number: 2,
      pullRequest: { id: "new-pr" },
      environment: { ...props.environment, token: "new-token" },
    });
    await flushViews(() => controller.showThreadID("thread"));
    const currentBuffer = editor().getBuffer();
    const currentSubmission = submit("New PR draft");
    assert.equal(requests[3].variables.input.pullRequestId, "new-pr");
    assert.equal(requests[3].options.headers.Authorization, "bearer new-token");
    assert.equal(oldBuffer.isDestroyed(), true);
    await finishSubmission();
    assert.equal(await oldSubmission, true);
    assert.equal(controller.state.postingToThreadID, "thread");
    assert.equal(currentBuffer.getText(), "New PR draft");
    requests[3].resolve(failure());
    assert.equal(await currentSubmission, false);
    await flushViews(() => {});
    assert.equal(controller.state.postingToThreadID, null);
    assert.equal(currentBuffer.getText(), "New PR draft");
  });

  it("cleans an old pending review with its captured credentials after an account switch", async () => {
    const submission = submit();
    await changeProps({
      environment: { ...props.environment, token: "new-token" },
      viewer: { id: "new-viewer" },
    });
    requests[0].resolve(
      response({ addPullRequestReview: { reviewEdge: { node: { id: "old-review" } } } }),
    );
    await flushViews(() => {});
    assert.equal(requests[1].name, "deletePrReviewMutation");
    assert.equal(requests[1].options.headers.Authorization, "bearer token");
    assert.equal(requests[1].variables.input.pullRequestReviewId, "old-review");
    await finishCleanup(1);
    assert.equal(await submission, false);
    assert.equal(
      requests.some((request) => request.name === "addPrReviewCommentMutation"),
      false,
    );
  });

  it("preserves the same account's draft across credential renewal and a stale success", async () => {
    const buffer = editor().getBuffer();
    const submission = submit();
    await finishReviewCreation();
    await finishComment();
    await changeProps({ environment: { ...props.environment, token: "renewed-token" } });
    assert.equal(editor().getBuffer(), buffer);
    assert.equal(editor().getText(), "Unsaved reply");
    editor().setText("Draft after renewal");
    await finishSubmission();
    assert.equal(await submission, true);
    assert.equal(buffer.getText(), "Draft after renewal");
    assert.equal(props.refetch.mock.callCount(), 0);
  });

  it("keeps the draft when a successful HTTP response does not confirm submission", async () => {
    const submission = submit();
    await finishReviewCreation();
    await finishComment();
    requests[2].resolve(response({ submitPullRequestReview: null }));
    await flushViews(() => {});
    await finishCleanup(3);
    assert.equal(await submission, false);
    assert.equal(editor().getText(), "Unsaved reply");
  });
});
