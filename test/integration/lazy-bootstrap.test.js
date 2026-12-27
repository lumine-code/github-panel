const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

describe("github-panel lazy bootstrap", () => {
  it("publishes commands and connects services before loading its runtime", () => {
    const root = path.resolve(__dirname, "../..");
    const eventKit = require.resolve("@lumine-code/event-kit", {
      paths: [lumine.application.getResourcePath()],
    });
    const result = spawnSync(
      process.execPath,
      [
        "-e",
        `
      const assert = require('node:assert/strict');
      const Module = require('node:module');
      const api = require(${JSON.stringify(eventKit)});
      let runtimeLoads = 0, activations = 0, invocations = 0, connected = null, retireOnConnect = false;
      let repositorySetup = null, treeSelection = null;
      const githubUri = 'lumine-github://dock-item/github';
      const items = new Map();
      let added, afterPaint, scans = 0;
      const createHost = ({uri}) => ({ uri, getURI: () => uri });
      class Runtime {
        activate(context) {
          assert.equal(context.entryPointsRegistered, true);
          assert.equal(context.marker, 'context');
          assert.equal(context.afterPaint, activations === 0);
          
          this.activated = true;
          activations++;
        }
        consumeBusySignal() { return new api.Disposable(); }
        consumeGitPanel() { return new api.Disposable(); }
        consumeRepositorySetup(service) {
          repositorySetup = service;
          return new api.Disposable(() => { if (repositorySetup === service) repositorySetup = null; });
        }
        consumeTreeViewSelection(service) {
          treeSelection = service;
          return new api.Disposable(() => { if (treeSelection === service) treeSelection = null; });
        }
        consumeDiff(service) {
          connected = service;
          if (retireOnConnect) main.deactivate();
          return new api.Disposable(() => { if (connected === service) connected = null; });
        }
        invokeGitController() { invocations++; }
        invokeRootController() { invocations++; }
        createIssueishPaneItem({uri}) { return {kind: 'issueish', uri}; }
        createReviewsPaneItem({uri}) { return {kind: 'reviews', uri}; }
        deactivate() { this.activated = false; return Promise.resolve(); }
      }
      const originalLoad = Module._load;
      Module._load = function(request, ...args) {
        if(request === 'lumine') return api;
        if(request === './github-package') { runtimeLoads++; return Runtime; }
        if(request === '@lumine-code/etch') return {setScheduler() {}};
        if(request === './diff-service') return {setDiffService(service) {connected = service;}};
        if(request === './items/dock-pane-items') return {
          ...originalLoad.call(this, request, ...args),
          createGitHubPaneItem: createHost,
          createReviewsPaneItem: createHost,
        };
        return originalLoad.call(this, request, ...args);
      };
      let commands, opener, registrations = 0;
      global.lumine = {
        views: {afterNextPaint(callback) {
          afterPaint = callback;
          return new api.Disposable(() => { if (afterPaint === callback) afterPaint = null; });
        }}, config: {get: () => false},
        repositories: { getActiveRepositoryContext: () => ({workingDirectory: 'current', pinned: true}) },
        window: {confirm() {}, getInitialPaths() {}},
        getConfigDirPath: () => '/unused',
        commands: {add(_selector, entries) {
          commands = entries; registrations++;
          return new api.Disposable(() => registrations--);
        }},
        workspace: {
          getPaneItems() { scans++; return [...items.values()]; },
          getPaneItemForURI: uri => items.get(uri),
          paneForItem: item => items.get(item.uri) === item ? {} : null,
          onDidAddPaneItem(handler) { added = handler; return new api.Disposable(() => { added = null; }); },
          showDockItem(item) {
            items.set(item.uri, item);
            added({item});
            return item;
          },
          addOpener(handler) {opener = handler; return new api.Disposable(() => { if (opener === handler) opener = null; });},
        },
      };
      const main = require(${JSON.stringify(path.join(root, "lib/index.js"))});
      assert.equal(main.__esModule, undefined);
      assert.equal(main.then, undefined);
      assert.equal(main.config, undefined);
      assert.equal(main.restoreState, undefined);
      main.initialize();
      main.activate({marker: 'context'});
      const lease = main.consumeGitPanel({ marker: true }); const diff = main.consumeDiff({ marker: true });
      const setupProvider = {marker: 'setup'}, selectionProvider = {marker: 'selection'};
      const setupLease = main.consumeRepositorySetup(setupProvider);
      const selectionLease = main.consumeTreeViewSelection(selectionProvider);
      assert.equal(runtimeLoads, 0);
      assert.equal(registrations, 1);
      assert.equal(typeof commands['github-panel:publish-repository'].didDispatch, 'function');
      assert.equal(opener('file:///unrelated.txt'), undefined);
      assert.equal(runtimeLoads, 0);
      const fromPackage = Module.createRequire(${JSON.stringify(path.join(root, "lib/index.js"))});
      const tracker = fromPackage.resolve('./controllers/tab-tracker');
      assert.equal(require.cache[tracker], undefined);
      assert.equal(require.cache[fromPackage.resolve('./discovery')], undefined);
      assert.equal(require.cache[fromPackage.resolve('./items/dock-item-location')], undefined);
      const beforeToggle = scans;
      const coldPanel = commands['github-panel:toggle']();
      assert.equal(typeof require.cache[tracker].exports, 'function');
      assert.equal(coldPanel.uri, githubUri);
      assert.equal(items.get(githubUri), coldPanel);
      assert.equal(runtimeLoads, 0);
      assert.equal(typeof afterPaint, 'function');
      afterPaint();
      assert.equal(scans, beforeToggle);
      assert.equal(runtimeLoads, 1);
      assert.equal(activations, 1);
      const issueUri = 'lumine-github://issueish/github.com/lumine-code/lumine/1?workdir=';
      assert.deepEqual(opener(issueUri), {kind: 'issueish', uri: issueUri});
      assert.equal(runtimeLoads, 1);
      assert.equal(activations, 1);
      const reviewsUri = 'lumine-github://reviews/github.com/lumine-code/lumine/1?workdir=';
      assert.equal(opener(reviewsUri).uri, reviewsUri);
      assert.equal(activations, 1);
      
      assert.equal(commands['github-panel:show-rate-limit'].description.length > 0, true);
      lease.dispose();
      commands['github-panel:show-rate-limit'].didDispatch();
      assert.equal(runtimeLoads, 1);
      assert.equal(activations, 1);
      assert.equal(invocations, 1);
      assert.equal(registrations, 1);
      assert.equal(repositorySetup, setupProvider);
      assert.equal(treeSelection, selectionProvider);
      setupLease.dispose(); selectionLease.dispose();
      assert.equal(repositorySetup, null);
      assert.equal(treeSelection, null);
      items.clear();
      retireOnConnect = true; main.consumeDiff({marker: 'retired'}); assert.equal(connected, null); retireOnConnect = false;
      (async () => {
        await main.deactivate();
        assert.equal(registrations, 0);
        assert.equal(opener, null);
        main.activate({marker: 'context'});
        assert.equal(runtimeLoads, 1);
        assert.equal(activations, 2);
        await main.deactivate();
        assert.equal(registrations, 0);
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        timeout: 20000,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
});
