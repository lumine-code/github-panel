/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "path";
import { TextBuffer, Disposable } from "lumine";

const require = createRequire(import.meta.url);
describe("github-panel native Etch lifecycle", () => {
  let View, h, mount, Editor, Commands, Command, RefHolder, MarkerLayer, Marker, Decoration;
  let container;
  const ownedViews = new Set();
  const ownedEditors = new Set();
  const suppliedBuffers = new Set();

  function moduleDefault(modulePath) {
    const loaded = require(modulePath);
    return loaded.default || loaded;
  }

  async function settle() {
    await globalThis.flushMicrotasks();
    lumine.views.updateDocument(() => {});
    await lumine.views.getNextUpdatePromise();
    await globalThis.flushMicrotasks();
  }

  function own(view) {
    ownedViews.add(view);
    container.appendChild(view.element);
    return view;
  }

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-text");
    ({ View, h, mount } = require("../../lib/etch/view"));
    Editor = moduleDefault("../../lib/lumine/lumine-text-editor");
    ({ default: Commands, Command } = require("../../lib/lumine/commands"));
    RefHolder = moduleDefault("../../lib/models/ref-holder");
    MarkerLayer = moduleDefault("../../lib/lumine/marker-layer");
    Marker = moduleDefault("../../lib/lumine/marker");
    Decoration = moduleDefault("../../lib/lumine/decoration");
    container = document.createElement("div");
    globalThis.attachToDOM(container);
  });

  afterEach(async () => {
    for (const view of ownedViews) await view.destroy();
    ownedViews.clear();
    for (const editor of ownedEditors) if (!editor.isDestroyed()) editor.destroy();
    ownedEditors.clear();
    for (const buffer of suppliedBuffers) if (!buffer.isDestroyed()) buffer.release();
    suppliedBuffers.clear();
    await settle();
    container.remove();
  });

  it("coalesces 500 state changes into one scheduled DOM update", async () => {
    let renders = 0;
    class Counter extends View {
      constructor() {
        super();
        this.state = { value: 0 };
        this.initialize();
      }
      render() {
        renders++;
        return h("output", null, this.state.value);
      }
    }
    const counter = own(new Counter());
    const completions = [];
    for (let value = 1; value <= 500; value++) completions.push(counter.updateState({ value }));
    assert.equal(renders, 1);
    assert.equal(counter.element.textContent, "0");
    await settle();
    await Promise.all(completions);
    assert.equal(renders, 2);
    assert.equal(counter.element.textContent, "500");
  });

  it("discards queued writes, reads and callbacks and destroys children once", async (t) => {
    let child,
      childDestructions = 0,
      reads = 0,
      renders = 0;
    const callbacks = t.mock.fn();
    const childRef = new RefHolder();
    const buttonRef = new RefHolder();
    class Child extends View {
      constructor(props, children) {
        super(props, children);
        this.initialize();
      }
      render() {
        return h("span", { ref: "content" }, "child");
      }
      willDestroy() {
        childDestructions++;
      }
    }
    class Parent extends View {
      constructor() {
        super();
        this.initialize();
      }
      render() {
        renders++;
        return h(
          "div",
          null,
          h("button", { ref: buttonRef.setter }),
          h(Child, {
            ref: (value) => {
              child = value || child;
              childRef.setter(value);
            },
          }),
        );
      }
      readAfterUpdate() {
        reads++;
      }
    }
    const parent = own(new Parent());
    parent.updateSync();
    const queued = parent.updateState({ value: "pending" }, callbacks);
    const beforeDestroy = renders;
    await parent.destroy();
    await parent.destroy();
    await parent.updateState({ value: "too late" }, callbacks);
    await settle();
    await queued;
    assert.equal(renders, beforeDestroy);
    assert.ok(reads === 0);
    assert.equal(callbacks.mock.callCount(), 0);
    assert.equal(childDestructions, 1);
    assert.equal(child.destroyed, true);
    assert.equal(parent.element.isConnected, false);
    assert.equal(parent.virtualNode, null);
    assert.equal(child.refs.content, undefined);
    assert.equal(childRef.isEmpty(), true);
    assert.equal(buttonRef.isEmpty(), true);
  });

  it("disposes commands and clears refs after a mounted owner is destroyed", async (t) => {
    const target = new RefHolder();
    const invoked = t.mock.fn();
    class Owner extends View {
      constructor() {
        super();
        this.initialize();
      }
      render() {
        return h(
          "div",
          { ref: target.setter },
          h(
            Commands,
            { registry: lumine.commands, target },
            h(Command, { command: "github-panel:etch-lifecycle-action", callback: invoked }),
          ),
        );
      }
    }
    const owner = own(new Owner());
    const element = target.get();
    await lumine.commands.dispatch(element, "github-panel:etch-lifecycle-action");
    assert.equal(invoked.mock.callCount(), 1);
    await owner.destroy();
    assert.equal(target.isEmpty(), true);
    assert.equal(
      lumine.commands
        .findCommands({ target: element })
        .some(({ name }) => name === "github-panel:etch-lifecycle-action"),
      false,
    );
    await lumine.commands.dispatch(element, "github-panel:etch-lifecycle-action");
    assert.equal(invoked.mock.callCount(), 1);
  });

  it("releases an owned buffer once and preserves a supplied owner's retain across repeated mounts", async (t) => {
    const owned = own(new Editor());
    const ownBuffer = owned.getModel().getBuffer();
    const releaseOwned = t.mock.method(ownBuffer, "release");
    await owned.destroy();
    await owned.destroy();
    assert.equal(releaseOwned.mock.callCount(), 1);
    assert.equal(ownBuffer.isDestroyed(), true);

    const buffer = new TextBuffer("supplied content").retain();
    suppliedBuffers.add(buffer);
    const retained = t.mock.method(buffer, "retain");
    const released = t.mock.method(buffer, "release");
    for (let index = 0; index < 20; index++) {
      const modelRef = new RefHolder();
      const view = own(new Editor({ buffer, refModel: modelRef }));
      assert.equal(view.getModel().getBuffer(), buffer);
      assert.equal(modelRef.get(), view.getModel());
      view.invalidate();
      await view.destroy();
      await view.destroy();
      assert.equal(modelRef.isEmpty(), true);
      assert.equal(buffer.isDestroyed(), false);
      assert.equal(buffer.getText(), "supplied content");
    }
    await settle();
    assert.equal(retained.mock.callCount(), 20);
    assert.equal(released.mock.callCount(), 20);
    assert.equal(buffer.isRetained(), true);
  });

  it("moves owned marker resources to the new editor without retaining the old layer", async () => {
    const first = lumine.workspace.buildTextEditor();
    const second = lumine.workspace.buildTextEditor();
    ownedEditors.add(first);
    ownedEditors.add(second);
    first.setText("first file");
    second.setText("second file");
    let layer;
    const children = [
      h(
        Marker,
        {
          bufferRange: [
            [0, 0],
            [0, 3],
          ],
        },
        h(Decoration, { type: "highlight", className: "etch-lifecycle-highlight" }),
      ),
    ];
    const layerView = own(
      new MarkerLayer(
        {
          editor: first,
          handleLayer: (value) => {
            layer = value;
          },
        },
        children,
      ),
    );
    const oldLayer = layer;
    assert.equal(oldLayer.getMarkerCount(), 1);
    assert.equal(first.getDecorations({ class: "etch-lifecycle-highlight" }).length, 1);
    await layerView.update(
      {
        editor: second,
        handleLayer: (value) => {
          layer = value;
        },
      },
      children,
    );
    await settle();
    assert.equal(oldLayer.isDestroyed(), true);
    assert.equal(layer.getMarkerCount(), 1);
    assert.ok(first.getDecorations({ class: "etch-lifecycle-highlight" }).length === 0);
    assert.equal(second.getDecorations({ class: "etch-lifecycle-highlight" }).length, 1);
    await layerView.destroy();
    assert.ok(second.getDecorations({ class: "etch-lifecycle-highlight" }).length === 0);
  });

  it("unwinds already-created editors when a later child fails to initialize", (t) => {
    const buildEditor = t.mock.method(lumine.workspace, "buildTextEditor");
    const editorRef = new RefHolder();
    class Failure extends View {
      constructor(props, children) {
        super(props, children);
        this.initialize();
      }
      render() {
        throw new Error("intentional native child failure");
      }
    }
    class Owner extends View {
      constructor() {
        super();
        this.initialize();
      }
      render() {
        return h("div", null, h(Editor, { ref: editorRef.setter }), h(Failure));
      }
    }
    assert.throws(
      () => new Owner(),
      (error) => error instanceof Error && error.message === "intentional native child failure",
    );
    const editor = buildEditor.mock.calls.at(-1).result;
    assert.equal(editor.isDestroyed(), true);
    assert.equal(editor.getBuffer().isDestroyed(), true);
    assert.equal(editorRef.isEmpty(), true);
  });

  it("composes and destroys a native Git child using a distinct Etch copy", async () => {
    const gitPackage = await lumine.packages.startPackage("git-panel");
    const gitRuntime = require(path.join(gitPackage.path, "lib", "etch", "view"));
    const gitEtch = require(path.join(gitPackage.path, "node_modules", "@lumine-code", "etch"));
    assert.notEqual(gitEtch, require("@lumine-code/etch"));
    const childHolder = new RefHolder();
    let destructions = 0;
    class GitChild extends gitRuntime.View {
      constructor(props, children) {
        super(props, children);
        this.initialize();
      }
      render() {
        return gitRuntime.h(
          this.props.expanded ? "button" : "span",
          { className: "foreign-etch-child", ref: "content" },
          this.props.label,
        );
      }
      willDestroy() {
        destructions++;
      }
    }
    const root = own(
      mount(
        h(
          "div",
          null,
          h(GitChild, { key: "foreign", ref: childHolder.setter, expanded: false, label: "first" }),
          h("b", { key: "tail" }, "tail"),
        ),
        container,
      ),
    );
    const child = childHolder.get();
    await child.update({ expanded: true, label: "second" });
    await settle();
    assert.equal(container.querySelector("button.foreign-etch-child"), child.element);
    await root.update(
      h(
        "div",
        null,
        h("b", { key: "tail" }, "tail"),
        h(GitChild, { key: "foreign", ref: childHolder.setter, expanded: true, label: "third" }),
      ),
    );
    await settle();
    assert.equal(childHolder.get(), child);
    assert.equal(root.element.textContent, "tailthird");
    child.invalidate();
    await root.destroy();
    await settle();
    assert.equal(destructions, 1);
    assert.equal(child.destroyed, true);
    assert.equal(child.refs.content, undefined);
    assert.equal(childHolder.isEmpty(), true);
  });

  it("shares supplied editor and marker holders across the two native package copies", async () => {
    const gitPackage = await lumine.packages.startPackage("git-panel");
    const GitEditor = moduleDefault(
      path.join(gitPackage.path, "lib", "lumine", "lumine-text-editor"),
    );
    const GitMarker = moduleDefault(path.join(gitPackage.path, "lib", "lumine", "marker"));
    const GitDecoration = moduleDefault(path.join(gitPackage.path, "lib", "lumine", "decoration"));
    const modelHolder = new RefHolder();
    const markerHolder = new RefHolder();
    const buffer = new TextBuffer("cross-package editor").retain();
    suppliedBuffers.add(buffer);
    const root = own(
      mount(
        h(
          GitEditor,
          { buffer, refModel: modelHolder },
          h(
            GitMarker,
            {
              editor: modelHolder,
              bufferRange: [
                [0, 0],
                [0, 5],
              ],
              handleMarker: markerHolder.setter,
            },
            h(GitDecoration, { type: "highlight", className: "foreign-marker-decoration" }),
          ),
        ),
        container,
      ),
    );
    const editor = modelHolder.get();
    const marker = markerHolder.get();
    assert.equal(editor.getBuffer(), buffer);
    assert.equal(editor.getDecorations({ class: "foreign-marker-decoration" }).length, 1);
    editor.setTextInBufferRange(
      [
        [0, 0],
        [0, 0],
      ],
      "prefix ",
    );
    assert.equal(marker.getBufferRange().end.column, 12);
    await root.destroy();
    await settle();
    assert.equal(editor.isDestroyed(), true);
    assert.equal(marker.isDestroyed(), true);
    assert.equal(modelHolder.isEmpty(), true);
    assert.equal(markerHolder.isEmpty(), true);
    assert.equal(buffer.isDestroyed(), false);
    assert.equal(buffer.isRetained(), true);
  });

  it("rejects a failed native render while healthy peers update and a later render recovers", async (t) => {
    const error = new Error("intentional native update failure");
    const reported = t.mock.method(console, "error", () => {});
    const callback = t.mock.fn();
    class Renderer extends View {
      constructor() {
        super();
        this.state = { fail: false, value: "before" };
        this.initialize();
      }
      render() {
        if (this.state.fail) throw error;
        return h("output", null, this.state.value);
      }
    }
    const broken = own(new Renderer());
    const healthy = own(new Renderer());
    const rejection = assert.rejects(
      broken.updateState({ fail: true }, callback),
      (cause) => cause === error,
    );
    const successful = healthy.updateState({ value: "healthy" });
    await settle();
    await rejection;
    await successful;
    assert.equal(healthy.element.textContent, "healthy");
    assert.equal(broken.element.textContent, "before");
    assert.deepEqual(
      reported.mock.calls.map((call) => call.arguments),
      [["Native panel update failed", error]],
    );
    assert.equal(callback.mock.callCount(), 0);
    await broken.updateState({ fail: false, value: "recovered" });
    await settle();
    assert.equal(broken.element.textContent, "recovered");
    assert.equal(callback.mock.callCount(), 0);
  });

  it("rejects a failed native read hook while unrelated reads finish and later updates recover", async (t) => {
    const error = new Error("intentional native read failure");
    const reported = t.mock.method(console, "error", () => {});
    let healthyReads = 0;
    class Reader extends View {
      constructor() {
        super();
        this.state = { fail: false, value: "before" };
        this.initialize();
      }
      render() {
        return h("output", null, this.state.value);
      }
      readAfterUpdate() {
        if (this.state.fail) throw error;
        healthyReads++;
      }
    }
    const broken = own(new Reader());
    const healthy = own(new Reader());
    const rejection = assert.rejects(
      broken.updateState({ fail: true }),
      (cause) => cause === error,
    );
    const success = healthy.updateState({ value: "healthy" });
    await settle();
    await rejection;
    await success;
    assert.equal(healthyReads, 1);
    assert.deepEqual(
      reported.mock.calls.map((call) => call.arguments),
      [["Native panel update failed", error]],
    );
    await broken.updateState({ fail: false, value: "recovered" });
    await settle();
    assert.equal(broken.element.textContent, "recovered");
    assert.equal(healthyReads, 2);
  });

  it("opens, closes and unloads fresh native pane generations repeatedly", async (t) => {
    await lumine.packages.startPackage("git-panel");
    // Keep OS credentials outside the stress test while tracking the real
    // login model's subscription to its service for every package generation.
    t.mock.method(lumine.secrets, "get", async () => null);
    const secretEdges = [];
    t.mock.method(lumine.secrets, "onDidChange", () => {
      const subscription = new Disposable();
      t.mock.method(subscription, "dispose");
      secretEdges.push(subscription);
      return subscription;
    });
    const packagePath = path.join(import.meta.dirname, "../..");
    const uri = "lumine-github://dock-item/github";
    const workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    const generations = [];
    for (let iteration = 0; iteration < 3; iteration++) {
      if (lumine.packages.isPackageLoaded("github-panel"))
        await lumine.packages.unloadPackage("github-panel");
      const loadedPackage = await lumine.packages.startPackage(packagePath);
      await loadedPackage.mainModule.loginModel.getToken("https://api.github.com");
      await lumine.commands.dispatch(workspaceElement, "github-panel:toggle-focus");
      // Specs freeze timers; explicitly complete the same lazy native boundary
      // that the package's idle callback completes in a running window.
      await loadedPackage.mainModule.ensureRootController();
      await settle();
      const pane = lumine.workspace.paneForURI(uri);
      assert.notEqual(pane, null);
      const host = pane.itemForURI(uri);
      const view = await host.whenHydrated();
      assert.equal(view.destroyed, false);
      assert.equal(view.element.isConnected, true);
      assert.equal(generations.includes(view.constructor), false);
      generations.push(view.constructor);
      await pane.destroyItem(host, true);
      assert.equal(host.isDestroyed(), true);
      assert.equal(view.destroyed, true);
      await lumine.commands.dispatch(workspaceElement, "github-panel:toggle-focus");
      await settle();
      const replacement = lumine.workspace.paneForURI(uri).itemForURI(uri);
      const replacementView = await replacement.whenHydrated();
      assert.notEqual(replacement, host);
      await lumine.packages.unloadPackage("github-panel");
      assert.equal(replacement.isDestroyed(), true);
      assert.equal(replacementView.destroyed, true);
      assert.equal(lumine.workspace.paneForURI(uri), undefined);
    }
    assert.equal(secretEdges.length, 3);
    for (const subscription of secretEdges) assert.equal(subscription.dispose.mock.callCount(), 1);
  });
});
