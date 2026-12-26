/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import RepositoryPool from "../../lib/repository-pool.js";

function deferred() {
  let resolve;
  const promise = new Promise((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function coreRepository(t, directory, url) {
  const snapshot = {
    head: { name: "main", oid: null },
    branches: [],
    remotes: [{ name: "origin", fetchUrl: url }],
  };
  return {
    getWorkingDirectory: () => directory,
    isDestroyed: () => false,
    refreshStatusSnapshot: t.mock.fn(
      ((value) => () => {
        return Promise.resolve(value);
      })({ initialized: true }),
    ),
    refreshRefsSnapshot: t.mock.fn(
      ((value) => () => {
        return Promise.resolve(value);
      })(snapshot),
    ),
    ensureRefsSnapshot: t.mock.fn(
      ((value) => () => {
        return Promise.resolve(value);
      })(snapshot),
    ),
    readRemotes: t.mock.fn(
      ((value) => () => {
        return Promise.resolve(value);
      })(snapshot.remotes),
    ),
    snapshot,
  };
}

describe("GitHub core repository projections", () => {
  let pool;
  beforeEach(() => {
    pool = new RepositoryPool();
  });
  afterEach(() => pool.clear());

  it("selects a unique matching core repository while ignoring different hosts", async (t) => {
    const match = coreRepository(t, "/matching", "git@github.com:owner/repo.git");
    const other = coreRepository(t, "/elsewhere", "https://gitlab.com/owner/repo.git");
    t.mock.method(
      lumine.repositories,
      "getRepositories",
      ((value) => () => {
        return value;
      })([match, other]),
    );
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const context = await pool.getMatchingContext("github.com", "owner", "repo");
    assert.equal(context.getRepository().core, match);
    assert.equal(pool.contexts.size, 1);
    for (const repository of [match, other]) {
      assert.equal(repository.readRemotes.mock.callCount(), 1);
      assert.equal(repository.refreshRefsSnapshot.mock.callCount(), 0);
      assert.equal(repository.ensureRefsSnapshot.mock.callCount(), 0);
    }
  });

  it("returns an absent projection when several repositories match the remote", async (t) => {
    t.mock.method(
      lumine.repositories,
      "getRepositories",
      ((value) => () => {
        return value;
      })([
        coreRepository(t, "/first", "https://github.com/owner/repo.git"),
        coreRepository(t, "/second", "git@github.com:owner/repo.git"),
      ]),
    );
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const context = await pool.getMatchingContext("github.com", "owner", "repo");
    assert.equal(context.getRepository(), pool.getAbsentRepository());
  });

  it("shares concurrent lookups and observes external changes at the next lookup", async (t) => {
    const first = coreRepository(t, "/first", "https://github.com/owner/first.git");
    const second = coreRepository(t, "/second", "git@github.com:owner/second.git");
    const firstRead = deferred();
    first.readRemotes.mock.mockImplementation(() => firstRead.promise);
    t.mock.method(
      lumine.repositories,
      "getRepositories",
      ((value) => () => {
        return value;
      })([first, second]),
    );
    t.mock.method(lumine.repositories, "getForPath", () => null);

    const firstMatch = pool.getMatchingContext("github.com", "owner", "first");
    const secondMatch = pool.getMatchingContext("GITHUB.COM", "owner", "second");
    assert.equal(first.readRemotes.mock.callCount(), 1);
    assert.equal(second.readRemotes.mock.callCount(), 1);
    firstRead.resolve(first.snapshot.remotes);
    assert.equal((await firstMatch).getRepository().core, first);
    assert.equal((await secondMatch).getRepository().core, second);

    first.readRemotes.mock.mockImplementation(
      ((value) => () => {
        return Promise.resolve(value);
      })(second.snapshot.remotes),
    );
    const updated = await pool.getMatchingContext("github.com", "owner", "second");
    assert.equal(updated.getRepository(), pool.getAbsentRepository());
    assert.equal(first.readRemotes.mock.callCount(), 2);
    assert.equal(second.readRemotes.mock.callCount(), 2);
  });

  it("drops a matching result that completes after the projection pool is cleared", async (t) => {
    const core = coreRepository(t, "/repository", "https://github.com/owner/repo.git");
    const read = deferred();
    core.readRemotes.mock.mockImplementation(() => read.promise);
    t.mock.method(
      lumine.repositories,
      "getRepositories",
      ((value) => () => {
        return value;
      })([core]),
    );
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const matching = pool.getMatchingContext("github.com", "owner", "repo");
    pool.clear();
    assert.equal(core.readRemotes.mock.calls.at(-1).arguments[0].signal.aborted, true);
    read.resolve(core.snapshot.remotes);
    const context = await matching;
    assert.equal(context.getRepository(), pool.getAbsentRepository());
    assert.ok(pool.contexts.size === 0);
  });

  it("releases both acquired and late-acquired core leases when the pool is cleared", async (t) => {
    const core = coreRepository(t, "/repository", "https://github.com/owner/repo.git");
    const late = deferred();
    const disposeCurrent = t.mock.fn();
    const disposeLate = t.mock.fn();
    t.mock.method(
      lumine.repositories,
      "getForPath",
      ((value) => () => {
        return value;
      })(core),
    );
    t.mock.method(
      lumine.repositories,
      "add",
      (
        (values) => () =>
          values.shift()
      )([Promise.resolve({ repository: core, dispose: disposeCurrent }), late.promise]),
    );
    const current = pool.retain("/repository");
    await current.ready;
    const pending = pool.retain("/late-repository");
    pool.clear();
    assert.equal(disposeCurrent.mock.callCount(), 1);
    late.resolve({ repository: core, dispose: disposeLate });
    await pending.ready;
    assert.equal(disposeLate.mock.callCount(), 1);
    current.dispose();
    pending.dispose();
    assert.equal(disposeCurrent.mock.callCount(), 1);
    assert.equal(disposeLate.mock.callCount(), 1);
  });
});
