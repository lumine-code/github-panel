/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
// Ported from pulsar-edit/github test/models/search.test.js.
import Remote, { nullRemote } from "../../lib/models/remote.js";
import Search from "../../lib/models/search.js";

describe("Search", () => {
  const origin = new Remote("origin", "git@github.com:example/project.git");

  it("generates a dotcom URL", () => {
    const s = new Search("foo", "repo:smashwilson/remote-repo type:pr something with spaces");
    assert.equal(
      s.getWebURL(origin),
      "https://github.com/search?q=repo%3Asmashwilson%2Fremote-repo%20type%3Apr%20something%20with%20spaces",
    );
  });

  it("throws an error when attempting to generate a dotcom URL from a non-dotcom remote", () => {
    const nonDotCom = new Remote("elsewhere", "git://git.gnupg.org/gnupg.git");

    const s = new Search("zzz", "type:pr is:open");
    assert.throws(
      () => s.getWebURL(nonDotCom),
      (error) => error instanceof Error && /non-GitHub remote/.test(error.message),
    );
  });

  describe("when scoped to a remote", () => {
    it("is a null search when the remote is not present", () => {
      const s = Search.inRemote(nullRemote, "name", "query");
      assert.equal(s.isNull(), true);
      assert.equal(s.getName(), "name");
    });

    it("prepends a repo: criteria to the search query", () => {
      const s = Search.inRemote(origin, "name", "query");
      assert.equal(s.isNull(), false);
      assert.equal(s.getName(), "name");
      assert.equal(s.createQuery(), "repo:example/project query");
    });

    it("uses a default empty list tile", () => {
      assert.equal(Search.inRemote(origin, "name", "query").showCreateOnEmpty(), false);
    });
  });
});
