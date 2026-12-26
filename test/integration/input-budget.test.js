/** @babel */
import { describe, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createViewModel } from "../../spec/helpers/etch.js";
const require = createRequire(import.meta.url);

describe("GitHub complete form input budgets", () => {
  let view;
  afterEach(async () => {
    await view?.destroy();
    if (view?.url && !view.url.isDestroyed()) view.url.destroy();
  });

  it("rejects oversized URLs before reading and restores availability after shortening", async (t) => {
    const loaded = require("../../lib/views/open-issueish-dialog");
    const accept = t.mock.fn();
    view = createViewModel(loaded.default || loaded, { request: { accept } });
    const originalGetText = view.url.getText;
    const read = t.mock.method(view.url, "getText", () => {
      throw new Error("oversized URL read");
    });
    view.url.setText("x".repeat(4097));
    assert.equal(view.state.acceptEnabled, false);
    assert.equal(view.parseUrl(), false);
    await view.accept();
    assert.equal(read.mock.callCount(), 0);
    assert.equal(accept.mock.callCount(), 0);
    read.mock.mockImplementation(originalGetText);
    view.url.setText("https://github.com/owner/repo/pull/42");
    assert.equal(view.state.acceptEnabled, true);
    assert.deepEqual(view.parseUrl(), {
      repoOwner: "owner",
      repoName: "repo",
      issueishNumber: "42",
    });
  });

  it("keeps a comment draft and refuses its oversized request without materialization", async (t) => {
    const loaded = require("../../lib/views/actionable-review-view");
    const update = t.mock.fn();
    view = createViewModel(loaded.default || loaded, {
      originalContent: { id: "comment", body: "original" },
      contentUpdater: update,
      confirm: async () => 1,
    });
    const read = t.mock.method(view.buffer, "getText", () => {
      throw new Error("oversized comment read");
    });
    view.buffer.setText("x".repeat(65537));
    await view.onSubmitUpdate();
    await view.onCancel();
    assert.equal(update.mock.callCount(), 0);
    assert.equal(read.mock.callCount(), 0);
    assert.equal(view.buffer.getLength(), 65537);
  });

  it("preserves a newer draft when an older update fails", async () => {
    const loaded = require("../../lib/views/actionable-review-view");
    let reject;
    view = createViewModel(loaded.default || loaded, {
      originalContent: { id: "comment", body: "original" },
      contentUpdater: () =>
        new Promise((_resolve, failure) => {
          reject = failure;
        }),
    });
    view.buffer.setText("submitted");
    const pending = view.onSubmitUpdate();
    view.buffer.setText("newer draft");
    reject(new Error("failed"));
    await pending;
    assert.equal(view.buffer.getText(), "newer draft");
  });
});
