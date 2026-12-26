const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const registerGlobalCommands = require("../../lib/bootstrap-commands");

describe("GitHub command availability without local repositories", () => {
  let commands, cached, loadRuntime;
  beforeEach((t) => {
    cached = null;
    loadRuntime = t.mock.fn();
    registerGlobalCommands(
      {
        add(_selector, entries) {
          commands = entries;
        },
      },
      loadRuntime,
      () => cached,
    );
  });

  it("keeps browsing and setup entry points independent of local Git", () => {
    assert.equal(commands["github-panel:toggle"].isAvailable, undefined);
    assert.equal(commands["github-panel:open-issue-or-pull-request"].isAvailable, undefined);
    assert.equal(commands["github-panel:create-repository"].isAvailable({}), true);
    assert.equal(commands["github-panel:publish-repository"].isAvailable({}), true);
    assert.equal(loadRuntime.mock.callCount(), 0);
  });

  it("checks known credential presence without opening the keychain or cold runtime", (t) => {
    cached = {
      loginModel: { hasCredential: t.mock.fn(() => false) },
    };
    assert.equal(commands["github-panel:logout"].isAvailable({}), false);
    assert.equal(commands["github-panel:publish-repository"].isAvailable({}), false);
    cached.loginModel.hasCredential.mock.mockImplementation(() => true);
    assert.equal(commands["github-panel:logout"].isAvailable({}), true);
    assert.equal(loadRuntime.mock.callCount(), 0);
  });
});
