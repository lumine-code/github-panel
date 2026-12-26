const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const path = require("node:path");
const os = require("node:os");
const {
  capturePublishContext,
  publishDirectories,
  canPublishContext,
} = require("../../lib/publish-context");
const registerGlobalCommands = require("../../lib/bootstrap-commands");

describe("GitHub publication command context", () => {
  const root = path.join(os.tmpdir(), "github-publication-context");
  const treeTarget = { closest: (selector) => selector === ".tree-view" };

  it("copies the tree selection before lazy runtime loading can change it", async () => {
    const entries = [{ path: path.join(root, "chosen"), kind: "directory" }];
    const treeSelection = { getSelectionSnapshot: () => ({ entries }) };
    let commands;
    let captured;
    registerGlobalCommands(
      { add: (_selector, listeners) => (commands = listeners) },
      () => {
        entries[0].path = path.join(root, "later");
        return { openPublishFromContext: (context) => (captured = context) };
      },
      () => null,
      () => treeSelection,
    );
    commands["github-panel:publish-repository"].didDispatch({ target: treeTarget });
    assert.deepEqual(await publishDirectories(captured), [path.join(root, "chosen")]);
  });

  it("uses the center document path instead of a notebook's embedded editor or stale tree", async (t) => {
    const notebookPath = path.join(root, "notebooks", "analysis.ipynb");
    const event = {
      target: { closest: () => null },
      context: {
        documentItem: { getPath: () => notebookPath },
        fileEditor: { getPath: () => path.join(root, "wrong.py") },
      },
    };
    const selection = { getSelectionSnapshot: t.mock.fn() };
    const context = capturePublishContext(event, selection);
    event.context.documentItem = { getPath: () => path.join(root, "later.txt") };
    const stat = t.mock.fn(
      ((value) => () => {
        return Promise.resolve(value);
      })({ isDirectory: () => false }),
    );
    assert.deepEqual(await publishDirectories(context, stat), [path.dirname(notebookPath)]);
    assert.equal(selection.getSelectionSnapshot.mock.callCount(), 0);
  });

  it("keeps selected folders and collapses files sharing a containing directory", async () => {
    const context = capturePublishContext(
      { target: treeTarget },
      {
        getSelectionSnapshot: () => ({
          entries: [
            { path: path.join(root, "a", "one.txt"), kind: "file" },
            { path: path.join(root, "a", "two.txt"), kind: "file" },
            { path: path.join(root, "b"), kind: "directory" },
          ],
        }),
      },
    );
    assert.deepEqual(await publishDirectories(context), [
      path.join(root, "a"),
      path.join(root, "b"),
    ]);
  });

  it("uses the containing folder of a new document before its first save", async (t) => {
    const filePath = path.join(root, "new-project", "unsaved.py");
    const context = capturePublishContext({
      context: { documentItem: { getPath: () => filePath } },
    });
    const stat = t.mock.fn(
      ((value) => () => {
        return Promise.reject(value);
      })(Object.assign(new Error("Not saved yet"), { code: "ENOENT" })),
    );
    assert.deepEqual(await publishDirectories(context, stat), [path.dirname(filePath)]);
    assert.deepEqual(
      stat.mock.calls.map((call) => call.arguments),
      [[filePath]],
    );
  });

  it("preserves filesystem failures other than a missing new document", async () => {
    const context = { entries: [{ path: path.join(root, "denied.py"), kind: null }] };
    const failure = Object.assign(new Error("Access denied"), { code: "EACCES" });
    await assert.rejects(
      publishDirectories(context, () => Promise.reject(failure)),
      (
        (expected) => (error) =>
          isDeepStrictEqual(error, expected)
      )(failure),
    );
  });

  it("leaves a pathless or synthetic document for manual folder selection", async () => {
    for (const itemPath of [undefined, "lumine://settings"]) {
      const context = capturePublishContext({
        context: { documentItem: { getPath: () => itemPath } },
      });
      assert.deepEqual(await publishDirectories(context), []);
    }
    assert.deepEqual(
      await publishDirectories(capturePublishContext({ target: treeTarget }, null)),
      [],
    );
  });

  it("keeps availability synchronous and uses only cached refs for the explicit path", (t) => {
    const refs = { initialized: true, remotes: [{ fetchUrl: "github-remote" }] };
    const repositories = {
      getForPath: t.mock.fn(
        ((value) => () => {
          return value;
        })({ getRefsSnapshot: () => refs }),
      ),
    };
    const context = { entries: [{ path: path.join(root, "chosen.txt") }] };
    const parseRemote = () => ({ host: "github.com", namespace: "owner" });
    assert.equal(canPublishContext(context, repositories, parseRemote), false);
    assert.deepEqual(
      repositories.getForPath.mock.calls.map((call) => call.arguments),
      [[context.entries[0].path]],
    );
    refs.initialized = false;
    assert.equal(canPublishContext(context, repositories, parseRemote), true);
    assert.equal(canPublishContext({ entries: [] }, repositories, parseRemote), true);
  });
});
