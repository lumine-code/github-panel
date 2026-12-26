/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import {
  autobind,
  extractProps,
  unusedProps,
  toNativePathSep,
  toSentence,
  pushAtKey,
  renderMarkdown,
} from "../../lib/helpers.js";

describe("helpers", () => {
  describe("autobind", () => {
    it("binds the named methods to the instance", () => {
      const obj = {
        value: 42,
        getValue() {
          return this.value;
        },
      };
      autobind(obj, "getValue");

      const detached = obj.getValue;
      assert.equal(detached(), 42);
    });

    it("throws when a named method is not a function", () => {
      assert.throws(
        () => autobind({ notAMethod: 1 }, "notAMethod"),
        (error) => error instanceof Error && /Unable to autobind/.test(error.message),
      );
    });
  });

  describe("extractProps", () => {
    it("keeps only the props named in the type map", () => {
      const props = { zero: 0, one: 1, two: 2, extra: 3 };
      assert.deepEqual(extractProps(props, { zero: true, one: true, two: true }), {
        zero: 0,
        one: 1,
        two: 2,
      });
    });

    it("skips undefined props and renames through the name map", () => {
      const props = { a: 1, c: undefined };
      assert.deepEqual(extractProps(props, { a: true, c: true }, { a: "alpha" }), { alpha: 1 });
    });
  });

  describe("unusedProps", () => {
    it("returns the props not named in the type map", () => {
      const props = { known: 1, alsoKnown: 2, unknown: 3 };
      assert.deepEqual(unusedProps(props, { known: true, alsoKnown: true }), { unknown: 3 });
    });
  });

  describe("toNativePathSep", () => {
    it("converts forward slashes to the platform separator", () => {
      assert.equal(toNativePathSep("a/b/c"), ["a", "b", "c"].join(path.sep));
    });
  });

  describe("toSentence", () => {
    it("renders lists with an Oxford comma", () => {
      assert.equal(toSentence(["toast"]), "toast");
      assert.equal(toSentence(["toast", "eggs"]), "toast and eggs");
      assert.equal(toSentence(["toast", "eggs", "cheese"]), "toast, eggs, and cheese");
      assert.equal(toSentence(["a", "b", "c", "d"]), "a, b, c, and d");
    });
  });

  describe("pushAtKey", () => {
    it("appends to an array stored at the key, creating it when absent", () => {
      const map = new Map();
      pushAtKey(map, "k", 1);
      pushAtKey(map, "k", 2);
      pushAtKey(map, "other", 3);

      assert.deepEqual(map.get("k"), [1, 2]);
      assert.deepEqual(map.get("other"), [3]);
    });
  });

  // marked and dompurify are both ESM-only, so these also prove the editor
  // still reaches them through a plain require().
  describe("renderMarkdown", () => {
    it("renders GitHub markdown to HTML", () => {
      assert.ok(
        renderMarkdown("**bold** and `code`").includes(
          "<strong>bold</strong> and <code>code</code>",
        ),
      );
    });

    it("strips scripts and event handlers", () => {
      const html = renderMarkdown('<script>alert(1)</script><img src="x" onerror="alert(2)">');

      assert.ok(!html.includes("<script>"));
      assert.ok(!html.includes("onerror"));
    });

    it("swallows malformed markdown instead of throwing", () => {
      assert.doesNotThrow(() => renderMarkdown("[unclosed]("));
    });
  });
});
