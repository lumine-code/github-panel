const { CompositeDisposable, Disposable, ServiceSelection } = require("lumine");
const registerGlobalCommands = require("./bootstrap-commands");
const { ISSUEISH_PREFIX, REVIEWS_PREFIX } = require("./items/pane-item-uris");
const {
  GITHUB_TAB_URI,
  isGithubPaneItem,
  findGithubPaneItem,
  createGitHubPaneItem,
  createReviewsPaneItem,
} = require("./items/dock-pane-items");
let GithubPanelPackage;
let pack;
let packageOptions;
let activation;

const DOCK_STARTUP_ERROR = "Unable to load GitHub.";

function markDockStartupFailed(owner, error) {
  owner.error = error;
  if (activation !== owner) return;
  for (const item of lumine.workspace.getPaneItems()) {
    if (isGithubPaneItem(item)) item.showLoadingError?.(DOCK_STARTUP_ERROR);
  }
}

function reportDockStartupFailure(owner, error) {
  if (activation !== owner || owner.context.signal?.aborted) return;
  markDockStartupFailed(owner, error);
  if (pack?.activated)
    void pack
      .deactivate({ preserveFailedDockItems: true })
      .catch((cleanupError) => console.error(cleanupError));
  lumine.notifications.addError(DOCK_STARTUP_ERROR, { detail: error?.message ?? String(error) });
}

function createDockItem(owner, factory, options) {
  const item = factory(options);
  if (owner?.error) item.showLoadingError(DOCK_STARTUP_ERROR);
  return item;
}

function createPackageOptions() {
  return {
    workspace: lumine.workspace,
    project: lumine.project,
    commands: lumine.commands,
    notificationManager: lumine.notifications,
    tooltips: lumine.tooltips,
    styles: lumine.styles,
    keymaps: lumine.keymaps,
    grammars: lumine.grammars,
    config: lumine.config,
    deserializers: lumine.deserializers,
    confirm: lumine.window.confirm.bind(lumine.window),
  };
}
function loadPackageClass() {
  if (!GithubPanelPackage) {
    require("@lumine-code/etch").setScheduler(lumine.views);
    const module = require("./github-package");
    GithubPanelPackage = module.default || module;
  }
  return GithubPanelPackage;
}

function ensurePackage({ afterPaint = false } = {}) {
  if (!pack) {
    packageOptions ||= createPackageOptions();
    const Package = loadPackageClass();
    pack = new Package(packageOptions);
  }
  const owner = activation;
  if (owner?.error) throw owner.error;
  if (owner && !owner.starting && !pack.activated) {
    owner.starting = true;
    try {
      owner.runtimeStart?.dispose();
      owner.runtimeStart = null;
      pack.activate({
        ...owner.context,
        entryPointsRegistered: true,
        dockTracker: owner.dockTracker,
        treeProviders: owner.treeProviders,
        afterPaint,
        onDockStartupError: (error) => reportDockStartupFailure(owner, error),
      });
      for (const connection of Object.values(owner.connections)) syncConnection(owner, connection);
    } catch (error) {
      markDockStartupFailed(owner, error);
      void pack
        .deactivate({ preserveFailedDockItems: true })
        .catch((cleanupError) => console.error(cleanupError));
      throw error;
    } finally {
      owner.starting = false;
    }
  }
  if (owner && activation !== owner) throw new Error("GitHub panel activation was cancelled");
  return pack;
}

function scheduleRuntime(owner, item) {
  if (owner.runtimeStart || owner.error || pack?.activated) return;
  owner.runtimeStart = lumine.views.afterNextPaint(async () => {
    const pending = owner.runtimeStart;
    const workspace = lumine.workspace;
    const current = () =>
      activation === owner &&
      owner.runtimeStart === pending &&
      !owner.context.signal?.aborted &&
      !pack?.activated;
    const needed = () =>
      owner.openOnStart ||
      (workspace.paneForItem(item) && isGithubPaneItem(item)) ||
      findGithubPaneItem(workspace);
    try {
      if (!current() || !needed()) return;
      // Another pane can still need the runtime after this tab closes.
      if (!pack && item?.getURI?.() === GITHUB_TAB_URI) {
        await loadPackageClass().prepareDock(() => current() && workspace.paneForItem(item));
      }
      if (current() && needed()) ensurePackage({ afterPaint: true });
    } catch (error) {
      reportDockStartupFailure(owner, error);
    } finally {
      if (owner.runtimeStart === pending) owner.runtimeStart = null;
    }
  });
}

function syncConnection(owner, connection) {
  const service = activation === owner ? ([...connection.edges.values()].at(-1) ?? null) : null;
  if (connection.service === service && (!pack?.activated || !service || connection.runtime))
    return;
  const revision = (connection.revision ?? 0) + 1;
  connection.revision = revision;
  const previous = connection.runtime;
  connection.runtime = null;
  connection.service = service;
  previous?.dispose();
  if (connection.revision !== revision) return;
  if (activation !== owner) {
    if (!activation && connection.method === "consumeDiff")
      require("./diff-service").setDiffService(null);
    return;
  }
  // Native patch consumers can use this lightweight holder without opening
  // the GitHub panel or constructing its repository/login model graph.
  if (connection.method === "consumeDiff") require("./diff-service").setDiffService(service);
  if (connection.revision !== revision || activation !== owner) return;
  if (pack?.activated && service) {
    const runtime = pack[connection.method](service);
    if (
      activation === owner &&
      connection.revision === revision &&
      pack.activated &&
      connection.service === service &&
      [...connection.edges.values()].at(-1) === service
    )
      connection.runtime = runtime;
    else runtime.dispose();
  }
}

