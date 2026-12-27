import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import RepositoryPool, { findIssueRepository } from "../../lib/repository-pool.js";

function coreRepository(t, directory, url) {
  const snapshot = {
    head: { name: "main", oid: null },
    branches: [],
    remotes: [{ name: "origin", fetchUrl: url }],
  };
  return {
    getWorkingDirectory: () => directory,
    isDestroyed: () => false,
    refreshStatusSnapshot: t.mock.fn(globalThis.mockResult.resolve({ initialized: true })),
    refreshRefsSnapshot: t.mock.fn(() => Promise.resolve(snapshot)),
    ensureRefsSnapshot: t.mock.fn(() => Promise.resolve(snapshot)),
    readRemotes: t.mock.fn(globalThis.mockResult.resolve(snapshot.remotes)),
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
      globalThis.mockResult.value([match, other]),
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
      globalThis.mockResult.value([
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
    const firstRead = Promise.withResolvers();
    first.readRemotes.mock.mockImplementation(() => firstRead.promise);
    t.mock.method(
      lumine.repositories,
      "getRepositories",
      globalThis.mockResult.value([first, second]),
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
      globalThis.mockResult.resolve(second.snapshot.remotes),
    );
    const updated = await pool.getMatchingContext("github.com", "owner", "second");
    assert.equal(updated.getRepository(), pool.getAbsentRepository());
    assert.equal(first.readRemotes.mock.callCount(), 2);
    assert.equal(second.readRemotes.mock.callCount(), 2);
  });

  it("drops a matching result that completes after the projection pool is cleared", async (t) => {
    const core = coreRepository(t, "/repository", "https://github.com/owner/repo.git");
    const read = Promise.withResolvers();
    core.readRemotes.mock.mockImplementation(() => read.promise);
    t.mock.method(lumine.repositories, "getRepositories", globalThis.mockResult.value([core]));
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const matching = pool.getMatchingContext("github.com", "owner", "repo");
    pool.clear();
    assert.equal(core.readRemotes.mock.calls.at(-1).arguments[0].signal.aborted, true);
    read.resolve(core.snapshot.remotes);
    const context = await matching;
    assert.equal(context.getRepository(), pool.getAbsentRepository());
    assert.equal(pool.contexts.size, 0);
  });

  it("stops the queued reads only after the last pane cancels discovery", async (t) => {
    const pending = Promise.withResolvers();
    const reads = [];
    const repositories = Array.from({ length: 100 }, () => ({
      readRemotes({ signal }) {
        reads.push(signal);
        return pending.promise;
      },
    }));
    const listing = t.mock.method(lumine.repositories, "getRepositories", () => repositories);
    const first = new AbortController();
    const second = new AbortController();
    const lookup = (signal) => pool.getMatchingContext("github.com", "owner", "repo", { signal });
    try {
      const a = lookup(first.signal);
      const b = lookup(second.signal);
      assert.equal(reads.length, 5);
      first.abort();
      assert.equal((await a).getRepository(), pool.getAbsentRepository());
      assert.ok(reads.every((signal) => !signal.aborted));
      second.abort();
      assert.equal((await b).getRepository(), pool.getAbsentRepository());
      assert.ok(reads.every((signal) => signal.aborted));
      pending.resolve([]);
      await globalThis.flushMicrotasks();
      assert.equal(reads.length, 5);
      assert.equal(pool.contexts.size, 0);
    } finally {
      // The global workspace reset also picks its default repository. Keep
      // these discovery-only doubles scoped to the requests under test.
      listing.mock.restore();
      first.abort();
      second.abort();
      pending.resolve([]);
    }
  });

  it("checks the registry again before accepting a result and never binds the retired core", async (t) => {
    const old = coreRepository(t, "/old", "git@github.com:owner/repo.git");
    const current = coreRepository(t, "/new", "git@github.com:owner/repo.git");
    const pending = Promise.withResolvers();
    old.readRemotes.mock.mockImplementation(() => pending.promise);
    let active = old;
    t.mock.method(lumine.repositories, "getRepositories", () => [active]);
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const matching = pool.getMatchingContext("github.com", "owner", "repo");
    active = current;
    pending.resolve(old.snapshot.remotes);
    assert.equal((await matching).getRepository().core, current);
    assert.equal(pool.contexts.has("/old"), false);
    assert.equal(current.readRemotes.mock.callCount(), 1);
  });

  it("shares replacement discovery with callers awaiting a stale registry", async (t) => {
    const old = coreRepository(t, "/old", "git@github.com:owner/repo.git");
    const current = coreRepository(t, "/new", "git@github.com:owner/repo.git");
    const pending = Promise.withResolvers();
    old.readRemotes.mock.mockImplementation(() => pending.promise);
    let active = old;
    t.mock.method(lumine.repositories, "getRepositories", () => [active]);
    t.mock.method(lumine.repositories, "getForPath", () => null);
    const matching = pool.getMatchingContext("github.com", "owner", "repo");
    active = current;
    const next = pool.getMatchingContext("github.com", "owner", "repo");
    assert.equal(old.readRemotes.mock.calls[0].arguments[0].signal.aborted, true);
    assert.equal((await next).getRepository().core, current);
    assert.equal((await matching).getRepository().core, current);
    pending.resolve(old.snapshot.remotes);
    await globalThis.flushMicrotasks();
    assert.equal(pool.contexts.has("/old"), false);
    assert.equal(current.readRemotes.mock.callCount(), 1);
  });

  it("discards a positive local check if its projection switched core repositories", async (t) => {
    const old = coreRepository(t, "/old", "git@github.com:owner/repo.git");
    const current = coreRepository(t, "/current", "git@github.com:elsewhere/repo.git");
    const matching = coreRepository(t, "/match", "git@github.com:owner/repo.git");
    const pending = Promise.withResolvers();
    old.readRemotes.mock.mockImplementation(() => pending.promise);
    t.mock.method(lumine.repositories, "getForPath", () => old);
    t.mock.method(lumine.repositories, "getRepositories", () => [current, matching]);
    const projection = pool.add("/old").getRepository();
    const controller = new AbortController();
    const result = findIssueRepository(
      projection,
      pool,
      "github.com",
      "owner",
      "repo",
      controller.signal,
    );
    assert.equal(old.readRemotes.mock.calls[0].arguments[0].signal, controller.signal);
    projection.setCore(current);
    pending.resolve(old.snapshot.remotes);
    assert.equal((await result).core, matching);
  });

  it("releases both acquired and late-acquired core leases when the pool is cleared", async (t) => {
    const core = coreRepository(t, "/repository", "https://github.com/owner/repo.git");
    const late = Promise.withResolvers();
    const disposeCurrent = t.mock.fn();
    const disposeLate = t.mock.fn();
    t.mock.method(lumine.repositories, "getForPath", () => core);
    t.mock.method(
      lumine.repositories,
      "add",
      globalThis.mockResult.sequence([
        Promise.resolve({ repository: core, dispose: disposeCurrent }),
        late.promise,
      ]),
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
