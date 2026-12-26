/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
// Ported from pulsar-edit/github test/models/remote-set.test.js.
import RemoteSet from "../../lib/models/remote-set.js";
import Remote from "../../lib/models/remote.js";

describe("RemoteSet", () => {
  const remotes = [
    new Remote("origin", "git@github.com:origin/repo.git"),
    new Remote("upstream", "git@github.com:upstream/repo.git"),
  ];

  it("creates an empty set", () => {
    const set = new RemoteSet();
    assert.equal(set.isEmpty(), true);
    assert.equal(set.size(), 0);
  });

  it("creates a set containing one or more Remotes", () => {
    const set = new RemoteSet(remotes);
    assert.equal(set.isEmpty(), false);
    assert.equal(set.size(), 2);
  });

  it("retrieves a Remote from the set by name", () => {
    const set = new RemoteSet(remotes);
    const remote = set.withName("upstream");
    assert.equal(remote, remotes[1]);
  });

  it("returns a nullRemote for unknown remote names", () => {
    const set = new RemoteSet(remotes);
    const remote = set.withName("unknown");
    assert.equal(remote.isPresent(), false);
  });

  it("iterates over the Remotes", () => {
    const set = new RemoteSet(remotes);
    assert.deepEqual(Array.from(set), remotes);
  });

  it("filters remotes by a predicate", () => {
    const set0 = new RemoteSet(remotes);
    const set1 = set0.filter((remote) => remote.getName() === "upstream");

    assert.notEqual(set0, set1);
    assert.equal(set1.withName("upstream").isPresent(), true);
    assert.equal(set1.withName("origin1").isPresent(), false);
  });

  it("identifies all remotes that correspond to a GitHub repository", () => {
    const set = new RemoteSet([
      new Remote("no0", "git@github.com:aaa/bbb.git"),
      new Remote("yes1", "git@github.com:xxx/yyy.git"),
      new Remote("yes2", "https://github.com/xxx/yyy.git"),
      new Remote("no3", "git@github.com:aaa/yyy.git"),
      new Remote("no4", "git@elsewhere.com:nnn/qqq.git"),
    ]);

    const chosen = set.matchingGitHubRepository("xxx", "yyy");
    assert.deepEqual(chosen.map((remote) => remote.getName()).sort(), ["yes1", "yes2"]);

    assert.equal(set.matchingGitHubRepository("no", "no").length, 0);
  });

  describe("the most-used protocol", () => {
    it("defaults to the first option if no remotes are present", () => {
      assert.equal(new RemoteSet().mostUsedProtocol(["https", "ssh"]), "https");
      assert.equal(new RemoteSet().mostUsedProtocol(["ssh", "https"]), "ssh");
    });

    it("returns the most frequently occurring protocol", () => {
      const set = new RemoteSet([
        new Remote("one", "https://github.com/aaa/bbb.git"),
        new Remote("two", "https://github.com/aaa/ccc.git"),
        new Remote("four", "git@github.com:aaa/bbb.git"),
        new Remote("five", "git@github.com:ddd/zzz.git"),
        new Remote("six", "ssh://git@github.com/aaa/bbb.git"),
      ]);
      assert.equal(set.mostUsedProtocol(["https", "ssh"]), "ssh");
    });

    it("ignores protocols not in the provided set", () => {
      const set = new RemoteSet([
        new Remote("one", "http://github.com/aaa/bbb.git"),
        new Remote("two", "http://github.com/aaa/ccc.git"),
        new Remote("three", "git@github.com:aaa/bbb.git"),
        new Remote("four", "git://github.com:aaa/bbb.git"),
        new Remote("five", "git://github.com:ccc/ddd.git"),
      ]);
      assert.equal(set.mostUsedProtocol(["https", "ssh"]), "ssh");
    });
  });
});
