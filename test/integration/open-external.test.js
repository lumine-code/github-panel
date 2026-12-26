/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

import openExternal from "../../lib/open-external.js";

describe("openExternal", () => {
  it("uses the constrained Lumine shell service", async (t) => {
    t.mock.method(lumine.shell, "openExternal", async () => {});

    assert.equal(await openExternal("https://github.com/lumine-code/lumine"), true);
    assert.ok(
      lumine.shell.openExternal.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, ["https://github.com/lumine-code/lumine"]),
      ),
    );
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
    assert.ok(
      ((calls, expected) => calls.some((call) => isDeepStrictEqual(call.arguments, expected)))(
        lumine.notifications.addWarning.mock.calls,
        ["Unable to open the GitHub link.", { detail: error.message, dismissable: true }],
      ),
    );
  });
});
