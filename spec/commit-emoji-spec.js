/** @babel */
import { emojify } from "../lib/commit-emoji.js";
import PrCommitView from "../lib/views/pr-commit-view.js";
import { flushViews } from "./helpers/etch.js";

describe("GitHub Panel commit message emoji", () => {
  it("recognizes current GitHub names, signed aliases, and legacy names", () => {
    expect(emojify(":melting_face: :+1: :-1: :partying: :palms_up:")).toBe("🫠 👍 👎 🥳 🤲");
  });

  it("keeps historical meanings for existing commit messages", () => {
    expect(emojify(":beetle: :cricket: :email: :grasshopper:")).toBe("🐞 🏏 ✉️ 🦗");
  });

  it("leaves unknown names, inherited object properties, and plain text intact", () => {
    const text = "Keep :not_an_emoji: :constructor: :toString: :__proto__: and 🧪";
    expect(emojify(text)).toBe(text);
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
      expect(
        view.element.querySelector(".github-panel-PrCommitView-messageHeadline").textContent,
      ).toBe("Ship it 🫠");
      await flushViews(() => view.toggleShowCommitMessageBody());
      const body = view.element.querySelector(".github-panel-PrCommitView-moreText");
      expect(body.textContent).toBe("Keep 🥳 with <em>plain text</em>");
      expect(body.querySelector("em")).toBeNull();
    } finally {
      await view.destroy();
    }
  });
});
