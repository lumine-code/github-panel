/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "path";
import os from "os";
import { createViewModel } from "../../spec/helpers/etch.js";

const require = createRequire(import.meta.url);
describe("GitHub create dialog protocol ownership", () => {
  let controller, request, config, packageMetadata;

  beforeEach((t) => {
    packageMetadata = lumine.packages.loadPackage("github-panel").metadata;
    config = lumine.config;
    request = {
      getParams: () => ({ localDir: path.join(os.tmpdir(), "github-protocol-fixture") }),
      accept: t.mock.fn(async () => undefined),
    };
    const loaded = require("../../lib/controllers/create-dialog-controller");
    controller = createViewModel(loaded.default || loaded, {
      config,
      request,
      user: { id: "owner" },
    });
  });

  afterEach(() => {
    controller.destroy();
    for (const buffer of [controller.repoName, controller.localPath, controller.sourceRemoteName]) {
      if (!buffer.isDestroyed()) buffer.destroy();
    }
  });

  it("declares and defaults the forge protocol independently of the Git panel", async () => {
    const setting = packageMetadata.configSchema.remoteFetchProtocol;
    assert.equal(setting.default, "https");
    assert.deepEqual(setting.enum, ["https", "ssh"]);
    config.set("git-panel.remoteFetchProtocol", "ssh");
    assert.equal(controller.state.selectedProtocol, "https");
    await controller.accept();
    assert.equal(request.accept.mock.calls.at(-1).arguments[0].protocol, "https");
  });

  it("preserves an oversized repository draft without reading or submitting it and recovers", async (t) => {
    const { TextBuffer } = require("lumine");
    let source = TextBuffer.createTextSnapshot("x".repeat(32768));
    for (let index = 0; index < 15; index++)
      source = source.replace(source.length, source.length, source);
    const originalGetText = controller.repoName.getText;
    const read = t.mock.method(controller.repoName, "getText", () => {
      throw new Error("oversized draft read");
    });
    controller.repoName.setText(source);
    assert.equal(controller.repoName.getTextSnapshot().equals(source), true);
    assert.equal(controller.acceptIsEnabled(), false);
    assert.ok(controller.inputError().message.includes("Repository name"));
    await controller.accept();
    assert.equal(read.mock.callCount(), 0);
    assert.equal(request.accept.mock.callCount(), 0);
    read.mock.mockImplementation(originalGetText);
    controller.repoName.setText("valid-repository");
    assert.equal(controller.inputError(), null);
    assert.equal(controller.acceptIsEnabled(), true);
  });

  it("saves a selected protocol only in the GitHub package and passes it to publishing", async (t) => {
    config.set("git-panel.remoteFetchProtocol", "https");
    const set = t.mock.method(config, "set");
    await controller.didChangeProtocol("ssh");
    assert.equal(config.get("github-panel.remoteFetchProtocol"), "ssh");
    assert.equal(config.get("git-panel.remoteFetchProtocol"), "https");
    assert.deepEqual(
      set.mock.calls.map((call) => call.arguments).map(([key]) => key),
      ["github-panel.remoteFetchProtocol"],
    );
    await controller.accept();
    assert.equal(request.accept.mock.calls.at(-1).arguments[0].protocol, "ssh");
  });

  it("observes its own setting and removes that edge when the dialog closes", async (t) => {
    config.set("github-panel.remoteFetchProtocol", "ssh");
    await globalThis.flushMicrotasks();
    assert.equal(controller.state.selectedProtocol, "ssh");
    controller.destroy();
    const update = t.mock.method(controller, "updateState");
    config.set("github-panel.remoteFetchProtocol", "https");
    await globalThis.flushMicrotasks();
    assert.equal(update.mock.callCount(), 0);
  });
});
