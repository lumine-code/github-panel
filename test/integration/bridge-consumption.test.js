/** @babel */
import { describe, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { createRequire } from "node:module";
import { setDiffService, getDiffService } from "../../lib/diff-service.js";
import GithubPackage from "../../lib/github-package.js";

const require = createRequire(import.meta.url);
describe("github-panel diff service consumption", () => {
  afterEach(() => setDiffService(null));

  it("holds and returns the consumed diff service", () => {
    assert.equal(getDiffService(), null);
    const bridge = { marker: true };
    setDiffService(bridge);
    assert.equal(getDiffService(), bridge);
    setDiffService(null);
    assert.equal(getDiffService(), null);
  });

  it("registers cold global commands without waiting for the view root", async (t) => {
    let commands;
    const packageInstance = {
      commands: {
        add: t.mock.fn((_selector, entries) => {
          commands = entries;
          return { dispose() {} };
        }),
      },
      subscriptions: { add: t.mock.fn() },
      githubTabTracker: {
        toggle: t.mock.fn(),
        toggleFocus: t.mock.fn(),
      },
      ensureRootController: t.mock.fn(async () => {}),
      invokeRootController: t.mock.fn(async () => {}),
    };

    GithubPackage.prototype.registerGlobalCommands.call(packageInstance);
    await commands["github-panel:toggle-focus"]();
    await commands["github-panel:create-repository"].didDispatch();

    assert.ok(packageInstance.githubTabTracker.toggleFocus.mock.callCount() > 0);
    assert.equal(
      commands["github-panel:create-repository"].description,
      "Create a repository on GitHub and clone it to a new local folder.",
    );
    assert.ok(
      packageInstance.invokeRootController.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, ["openCreateDialog"]),
      ),
    );
  });

  it("loads every rewired module without reaching into git-panel internals", () => {
    // These modules previously used requireFromGitPanel/getGitPanel; importing
    // them verifies their new sources (the diff service holder, `lumine`'s GitError, the
    // local patch-preview view) all resolve.
    const modules = [
      "../../lib/diff-service",
      "../../lib/github-package",
      "../../lib/views/patch-preview-view",
      "../../lib/controllers/github-tab-header-controller",
      "../../lib/controllers/pr-checkout-controller",
      "../../lib/containers/pr-patch-container",
      "../../lib/containers/pr-changed-files-container",
      "../../lib/items/reviews-item",
      "../../lib/items/issueish-detail-item",
    ];
    for (const modulePath of modules) {
      assert.doesNotThrow(() => require(modulePath));
    }
  });
});
