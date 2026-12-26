/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "path";

describe("editor comment styles", () => {
  it("tints comment lines without hiding selections underneath", () => {
    const stylesheet = lumine.themes.requireStylesheet(
      path.join(import.meta.dirname, "../..", "styles", "main.css"),
    );
    const editor = document.createElement("lumine-text-editor");
    editor.style.setProperty("--background-color-info", "rgb(40, 120, 200)");
    const line = document.createElement("div");
    line.className = "line github-panel-editorCommentHighlight";
    editor.appendChild(line);
    globalThis.attachToDOM(editor);

    try {
      const background = getComputedStyle(line).backgroundColor;
      const alpha = /[,/]\s*([\d.]+)\s*\)$/.exec(background);

      assert.notEqual(background, "rgba(0, 0, 0, 0)");
      assert.notEqual(alpha, null);
      assert.ok(Number(alpha[1]) > 0);
      assert.ok(Number(alpha[1]) < 1);
    } finally {
      editor.remove();
      stylesheet.dispose();
    }
  });
});
