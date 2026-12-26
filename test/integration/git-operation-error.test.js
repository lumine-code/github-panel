/** @babel */
import { describe, beforeEach, it } from "node:test";
import assert from "node:assert/strict";
import { reportGitOperationError } from "../../lib/git-operation-error.js";

describe("Git operation error notifications", () => {
  beforeEach((t) => {
    t.mock.method(lumine.notifications, "addWarning", () => {});
    t.mock.method(lumine.notifications, "addError", () => {});
  });

  it("keeps the operation context when a command could not start", () => {
    const detail = String.raw`Cannot run Git in C:\data\[project]\_worktree_`;
    reportGitOperationError({ outcome: "not-started", message: detail }, "Unable to pull");
    assert.deepEqual(
      lumine.notifications.addWarning.mock.calls.map((call) => call.arguments),
      [
        [
          "Unable to pull",
          {
            detail,
            dismissable: true,
          },
        ],
      ],
    );
    assert.equal(lumine.notifications.addError.mock.callCount(), 0);
  });

  it("preserves process diagnostics for a failed operation", () => {
    reportGitOperationError(
      { message: "exit 1", stderr: "<b>literal stderr</b>" },
      "Unable to push",
    );
    assert.deepEqual(
      lumine.notifications.addError.mock.calls.map((call) => call.arguments),
      [
        [
          "Unable to push",
          {
            detail: "<b>literal stderr</b>",
            dismissable: true,
          },
        ],
      ],
    );
  });

  it("keeps a user cancellation silent", () => {
    reportGitOperationError({ code: "ERR_GIT_OPERATION_CANCELLED" }, "Unable to pull");
    assert.equal(lumine.notifications.addWarning.mock.callCount(), 0);
    assert.equal(lumine.notifications.addError.mock.callCount(), 0);
  });
});
