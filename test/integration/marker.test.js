/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { h, flushViews, createViewHost } from "../../spec/helpers/etch.js";
import { Range } from "lumine";

const require = createRequire(import.meta.url);
describe("review markers", () => {
  let container, root, editor, Marker;

  beforeEach(async () => {
    const markerModule = require("../../lib/lumine/marker");
    Marker = markerModule.default || markerModule;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createViewHost(container);
    editor = await lumine.workspace.open();
    editor.setText("first\ncommented\nlast\n");
  });

  afterEach(async () => {
    await flushViews(async () => root.destroy());
    container.remove();
  });

  it("reports editor buffer ranges when an edit moves a comment marker", async () => {
    const changes = [];
    await flushViews(async () =>
      root.update(
        <Marker
          editor={editor}
          bufferRange={Range.fromObject([
            [1, 0],
            [1, 9],
          ])}
          onDidChange={(event) => changes.push(event)}
          exclusive={true}
          invalidate="surround"
        />,
      ),
    );

    editor.setTextInBufferRange(
      [
        [0, 0],
        [0, 0],
      ],
      "inserted\n",
    );

    assert.equal(changes.length, 1);
    assert.equal(changes[0].oldRange instanceof Range, true);
    assert.equal(changes[0].newRange instanceof Range, true);
    assert.partialDeepStrictEqual(changes[0].oldRange.start, { row: 1, column: 0 });
    assert.partialDeepStrictEqual(changes[0].newRange.start, { row: 2, column: 0 });
  });
});
