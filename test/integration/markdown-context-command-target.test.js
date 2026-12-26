/** @babel */
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { BareGithubDotcomMarkdown } = require("../../lib/views/github-dotcom-markdown");

describe("GitHub Markdown context command targets", () => {
  let view;
  const url = "https://github.com/owner/repository/issues/42";

  beforeEach((t) => {
    view = new BareGithubDotcomMarkdown({
      html: `<a class="issue-link" data-url="${url}" href="${url}"><strong>Issue</strong></a>`,
      openIssueishLinkInNewTab: t.mock.fn(),
      openLinkInBrowser: t.mock.fn(),
      switchToIssueish: t.mock.fn(),
    });
    globalThis.attachToDOM(view.element);
  });

  afterEach(async () => {
    await view.destroy();
  });

  it("opens the link containing the clicked child in a new tab", () => {
    lumine.commands.dispatch(
      view.element.querySelector("strong"),
      "github-panel:open-link-in-new-tab",
    );
    assert.deepEqual(
      view.props.openIssueishLinkInNewTab.mock.calls.map((call) => call.arguments),
      [[url]],
    );
  });

  it("opens the link containing the clicked child in the same tab", () => {
    lumine.commands.dispatch(
      view.element.querySelector("strong"),
      "github-panel:open-link-in-this-tab",
    );
    assert.deepEqual(
      view.props.switchToIssueish.mock.calls.map((call) => call.arguments),
      [["owner", "repository", 42]],
    );
  });

  it("opens the link containing the clicked child in the browser", () => {
    lumine.commands.dispatch(
      view.element.querySelector("strong"),
      "github-panel:open-link-in-browser",
    );
    assert.deepEqual(
      view.props.openLinkInBrowser.mock.calls.map((call) => call.arguments),
      [[url]],
    );
  });
});
