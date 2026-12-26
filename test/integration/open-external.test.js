/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import openExternal from "../../lib/open-external.js";

describe("openExternal", () => {
  it("uses the constrained Lumine shell service", async (t) => {
    t.mock.method(lumine.shell, "openExternal", async () => {});

    assert.equal(await openExternal("https://github.com/lumine-code/lumine"), true);
    globalThis.assertCalledWith(lumine.shell.openExternal, "https://github.com/lumine-code/lumine");
  });

  it("reports rejected GitHub links without leaking a promise rejection", async (t) => {
    const error = new Error("unsupported protocol");
    t.mock.method(
      lumine.shell,
      "openExternal",
      ((value) => () => {
        return Promise.reject(value);
      })(error),
    );
    t.mock.method(lumine.notifications, "addWarning", () => {});

    assert.equal(await openExternal("error: bad response"), false);
    globalThis.assertCalledWith(
      lumine.notifications.addWarning,
      "Unable to open the GitHub link.",
      { detail: error.message, dismissable: true },
    );
  });
});
