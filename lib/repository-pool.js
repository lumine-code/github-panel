/** @babel */
import { Emitter } from "lumine";
import { mapDiscovery, waitForSignal } from "./discovery.js";
import LocalRepository from "./local-repository.js";
import Remote from "./models/remote.js";

function remoteKey(host, owner, repo) {
  return `${host.toLowerCase()}\0${owner}\0${repo}`;
}

function sameRepositories(left, right) {
  return left.length === right.length && left.every((repository, i) => repository === right[i]);
}

// Keep a matching local checkout even when the same remote has several
// clones. An obsolete local check must not start a workspace-wide search.
export async function findIssueRepository(current, pool, host, owner, repo, signal) {
  const core = current.core;
  try {
    const matches = await waitForSignal(
      current.hasGitHubRemote(host, owner, repo, { signal }),
      signal,
    );
    if (signal.aborted) return null;
    if (matches && core === current.core && !core?.isDestroyed?.()) return current;
    const context = await pool.getMatchingContext(host, owner, repo, { signal });
    return signal.aborted ? null : context.getRepository();
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
}

export default class RepositoryPool {
  constructor() {
    this.contexts = new Map();
    this.leases = new Set();
    this.emitter = new Emitter();
    this.absent = new LocalRepository();
    this.remoteScan = null;
    this.disposed = false;
  }
  getAbsentRepository() {
    return this.absent;
  }
  add(directory) {
    if (this.disposed) return { getRepository: () => this.absent };
    if (!directory) return { getRepository: () => this.absent };
    let context = this.contexts.get(directory);
    if (!context) {
      const projection = new LocalRepository(directory, lumine.repositories.getForPath(directory));
      context = { getRepository: () => projection };
      this.contexts.set(directory, context);
    }
    return context;
  }
  retain(directory) {
    if (this.disposed) return { context: this.add(null), ready: Promise.resolve(), dispose() {} };
    const context = this.add(directory);
    const projection = context.getRepository();
    let released = false;
    let coreLease = null;
    const edge = {
      context,
      ready: null,
      dispose: () => {
        if (released) return;
        released = true;
        this.leases.delete(edge);
        coreLease?.dispose();
      },
    };
    this.leases.add(edge);
    projection.loading = true;
    const ready = lumine.repositories
      .add(directory, { persist: false })
      .then(async (lease) => {
        if (released || this.disposed) {
          lease?.dispose();
          return;
        }
        coreLease = lease;
        projection.setCore(lease?.repository || null);
        if (lease)
          await Promise.all([
            lease.repository.refreshStatusSnapshot(),
            lease.repository.refreshRefsSnapshot(),
          ]);
        if (!released && !this.disposed) this.emitter.emit("did-change-contexts");
      })
      .catch((error) => {
        if (released || this.disposed) return;
        if (!released && !this.disposed) projection.setCore(null);
        throw error;
      });
    ready.catch(() => {});
    edge.ready = ready;
    return edge;
  }
  onDidChangePoolContexts(callback) {
    return this.emitter.on("did-change-contexts", callback);
  }
  startScan(repositories) {
    this.remoteScan?.controller.abort();
    const controller = new AbortController();
    const scan = { repositories, controller, readers: 0 };
    this.remoteScan = scan;
    // Share in-flight reads only. The next navigation must notice edits to
    // remote configuration even outside a watched project.
    scan.ready = this.indexRemotes(repositories, controller.signal).finally(() => {
      if (this.remoteScan === scan) this.remoteScan = null;
    });
    return scan;
  }

  async getMatchingContext(host, owner, repo, { signal } = {}) {
    let index;
    while (!this.disposed && !signal?.aborted) {
      const repositories = lumine.repositories.getRepositories();
      const scan =
        this.remoteScan && sameRepositories(repositories, this.remoteScan.repositories)
          ? this.remoteScan
          : this.startScan(repositories);
      scan.readers++;
      try {
        index = await waitForSignal(scan.ready, signal);
      } catch (error) {
        if (signal?.aborted || this.disposed) return this.add(null);
        if (scan.controller.signal.aborted) continue;
        throw error;
      } finally {
        if (--scan.readers === 0 && this.remoteScan === scan) {
          this.remoteScan = null;
          scan.controller.abort();
        }
      }
      // A repository can disappear or acquire a second clone while its
      // remotes are loading. Never bind the old projection in that case.
      if (this.disposed || signal?.aborted) return this.add(null);
      if (sameRepositories(repositories, lumine.repositories.getRepositories())) break;
    }
    if (this.disposed || signal?.aborted) return this.add(null);
    const matches = Array.from(index.get(remoteKey(host, owner, repo)) || []).filter(
      (repository) => !repository.isDestroyed(),
    );
    if (matches.length !== 1) return this.add(null);
    const [repository] = matches;
    const directory = repository.getWorkingDirectory();
    if (!directory) return this.add(null);
    const context = this.add(directory);
    context.getRepository().setCore(repository);
    return context;
  }

  async indexRemotes(repositories, signal) {
    const index = new Map();
    await mapDiscovery(
      repositories,
      async (repository) => {
        let remotes;
        try {
          remotes = await repository.readRemotes({ signal });
        } catch (error) {
          if (
            signal.aborted ||
            [
              "ERR_GIT_REPOSITORY_UNAVAILABLE",
              "ERR_GIT_REPOSITORY_DESTROYED",
              "ERR_GIT_WORKING_DIRECTORY_NOT_FOUND",
            ].includes(error.code)
          )
            return;
          throw error;
        }
        if (signal.aborted) return;
        for (const { name, fetchUrl, pushUrl } of remotes) {
          const remote = new Remote(name, fetchUrl || pushUrl);
          if (!remote.isGithubRepo()) continue;
          const key = remoteKey(remote.getDomain(), remote.getOwner(), remote.getRepo());
          let matches = index.get(key);
          if (!matches) index.set(key, (matches = new Set()));
          matches.add(repository);
        }
      },
      signal,
    );
    return index;
  }
  clear() {
    if (this.disposed) return;
    this.disposed = true;
    this.remoteScan?.controller.abort();
    this.remoteScan = null;
    for (const lease of this.leases) lease.dispose();
    for (const context of this.contexts.values()) context.getRepository().destroy();
    this.contexts.clear();
    this.absent.destroy();
    this.emitter.dispose();
  }
}
