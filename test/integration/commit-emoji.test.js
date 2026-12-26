/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emojify } from "../../lib/commit-emoji.js";
import PrCommitView from "../../lib/views/pr-commit-view.js";
import { flushViews } from "../../spec/helpers/etch.js";

describe("GitHub Panel commit message emoji", () => {
  it("recognizes current GitHub names, signed aliases, and legacy names", () => {
    assert.equal(emojify(":melting_face: :+1: :-1: :partying: :palms_up:"), "🫠 👍 👎 🥳 🤲");
  });

  it("keeps historical meanings for existing commit messages", () => {
    assert.equal(emojify(":beetle: :cricket: :email: :grasshopper:"), "🐞 🏏 ✉️ 🦗");
  });

  it("leaves unknown names, inherited object properties, and plain text intact", () => {
    const text = "Keep :not_an_emoji: :constructor: :toString: :__proto__: and 🧪";
    assert.equal(emojify(text), text);
  });

  it("renders shortcodes in the pull request commit title and body as text", async () => {
    const view = new PrCommitView({
      item: {
        messageHeadline: "Ship it :melting_face:",
        messageBody: "Keep :partying: with <em>plain text</em>",
        shortSha: "abc123",
        url: "https://github.com/example/example/commit/abc123",
        committer: { name: "Example author", date: "2026-01-01" },
      },
    });
    try {
      assert.equal(
        view.element.querySelector(".github-panel-PrCommitView-messageHeadline").textContent,
        "Ship it 🫠",
      );
      await flushViews(() => view.toggleShowCommitMessageBody());
      const body = view.element.querySelector(".github-panel-PrCommitView-moreText");
      assert.equal(body.textContent, "Keep 🥳 with <em>plain text</em>");
      assert.equal(body.querySelector("em"), null);
    } finally {
      await view.destroy();
    }
  });
});
