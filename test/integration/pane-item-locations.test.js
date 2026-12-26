/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createViewModel } from "../../spec/helpers/etch.js";
import GitHubTabItem from "../../lib/items/github-tab-item.js";
import IssueishDetailItem from "../../lib/items/issueish-detail-item.js";
import ReviewsItem from "../../lib/items/reviews-item.js";
import PaneItemHost from "../../lib/items/pane-item-host.js";
import GithubPanelPackage from "../../lib/github-package.js";

describe("GitHub pane item locations", () => {
  it("keeps the main GitHub and review panels in the side docks", () => {
    for (const ItemType of [GitHubTabItem, ReviewsItem]) {
      assert.equal(ItemType.prototype.getDefaultLocation(), "right");
      assert.deepEqual(ItemType.prototype.getAllowedLocations(), ["right", "left"]);
    }
  });

  it("leaves issue and pull request details on the center-only fallback", () => {
    assert.equal(IssueishDetailItem.prototype.getDefaultLocation, undefined);
    assert.equal(IssueishDetailItem.prototype.getAllowedLocations, undefined);
  });

  it("serializes the hydrated GitHub panel with its stable URI", () => {
    const item = createViewModel(GitHubTabItem, {});
    const host = PaneItemHost.create("github", {
      uri: GitHubTabItem.buildURI(),
      serializeFallback: () => ({ deserializer: "GithubDockItem" }),
    });
    host.hydrate(item);

    assert.equal(item.getURI(), "lumine-github://dock-item/github");
    assert.deepEqual(host.serialize(), {
      deserializer: "GithubDockItem",
      uri: "lumine-github://dock-item/github",
    });
    host.destroy();
  });

  it("keeps deserialized review hosts in the same side docks as the real item", () => {
    const host = GithubPanelPackage.prototype.createReviewsStub.call(
      { controller: null },
      { uri: "lumine-github://reviews/github.com/owner/repo/1?workdir=" },
    );

    assert.equal(host.getDefaultLocation(), ReviewsItem.prototype.getDefaultLocation());
    assert.deepEqual(host.getAllowedLocations(), ReviewsItem.prototype.getAllowedLocations());
    host.destroy();
  });

  it("destroys a new Reviews host when the workspace declines to show it", (t) => {
    const uri = ReviewsItem.buildURI({
      host: "github.com",
      owner: "owner",
      repo: "repo",
      number: 1,
    });
    const workspace = {
      getPaneItemForURI: () => undefined,
      paneForItem: () => undefined,
      showDockItem: t.mock.fn(),
    };
    assert.equal(ReviewsItem.reveal(workspace, uri), undefined);
    const host = workspace.showDockItem.mock.calls.at(-1).arguments[0];
    assert.equal(host.getURI(), uri);
    assert.equal(host.isDestroyed(), true);
  });

  it("reveals the existing review by its exact URI", (t) => {
    const uri = ReviewsItem.buildURI({
      host: "github.com",
      owner: "owner",
      repo: "repo",
      number: 12,
      workdir: "dir/with spaces",
    });
    const host = { getURI: () => uri };
    const workspace = {
      getPaneItemForURI: t.mock.fn(
        ((value) => () => {
          return value;
        })(host),
      ),
      showDockItem: t.mock.fn(
        ((value) => () => {
          return value;
        })(host),
      ),
    };
    assert.equal(ReviewsItem.reveal(workspace, uri), host);
    assert.deepEqual(
      workspace.getPaneItemForURI.mock.calls.map((call) => call.arguments),
      [[uri]],
    );
    assert.deepEqual(
      workspace.showDockItem.mock.calls.map((call) => call.arguments),
      [[host]],
    );
  });

  it("provides serializable hosts for GitHub pane items", () => {
    const packageInstance = { controller: null };
    const factories = [
      [
        GithubPanelPackage.prototype.createGitHubPaneItem,
        { uri: "lumine-github://dock-item/github" },
        "GithubDockItem",
      ],
      [
        GithubPanelPackage.prototype.createIssueishPaneItem,
        { uri: "lumine-github://issueish/github.com/owner/repo/1?workdir=" },
        "IssueishDetailItem",
      ],
      [
        GithubPanelPackage.prototype.createReviewsPaneItem,
        { uri: "lumine-github://reviews/github.com/owner/repo/1?workdir=" },
        "ReviewsStub",
      ],
    ];

    for (const [factory, options, deserializer] of factories) {
      const host = factory.call(packageInstance, options);
      assert.equal(host.getHydrationState(), "pending");
      assert.equal(host.serialize().deserializer, deserializer);
      if (!host.canCopy()) {
        assert.equal(host.copy(), null);
      } else {
        const copy = host.copy();
        assert.notEqual(copy, host);
        assert.notEqual(copy.getElement(), host.getElement());
        assert.equal(copy.getURI(), host.getURI());
        assert.equal(copy.getHydrationState(), "pending");
        copy.destroy();
      }
      host.destroy();
    }
  });
});