function consumeService(kind, service) {
  const owner = activation;
  if (!owner) return new Disposable();
  const connection = owner.connections[kind];
  const token = {};
  connection.edges.set(token, service);
  syncConnection(owner, connection);
  const lease = new Disposable(() => {
    owner.subscriptions.remove(lease);
    connection.edges.delete(token);
    syncConnection(owner, connection);
  });
  owner.subscriptions.add(lease);
  return lease;
}
const entry = {
  provideBackgroundTips() {
    return {
      packageName: "github-panel",
      tips: [
        "You can review pull requests and issues from the GitHub panel with {{ 'github-panel:toggle-focus' | keystroke }}",
      ],
    };
  },
  initialize() {
    packageOptions = createPackageOptions();
  },
  createDockItemStub(options) {
    return createDockItem(activation, createGitHubPaneItem, options);
  },
  createReviewsStub(options) {
    return createDockItem(activation, createReviewsPaneItem, options);
  },
  activate(context = {}) {
    context.signal?.throwIfAborted();
    const workspace = lumine.workspace;
    let dockTracker;
    const owner = (activation = {
      context,
      openOnStart: lumine.config.get("github-panel.openGitHubTabOnStart"),
      get dockTracker() {
        if (!dockTracker) {
          const TabTracker = require("./controllers/tab-tracker");
          dockTracker = new TabTracker("github", {
            uri: GITHUB_TAB_URI,
            getWorkspace: () => workspace,
            createItem: () => createDockItem(owner, createGitHubPaneItem, { uri: GITHUB_TAB_URI }),
          });
        }
        return dockTracker;
      },
      subscriptions: new CompositeDisposable(),
      treeProviders: new ServiceSelection({
        onDidChange: () => lumine.commands.invalidateAvailability(),
      }),
      connections: {
        gitPanel: { edges: new Map(), method: "consumeGitPanel" },
        repositorySetup: { edges: new Map(), method: "consumeRepositorySetup" },
        diff: { edges: new Map(), method: "consumeDiff" },
      },
    });
    // A callback retained by the hub belongs to the activation that created it.
    this.consumeTreeViewSelection = owner.treeProviders.add.bind(owner.treeProviders);
    owner.subscriptions.add(
      owner.treeProviders,
      registerGlobalCommands(
        lumine.commands,
        ensurePackage,
        () => pack,
        () => owner.treeProviders.current,
        () => owner.dockTracker,
      ),
      workspace.onDidAddPaneItem(({ item }) => {
        if (isGithubPaneItem(item)) scheduleRuntime(owner, item);
      }),
      workspace.addOpener((uri) => {
        if (uri === GITHUB_TAB_URI) return createDockItem(owner, createGitHubPaneItem, { uri });
        if (uri?.startsWith(ISSUEISH_PREFIX))
          return ensurePackage().createIssueishPaneItem({ uri });
        if (uri?.startsWith(REVIEWS_PREFIX))
          return createDockItem(owner, createReviewsPaneItem, { uri });
      }),
    );
    const restored = !owner.openOnStart && findGithubPaneItem(workspace);
    if (owner.openOnStart || restored) scheduleRuntime(owner, restored);
    else if (pack) ensurePackage();
  },
  async deactivate() {
    const owner = activation;
    activation = null;
    owner?.runtimeStart?.dispose();
    owner?.subscriptions.dispose();
    if (pack?.activated) return pack.deactivate();
    for (const item of lumine.workspace.getPaneItems().filter(isGithubPaneItem)) {
      const pane = lumine.workspace.paneForItem(item);
      if (pane) await pane.destroyItem(item, true);
    }
  },
  // Declared here rather than left to the proxy below. These are the methods
  // `package.json` names — the package's wiring, which belongs in the module a
  // reader opens rather than behind a proxy trap that answers to any name.
  consumeGitPanel(gitPanel) {
    return consumeService("gitPanel", gitPanel);
  },
  consumeRepositorySetup(service) {
    return consumeService("repositorySetup", service);
  },
  consumeTreeViewSelection() {
    return new Disposable();
  },
  consumeDiff(service) {
    return consumeService("diff", service);
  },
  provideCommitLinks() {
    const { parseGitRemote } = require("lumine");
    return {
      buildCommitURL(remote, sha) {
        const descriptor = parseGitRemote(remote?.fetchUrl || remote?.pushUrl);
        if (
          descriptor?.host !== "github.com" ||
          !descriptor.namespace ||
          descriptor.namespace.includes("/")
        )
          return null;
        return `${descriptor.webURL}/commit/${encodeURIComponent(sha)}`;
      },
    };
  },
};
module.exports = new Proxy(entry, {
  get(target, name) {
    if (Reflect.has(target, name)) {
      return target[name];
    }
    if (
      typeof name === "symbol" ||
      [
        "__esModule",
        "default",
        "then",
        "config",
        "activateConfig",
        "deactivateConfig",
        "prepareToSerialize",
        "serialize",
        "restoreState",
        "serializeSessionState",
        "restoreSessionState",
      ].includes(name)
    )
      return undefined;
    const packageInstance = ensurePackage();
    if (Reflect.has(packageInstance, name)) {
      let item = packageInstance[name];
      if (typeof item === "function") {
        item = item.bind(packageInstance);
      }
      return item;
    } else {
      return target[name];
    }
  },
});
