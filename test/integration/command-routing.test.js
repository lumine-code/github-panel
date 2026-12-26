/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, flushViews, createViewHost, createViewModel } from "../../spec/helpers/etch.js";
import ReviewsView from "../../lib/views/reviews-view.js";
import Dialog from "../../lib/views/dialog-view.js";

describe("GitHub command routing and availability", () => {
  let roots, elements, models;
  beforeEach(() => {
    roots = [];
    elements = [];
    models = [];
    globalThis.attachToDOM(lumine.workspace.getElement());
  });
  afterEach(async () => {
    for (const root of roots) await flushViews(async () => root.destroy());
    models.forEach((model) => model.willDestroy());
    elements.forEach((element) => element.remove());
  });
  function host() {
    const element = document.createElement("div");
    document.body.appendChild(element);
    elements.push(element);
    const root = createViewHost(element);
    roots.push(root);
    return root;
  }
  function review(id, addSingleComment = () => Promise.resolve()) {
    const element = document.createElement("div"),
      reply = document.createElement("div");
    reply.className = "github-panel-Review-reply";
    reply.dataset.threadId = id;
    element.appendChild(reply);
    lumine.workspace.getElement().appendChild(element);
    elements.push(element);
    const thread = { id },
      comments = [{ id: "comment-" + id, path: "file", position: 1 }];
    const view = createViewModel(ReviewsView, {
      commands: lumine.commands,
      environment: {},
      commentThreads: [{ thread, comments }],
      moreContext() {},
      lessContext() {},
      addSingleComment,
    });
    view.rootHolder.setter(element);
    models.push(view);
    return { view, reply, thread, comments };
  }
  it("dispatches a reply only to its owning review page", async (t) => {
    const a = review("A"),
      b = review("B");
    a.view.getReplyBuffer("A").setText("draft A");
    b.view.getReplyBuffer("B").setText("draft B");
    a.view.submitCurrentComment = t.mock.fn();
    b.view.submitCurrentComment = t.mock.fn();
    await flushViews(async () => {
      host().update(a.view.renderCommands());
      host().update(b.view.renderCommands());
    });
    await lumine.commands.dispatch(a.reply, "github-panel:submit-comment");
    assert.equal(a.view.submitCurrentComment.mock.callCount(), 1);
    assert.equal(b.view.submitCurrentComment.mock.callCount(), 0);
  });
  it("targets draft validity invalidation without rerendering command registrations", (t) => {
    const a = review("A"),
      buffer = a.view.getReplyBuffer("A");
    const invalidate = t.mock.method(lumine.commands, "invalidateAvailability");
    const render = t.mock.method(a.view, "invalidate", () => {});
    buffer.setText("draft");
    assert.deepEqual(
      invalidate.mock.calls.map((call) => call.arguments),
      [[{ target: a.view.rootHolder.getOr(null) }]],
    );
    assert.equal(render.mock.callCount(), 0);
  });

  it("uses cached draft validity and disables a pending submission", async (t) => {
    let finish;
    const request = new Promise((resolve) => (finish = resolve)),
      submit = t.mock.fn(
        ((value) => () => {
          return value;
        })(request),
      );
    const a = review("A", submit),
      buffer = a.view.getReplyBuffer("A");
    const event = { target: a.reply };
    assert.equal(a.view.canSubmitCurrentComment(event), false);
    buffer.setText("  ");
    assert.equal(a.view.canSubmitCurrentComment(event), false);
    buffer.setText("reply");
    assert.equal(a.view.canSubmitCurrentComment(event), true);
    const pending = a.view.submitReply(null, a.thread, a.comments[0]);
    assert.equal(a.view.canSubmitCurrentComment(event), false);
    assert.equal(a.view.submitReply(null, a.thread, a.comments[0]), pending);
    assert.equal(submit.mock.callCount(), 1);
    finish();
    await pending;
    assert.equal(a.view.canSubmitCurrentComment(event), true);
  });
  it("does not submit disabled busy dialogs through core confirm", async (t) => {
    const accept = t.mock.fn();
    await flushViews(async () =>
      host().update(
        <Dialog
          workspace={lumine.workspace}
          commands={lumine.commands}
          environment={{}}
          tabGroup={{ appendElement() {}, removeElement() {} }}
          accept={accept}
          cancel={() => {}}
          acceptEnabled={false}
          inProgress={true}
        />,
      ),
    );
    const target = document.querySelector(".github-panel-Dialog");
    assert.equal(lumine.commands.canDispatch(target, "core:confirm"), false);
    await lumine.commands.dispatch(target, "core:confirm");
    assert.equal(accept.mock.callCount(), 0);
  });
});
