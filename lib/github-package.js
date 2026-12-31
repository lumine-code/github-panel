import { createRequire } from "node:module";
import { setImmediate as yieldForInput } from "node:timers/promises";
import { CompositeDisposable, Disposable, ServiceSelection } from "lumine";
import { autobind } from "./helpers.js";
import GithubLoginModel from "./models/github-login-model.js";
import TabTracker from "./controllers/tab-tracker.js";
import { setDiffService } from "./diff-service.js";
import RepositoryPool from "./repository-pool.js";
import dockPaneItems from "./items/dock-pane-items.js";
import PaneItemHost from "./items/pane-item-host.js";
import registerGlobalCommands from "./bootstrap-commands.js";
import { mapDiscovery, waitForSignal } from "./discovery.js";
import { publishDirectories } from "./publish-context.js";
import fs from "node:fs/promises";
import LocalRepository from "./local-repository.js";

const require = import.meta.require ?? createRequire(import.meta.url);
const {
  GITHUB_TAB_URI,
  isGithubPaneItem,
  findGithubPaneItem,
  createGitHubPaneItem,
  createReviewsPaneItem,
} = dockPaneItems;
const CENTER_ONLY = Object.freeze(["center"]);
let h;
let mount;
let GitHubRootController;
function ensureRenderer() {
  if (!h) {
    ({ h, mount } = require("./etch/view"));
    const controllerModule = require("./controllers/github-root-controller");
    GitHubRootController = controllerModule.default || controllerModule;
  }
}
export default class GithubPanelPackage {
  // Load the first tab's view groups on separate turns. Issue details and
  // review panes keep their own on-demand imports.
  static async prepareDock(current) {
    for (const load of [
      () => require("./controllers/github-root-controller"),
      () => require("./controllers/issueish-list-controller"),
      () => require("./containers/current-pull-request-container"),
      () => require("./items/github-tab-item"),
    ]) {
      await yieldForInput();
      if (!current()) return;
      load();
    }
    await yieldForInput();
  }

