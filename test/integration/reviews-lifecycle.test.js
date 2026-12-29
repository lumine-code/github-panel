import { it, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { h, createViewHost, flushViews } from "../../spec/helpers/etch.js";
import ReviewsContainer from "../../lib/containers/reviews-container.js";
import LoadingView from "../../lib/views/loading-view.js";
import { UNAUTHENTICATED } from "../../lib/shared/token-status.js";
import { checkoutStates } from "../../lib/controllers/pr-checkout-controller.js";

const require = createRequire(import.meta.url);

it("uses the Reviews loader until both initial comments and the patch are ready", (t) => {
  t.mock.method(ReviewsContainer.prototype, "initialize", () => {});
  const container = new ReviewsContainer({ environment: {}, endpoint: {} });
  const presented = {};
  t.mock.method(container, "renderWithResult", () => presented);
  const props = { repository: { pullRequest: {} } };
  const aggregation = { errors: [], summaries: [], commentThreads: [] };
  const render = ({ loading, patchPending, patchError }) =>
    container
      .renderWithQuery({ props }, { repoData: {}, patchPending, patchError, token: "credential" })
      .props.children({ ...aggregation, loading });

  assert.equal(render({ loading: true, patchPending: false }).tag, LoadingView);
  assert.equal(render({ loading: false, patchPending: true }).tag, LoadingView);
  assert.equal(
    render({ loading: true, patchPending: false, patchError: "Diff unavailable" }).tag,
    LoadingView,
  );
  assert.equal(container.renderWithResult.mock.callCount(), 0);
  assert.equal(render({ loading: false, patchPending: false }), presented);
  assert.equal(render({ loading: true, patchPending: false }), presented);

  container.renderWithToken(UNAUTHENTICATED);
  container.renderWithToken("credential");
  assert.equal(render({ loading: true, patchPending: false }).tag, LoadingView);
  assert.equal(render({ loading: false, patchPending: false }), presented);
  container.renderWithToken("another-credential");
  container.renderWithToken("credential");
  assert.equal(render({ loading: false, patchPending: true }).tag, LoadingView);
});

describe("native review thread ownership", () => {
  let host, element, props, view, ReviewsView;
  beforeEach(async (t) => {
    await lumine.packages.activatePackage("language-text");
    const reviewsModule = require("../../lib/views/reviews-view");
    ReviewsView = reviewsModule.default || reviewsModule;
    element = document.createElement("div");
    document.body.appendChild(element);
    host = createViewHost(element);
    const comment = {
      id: "comment",
      path: "example.txt",
      position: null,
      bodyHTML: "<p>A review</p>",
      body: "A review",
      createdAt: "2026-01-01T00:00:00Z",
      url: "https://github.com/a/b/pull/1",
      author: { login: "reviewer", avatarUrl: "", url: "https://github.com/reviewer" },
      viewerCanReact: false,
      viewerCanUpdate: false,
      reactionGroups: [],
    };
    props = {
      owner: "a",
      repo: "b",
      number: 1,
      summaries: [],
      commentThreads: [{ thread: { id: "thread", isResolved: false }, comments: [comment] }],
      threadIDsOpen: new Set(),
      highlightedThreadIDs: new Set(),
      summarySectionOpen: true,
      commentSectionOpen: true,
      postingToThreadID: null,
      commentTranslations: null,
      checkoutOp: {
        isEnabled: () => false,
        why: () => checkoutStates.CURRENT,
        getMessage: () => "Current",
        run: () => {},
      },
      commands: lumine.commands,
      tooltips: lumine.tooltips,
      config: lumine.config,
      confirm: () => {},
      environment: { endpoint: {}, token: "token" },
      openIssueish: () => {},
      moreContext: () => {},
      lessContext: () => {},
      reportRelayError: t.mock.fn(),
      ref: (value) => {
        if (value) view = value;
      },
    };
    props.showThreadID = (id) => {
      props = { ...props, threadIDsOpen: new Set([id]) };
      return host.update(h(ReviewsView, props));
    };
    props.hideThreadID = () => {
      props = { ...props, threadIDsOpen: new Set() };
      return host.update(h(ReviewsView, props));
    };
    await flushViews(() => host.update(h(ReviewsView, props)));
  });
  afterEach(async () => {
    await host.destroy();
    element.remove();
  });

  it("keeps a hidden review jump until the requested thread can be shown", async (t) => {
    const thread = element.querySelector(".github-panel-Review");
    const reveal = t.mock.method(thread, "scrollIntoView", () => {});
    element.style.display = "none";
    props = { ...props, scrollToThreadID: "thread" };
    await flushViews(() => host.update(h(ReviewsView, props)));
    assert.equal(reveal.mock.callCount(), 0);
    element.style.display = "";
    await globalThis.waitForFrames(() => reveal.mock.callCount() > 0);
    assert.deepEqual(globalThis.callArgs(reveal), [[{ block: "nearest", container: "nearest" }]]);
    await flushViews(() => host.update(h(ReviewsView, props)));
    assert.equal(reveal.mock.callCount(), 1);
  });

  it("drops removed collapsed thread handles and cancels an obsolete reveal", async (t) => {
    const thread = element.querySelector(".github-panel-Review");
    const reveal = t.mock.method(thread, "scrollIntoView", () => {});
    element.style.display = "none";
    props = { ...props, scrollToThreadID: "thread" };
    await flushViews(() => host.update(h(ReviewsView, props)));
    assert.equal(view.threadHolders.size, 1);
    props = { ...props, scrollToThreadID: null, commentThreads: [] };
    await flushViews(() => host.update(h(ReviewsView, props)));
    assert.equal(view.threadHolders.size, 0);
    element.style.display = "";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    assert.equal(reveal.mock.callCount(), 0);
  });

  it("shows a resolved thread when its resolver is no longer available", async () => {
    props = {
      ...props,
      threadIDsOpen: new Set(["thread"]),
      commentThreads: props.commentThreads.map(({ thread, comments }) => ({
        thread: { ...thread, isResolved: true, resolvedBy: null },
        comments,
      })),
    };
    await flushViews(() => host.update(h(ReviewsView, props)));
    const text = element.querySelector(".github-panel-Review-resolvedText").textContent;
    assert.ok(text.includes("resolved"));
    assert.ok(!text.includes("@"));
  });

  it("mounts replies on demand and preserves their draft across collapse", async () => {
    assert.equal(element.querySelector("lumine-text-editor"), null);
    await flushViews(() => props.showThreadID("thread"));
    const first = element.querySelector("lumine-text-editor").getModel();
    first.setText("Unsaved reply");
    const buffer = first.getBuffer();
    await flushViews(() => props.hideThreadID("thread"));
    assert.equal(element.querySelector("lumine-text-editor"), null);
    assert.equal(first.isDestroyed(), true);
    assert.equal(buffer.isDestroyed(), false);
    await flushViews(() => props.showThreadID("thread"));
    const second = element.querySelector("lumine-text-editor").getModel();
    assert.notEqual(second, first);
    assert.equal(second.getText(), "Unsaved reply");
    await view.destroy();
    assert.equal(second.isDestroyed(), true);
    assert.equal(buffer.isDestroyed(), true);
  });

  it("keeps giant reply drafts source-backed, disables posting and resumes after shrinking", async (t) => {
    const { TextBuffer } = require("lumine");
    let source = TextBuffer.createTextSnapshot("x".repeat(32768));
    for (let index = 0; index < 15; index++)
      source = source.replace(source.length, source.length, source);
    await flushViews(() => props.showThreadID("thread"));
    const buffer = view.getReplyBuffer("thread");
    const originalGetText = buffer.getText;
    const read = t.mock.method(buffer, "getText", () => {
      throw new Error("giant draft read");
    });
    await flushViews(() => buffer.setText(source));
    assert.equal(buffer.getTextSnapshot().equals(source), true);
    assert.equal(view.replyValidity.get("thread"), false);
    assert.ok(element.querySelector("[role=alert]").textContent.includes("input limit"));
    assert.equal(await view.submitReply(null, { id: "thread" }, {}), false);
    await flushViews(() => props.hideThreadID("thread"));
    await flushViews(() => props.showThreadID("thread"));
    assert.equal(view.getReplyBuffer("thread"), buffer);
    assert.equal(read.mock.callCount(), 0);
    read.mock.mockImplementation(originalGetText);
    await flushViews(() => buffer.setText("small comment"));
    assert.equal(view.replyValidity.get("thread"), true);
    assert.equal(element.querySelector("[role=alert]"), null);
  });

  it("switches an open thread's context and preserves its Open Diff navigation", async (t) => {
    const git = await lumine.packages.startPackage("git-panel");
    const bridge = git.mainModule.provideDiff();
    const { getDiffService, setDiffService } = require("../../lib/diff-service");
    const previous = getDiffService();
    setDiffService(bridge);
    const rawDiff = [
      "diff --git a/example.txt b/example.txt",
      "--- a/example.txt",
      "+++ b/example.txt",
      "@@ -1,3 +1,3 @@",
      " context",
      "-before",
      "+after",
      " tail",
      "",
    ].join("\n");
    const { filtered, removed } = bridge.filterDiff(rawDiff);
    const patch = bridge.buildMultiFilePatch(bridge.parseDiff(filtered), { removed });
    try {
      props = {
        ...props,
        contextLines: 4,
        multiFilePatch: patch,
        openDiff: t.mock.fn(),
        threadIDsOpen: new Set(["thread"]),
        commentThreads: props.commentThreads.map(({ thread, comments }) => ({
          thread,
          comments: comments.map((comment) => ({ ...comment, position: 3 })),
        })),
      };
      await flushViews(() => host.update(h(ReviewsView, props)));
      assert.notEqual(element.querySelector(".github-panel-PatchPreviewView"), null);
      await flushViews(() => element.querySelector('[data-diff-view="side-by-side"]').click());
      assert.equal(element.querySelectorAll("[data-diff-side]").length, 2);
      element.querySelector(".github-panel-Review-nav .icon-diff").click();
      globalThis.assertCalledWith(props.openDiff, "example.txt", 3);
      props = { ...props, contextLines: 1 };
      await flushViews(() => host.update(h(ReviewsView, props)));
      assert.equal(
        element.querySelector('[data-diff-side="new"] lumine-text-editor').getModel().getText(),
        "after",
      );
      await flushViews(() => props.hideThreadID("thread"));
      assert.equal(element.querySelector(".github-panel-PatchPreviewView"), null);
      assert.equal(patch.getBuffer().isDestroyed(), false);
      await flushViews(() => props.showThreadID("thread"));
      assert.equal(
        element.querySelector('[data-diff-view="unified"]').classList.contains("selected"),
        true,
      );
      patch.dispose();
      assert.equal(patch.isDisposed(), false);
      await flushViews(() => host.update(null));
      assert.equal(patch.getBuffer().isDestroyed(), true);
    } finally {
      await flushViews(() => host.update(null));
      patch.dispose();
      setDiffService(previous);
    }
  });
});