  constructor({
    workspace,
    project,
    commands,
    notificationManager,
    tooltips,
    grammars,
    keymaps,
    config,
    deserializers,
    confirm,
    loginModel,
    renderFn,
  }) {
    autobind(
      this,
      "createIssueishPaneItemStub",
      "createIssueishPaneItem",
      "createGitHubPaneItem",
      "createDockItemStub",
      "createReviewsPaneItem",
      "createReviewsStub",
      "destroyGithubTabItem",
    );
    this.workspace = workspace;
    this.project = project;
    this.commands = commands;
    this.deserializers = deserializers;
    this.notificationManager = notificationManager;
    this.tooltips = tooltips;
    this.config = config;
    this.grammars = grammars;
    this.keymaps = keymaps;
    this.confirm = confirm;
    this.activated = false;
    this.ownsLoginModel = !loginModel;
    this.loginModel = loginModel || new GithubLoginModel();
    this.activationGeneration = 0;
    this.startupComplete = false;
    this.startupContextPending = true;
    this.startupContextReadyPromise = null;
    this._roots = new WeakMap();
    this.repositoryPool = new RepositoryPool();
    this.gitPanel = null;
    this.repositorySetup = null;
    this.treeProviders = null;
    this.controllerReadyReject = null;
    this.renderFn =
      renderFn ||
      ((component, node, callback) => {
        let root = this._roots.get(node);
        if (!root) {
          root = mount(component, node);
          this._roots.set(node, root);
          if (callback) callback();
          return;
        }
        const update = root.update(component);
        if (callback) Promise.resolve(update).then(callback);
      });
    this.subscriptions = new CompositeDisposable();
    this.activationDisposed = false;
  }
  restoreActivationState() {
    this.subscriptions = new CompositeDisposable();
    this.startupComplete = false;
    this.startupContextPending = true;
    this.startupContextReadyPromise = null;
    this.repositoryPool = new RepositoryPool();
    this.controllerReadyPromise = null;
    this.controllerReadyReject = null;
    this.controller = null;
    this.activationDisposed = false;
    if (this.ownsLoginModel) this.loginModel = new GithubLoginModel();
  }
  registerGlobalCommands() {
    this.subscriptions.add(
      registerGlobalCommands(
        this.commands,
        () => this,
        () => this,
      ),
    );
  }
  registerDockItemOpener() {
    this.subscriptions.add(
      this.workspace.addOpener((uri) => {
        if (uri !== GITHUB_TAB_URI) return undefined;
        return this.createGitHubPaneItem({
          uri,
        });
      }),
    );
  }
  async ensureRootController() {
    if (!this.activated) throw new Error("GitHub panel is inactive");
    if (this.controller) return this.controller;
    if (!this.controllerReadyPromise) {
      const generation = this.activationGeneration;
      this.controllerReadyPromise = new Promise((resolve, reject) => {
        this.controllerReadyReject = reject;
        this.startupComplete = true;
        this.rerender(() => {
          if (!this.activated || generation !== this.activationGeneration)
            return reject(new Error("GitHub panel activation was cancelled"));
          this.controllerReadyReject = null;
          if (this.controller) resolve(this.controller);
          else reject(new Error("GitHub panel root did not mount"));
        });
      }).finally(() => {
        this.controllerReadyPromise = null;
      });
    }
    return this.controllerReadyPromise;
  }
  invokeRootController(method, ...args) {
    return this.ensureRootController().then((controller) => controller[method](...args));
  }
  async openPublishFromContext(context) {
    const generation = this.activationGeneration;
    this.publishRequest?.abort();
    const request = (this.publishRequest = new AbortController());
    const { signal } = request;
    const isCurrent = () =>
      this.activated && generation === this.activationGeneration && !signal.aborted;
    try {
      const selectedDirectories = await publishDirectories(context, (p) => fs.stat(p), signal);
      if (!isCurrent()) return null;
      const directories = [
        ...new Set(
          await mapDiscovery(
            selectedDirectories,
            async (directory) => {
              const repository = await lumine.repositories.resolveForPath(directory, {
                refresh: false,
              });
              return repository?.getWorkingDirectory() || directory;
            },
            signal,
          ),
        ),
      ];
      if (!isCurrent()) return null;
      return this.invokeRootController("openPublishDialog", {
        localDir: directories.length === 1 ? directories[0] : "",
        directories,
        pathEditable: directories.length === 0,
      });
    } catch (error) {
      if (isCurrent())
        this.notificationManager.addError("Unable to choose the folder to publish.", {
          detail: error.message,
          persistent: true,
        });
      return null;
    } finally {
      if (this.publishRequest === request) this.publishRequest = null;
    }
  }
  async resolvePublishRepository(directory) {
    if (!(await fs.stat(directory)).isDirectory())
      throw new Error("Choose a local directory to publish.");
    const repository = await lumine.repositories.resolveForPath(directory);
    return new LocalRepository(repository?.getWorkingDirectory() || directory, repository);
  }
  async resolveStartupContext(windowLoaded, { generation, signal }) {
    const isCurrent = () =>
      this.activated && generation === this.activationGeneration && !signal?.aborted;
    const subscriptions = new CompositeDisposable();
    try {
      await waitForSignal(windowLoaded, signal);
      if (!isCurrent()) return;
      const center = this.workspace.getCenter();
      let changed = false;
      const invalidate = () => {
        changed = true;
      };
      subscriptions.add(lumine.repositories.onDidChangeActiveRepository(invalidate));
      if (this.project.onDidChangePaths)
        subscriptions.add(this.project.onDidChangePaths(invalidate));
      if (center.onDidChangeActivePaneItem)
        subscriptions.add(center.onDidChangeActivePaneItem(invalidate));
      const resolved = new Set();
      while (isCurrent()) {
        changed = false;
        const context = lumine.repositories.getActiveRepositoryContext();
        const item = center.getActivePaneItem();
        const itemPath = item?.getWorkingDirectory?.() || item?.getPath?.();
        const paths = [
          context.repository?.getWorkingDirectory() || context.workingDirectory,
          itemPath,
          ...this.project.getPaths(),
        ].filter((p) => typeof p === "string" && p && !resolved.has(p));
        if (paths.length === 0) break;
        // Join core's discovery for the active context and editor first, then
        // feed the remaining project roots as capacity becomes available. If
        // the context moves, drain only the in-flight reads and reprioritize.
        await mapDiscovery(
          [...new Set(paths)],
          (p) => {
            if (changed) return;
            resolved.add(p);
            return lumine.repositories.resolveForPath(p, { refresh: false });
          },
          signal,
        );
      }
    } catch (error) {
      if (isCurrent()) console.error("Failed to load the GitHub repository context", error);
    } finally {
      subscriptions.dispose();
      if (isCurrent()) {
        this.startupContextPending = false;
        this.rerender();
      }
    }
  }
  activate({
    signal,
    entryPointsRegistered = false,
    dockTracker,
    treeProviders,
    afterPaint = false,
    onDockStartupError,
  } = {}) {
    signal?.throwIfAborted();
    const generation = ++this.activationGeneration;
    if (this.activationDisposed) {
      this.restoreActivationState();
    }
    // The bootstrap and runtime must resolve commands against the same live
    // registrations. A standalone runtime owns its own selection.
    this.treeProviders =
      treeProviders ??
      new ServiceSelection({
        onDidChange: () => this.commands.invalidateAvailability(),
      });
    if (!treeProviders) this.subscriptions.add(this.treeProviders);
    this.startOpenGitHubTab = this.config.get("github-panel.openGitHubTabOnStart");
    this.githubTabTracker =
      dockTracker ??
      new TabTracker("github", {
        uri: GITHUB_TAB_URI,
        getWorkspace: () => this.workspace,
        createItem: () => this.createGitHubPaneItem({ uri: GITHUB_TAB_URI }),
      });
    if (!entryPointsRegistered) {
      this.registerDockItemOpener();
      this.registerGlobalCommands();
    }
    this.activated = true;
    const windowLoaded = lumine.window.whenLoaded();
    this.startupDiscovery = new AbortController();
    this.startupContextReadyPromise = this.resolveStartupContext(windowLoaded, {
      generation,
      signal: signal
        ? AbortSignal.any([signal, this.startupDiscovery.signal])
        : this.startupDiscovery.signal,
    });

    // The active-repository selection and its pin (lock) live in core. Follow
    // core directly so the lock control reacts to locks toggled elsewhere (the
    // git tab or the API), even when the active repository itself stays the same.
    this.subscriptions.add(lumine.repositories.onDidChangeActiveRepository(() => this.rerender()));

    const startRendering = () => {
      if (
        !this.activated ||
        generation !== this.activationGeneration ||
        signal?.aborted ||
        this.startupComplete
      )
        return;
      this.startupComplete = true;
      this.rerender();
    };
    const startDeferredRendering = () => {
      try {
        startRendering();
      } catch (error) {
        if (!onDockStartupError) throw error;
        onDockStartupError(error);
      }
    };
    const renderAfterPaint = () => {
      if (!this.activated || signal?.aborted || this.startupComplete || this.startupRenderLease)
        return;
      this.startupRenderLease = lumine.views.afterNextPaint(() => {
        this.startupRenderLease = null;
        startDeferredRendering();
      });
    };
    this.subscriptions.add(
      this.workspace.onDidAddPaneItem(({ item }) => {
        if (isGithubPaneItem(item)) renderAfterPaint();
      }),
    );

    if (afterPaint) {
      // The bootstrap already verified the live host in this paint callback.
      startRendering();
    } else if (this.startOpenGitHubTab || findGithubPaneItem(this.workspace)) {
      renderAfterPaint();
    } else {
      // The root mounts the GitHub status tile, commands, dialogs, and pane-item
      // controllers. None of them is needed to finish opening the editor when
      // the GitHub tab is closed, so keep the renderer and controller graph off
      // the startup critical path.
      windowLoaded.then(() => {
        if (!this.activated || generation !== this.activationGeneration || this.startupComplete)
          return;
        const schedule = globalThis.requestIdleCallback || ((callback) => setTimeout(callback, 0));
        this.startupRenderHandle = schedule(
          () => {
            if (!this.activated || generation !== this.activationGeneration) return;
            this.startupRenderHandle = null;
            if (!this.startupRenderLease) startDeferredRendering();
          },
          {
            timeout: 2000,
          },
        );
      });
    }
    if (this.startOpenGitHubTab) {
      // Layout restoration destroys items opened during package activation.
      // Wait for that layout, and leave an already restored panel untouched.
      void this.startupContextReadyPromise
        .then(() => {
          if (
            !this.activated ||
            generation !== this.activationGeneration ||
            signal?.aborted ||
            this.githubTabTracker.isRendered()
          )
            return;
          return this.githubTabTracker.ensureRendered({ signal });
        })
        .catch((error) => {
          if (this.activated && generation === this.activationGeneration && !signal?.aborted)
            console.error(`Failed to open GitHub panel: ${error.message}`);
        });
    }
  }
  consumeGitPanel(service) {
    const generation = this.activationGeneration;
    this.gitPanel = service;
    this.rerender();
    return new Disposable(() => {
      if (this.activationGeneration !== generation || this.gitPanel !== service) return;
      this.gitPanel = null;
      this.rerender();
    });
  }
  consumeRepositorySetup(service) {
    const edge = { service };
    this.repositorySetupEdge = edge;
    this.repositorySetup = service;
    this.rerender();
    return new Disposable(() => {
      if (this.repositorySetupEdge !== edge) return;
      this.repositorySetupEdge = null;
      this.repositorySetup = null;
      this.rerender();
    });
  }
  get treeSelection() {
    return this.treeProviders?.current ?? null;
  }
  consumeTreeViewSelection(service, delivery) {
    return this.treeProviders?.add(service, delivery) ?? new Disposable();
  }
  consumeDiff(service) {
    const edge = { service };
    this.diffServiceEdge = edge;
    setDiffService(service);
    this.rerender();
    return new Disposable(() => {
      if (this.diffServiceEdge !== edge) return;
      this.diffServiceEdge = null;
      setDiffService(null);
      if (this.activated) this.rerender();
    });
  }
  openGitPanel(method) {
    if (this.gitPanel) return this.gitPanel[method]();
    this.notificationManager.addWarning("The Git panel is inactive.", { persistent: true });
    return Promise.resolve();
  }
  openRepositorySetup(method, options = {}) {
    if (this.repositorySetup) return this.repositorySetup[method](options);
    return Promise.resolve(null);
  }
  rerender(callback) {
    if (this.workspace.isDestroyed()) {
      return;
    }
    const context = lumine.repositories.getActiveRepositoryContext();
    const currentWorkDir = context.repository?.getWorkingDirectory() || context.workingDirectory;
    const repository = this.repositoryPool.add(currentWorkDir).getRepository();
    if (context.repository) repository.setCore(context.repository);
    if (!this.activated || !this.startupComplete) {
      return;
    }
    ensureRenderer();
    if (!this.element) {
      this.element = document.createElement("div");
      this.subscriptions.add(
        new Disposable(() => {
          const root = this._roots.get(this.element);
          if (root) {
            this._roots.delete(this.element);
            root.destroy();
          }
          delete this.element;
        }),
      );
    }
    this.renderFn(
      h(GitHubRootController, {
        ref: (c) => {
          this.controller = c;
        },
        workspace: this.workspace,
        commands: this.commands,
        notificationManager: this.notificationManager,
        tooltips: this.tooltips,
        keymaps: this.keymaps,
        config: this.config,
        confirm: this.confirm,
        workdirContextPool: this.repositoryPool,
        repository,
        startupContextPending: this.startupContextPending,
        loginModel: this.loginModel,
        clone: async (url, directory, remoteName) => {
          await lumine.repositories.clone(url, directory, { sourceRemoteName: remoteName });
          this.project.addPath(directory);
        },
        resolvePublishRepository: (directory) => this.resolvePublishRepository(directory),
        repositorySetupAvailable: Boolean(this.repositorySetup),
        currentWorkDir,
        contextLocked: lumine.repositories.isActiveRepositoryPinned(),
        // Core owns the shared active-repository selection and its pin, so all
        // repository views route their switches and locks through this registry.
        changeWorkingDirectory: (p) =>
          lumine.repositories.setActiveRepositoryForPath(p, {
            pin: lumine.repositories.isActiveRepositoryPinned(),
          }),
        setContextLock: (p, lock) =>
          lumine.repositories.setActiveRepositoryForPath(p, {
            pin: lock,
          }),
        githubTabTracker: this.githubTabTracker,
        createGitHubPaneItem: this.createGitHubPaneItem,
        createIssueishPaneItem: this.createIssueishPaneItem,
        createReviewsPaneItem: this.createReviewsPaneItem,
        openGitTab: () => this.openGitPanel("openGitTab"),
        openCloneDialog: (event) => this.openRepositorySetup("openCloneDialog", { event }),
        openInitializeDialog: (options) =>
          this.openRepositorySetup("openInitializeDialog", options),
      }),
      this.element,
      callback,
    );
  }
  async deactivate({ preserveFailedDockItems = false } = {}) {
    this.activated = false;
    this.treeProviders = null;
    this.activationGeneration++;
    this.startupDiscovery?.abort();
    this.publishRequest?.abort();
    this.controllerReadyReject?.(new Error("GitHub panel deactivated"));
    this.controllerReadyReject = null;
    this.startupRenderLease?.dispose();
    this.startupRenderLease = null;
    if (this.startupRenderHandle != null) {
      if (globalThis.cancelIdleCallback) {
        cancelIdleCallback(this.startupRenderHandle);
      } else {
        clearTimeout(this.startupRenderHandle);
      }
      this.startupRenderHandle = null;
    }
    const items = this.workspace.getPaneItems().filter(isGithubPaneItem);
    for (const item of items) {
      if (preserveFailedDockItems && item.getHydrationState?.() === "failed") continue;
      const pane = this.workspace.paneForItem(item);
      if (pane) {
        // Dock items are permanent outside the center pane; force teardown so
        // an update cannot leave the old generation visible and hydrated.
        await pane.destroyItem(item, true);
      }
    }
    this.subscriptions.dispose();
    this.repositoryPool.clear();
    if (this.ownsLoginModel) this.loginModel.destroy();
    this.controller = null;
    this.controllerReadyPromise = null;
    this.activationDisposed = true;
  }
  createIssueishPaneItemStub(options) {
    return GithubPanelPackage.prototype.createIssueishPaneItem.call(this, options);
  }
  createIssueishPaneItem({ uri, selectedTab, deserialized = {} } = {}) {
    const initialSelectedTab = selectedTab ?? deserialized.initSelectedTab;
    return PaneItemHost.create("issueish-detail-item", {
      classPrefix: "github-panel",
      title: "Issueish",
      uri,
      hydrationProps: {
        ...deserialized,
        initSelectedTab: initialSelectedTab,
      },
      allowedLocations: CENTER_ONLY,
      copyFactory: (options) =>
        GithubPanelPackage.prototype.copyPaneItemHost.call(this, "createIssueishPaneItem", options),
      serializeFallback: () => ({
        deserializer: "IssueishDetailItem",
        uri,
        ...(initialSelectedTab == null
          ? {}
          : {
              selectedTab: initialSelectedTab,
            }),
      }),
    });
  }
  createGitHubPaneItem(options) {
    return createGitHubPaneItem(options);
  }
  createDockItemStub(options) {
    return createGitHubPaneItem(options);
  }
  createReviewsPaneItem(options) {
    return createReviewsPaneItem(options);
  }
  createReviewsStub(options) {
    return createReviewsPaneItem(options);
  }
  copyPaneItemHost(factory, options) {
    options.signal?.throwIfAborted();
    if (this.activationDisposed || this.activated === false)
      throw new DOMException("GitHub Panel was unloaded", "AbortError");
    return GithubPanelPackage.prototype[factory].call(this, options);
  }

  destroyGithubTabItem() {
    this.githubTabTracker?.getItem()?.destroy();
  }
}
