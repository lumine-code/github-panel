/** @babel */
import { CompositeDisposable } from "lumine";
import View, { h, mount, transaction } from "../etch/view.js";
import URIPattern, { nonURIMatch } from "./uri-pattern.js";
import RefHolder from "../models/ref-holder.js";

// Workspace hosts own identity; this registration owns their native views.
export default class PaneItem extends View {
  constructor(props, children) {
    super(props, children);
    this.uriPattern = new URIPattern(this.props.uriPattern);
    this.subscriptions = new CompositeDisposable();
    this.openItems = new Map();
    this.initialize();
  }
  render() {
    return h("span", { hidden: true });
  }
  didMount() {
    const { workspace } = this.props;
    // Mounting one restored host can add or remove a second tab. Listen
    // first and let openItems deduplicate overlapping deliveries.
    this.subscriptions.add(
      workspace.onDidDestroyPaneItem(({ item }) => {
        const open = this.openItems.get(item);
        if (!open) return;
        this.openItems.delete(item);
        open.dispose();
      }),
    );
    this.subscriptions.add(workspace.onDidAddPaneItem(({ item }) => this.adoptItem(item, true)));
    for (const item of workspace.getPaneItems()) {
      this.adoptItem(item, true);
      if (this.destroyed) return;
    }
    const opener = workspace.addOpener(this.opener);
    if (this.destroyed) opener.dispose();
    else this.subscriptions.add(opener);
  }
  didUpdate(previous) {
    if (previous.uriPattern !== this.props.uriPattern)
      this.uriPattern = new URIPattern(this.props.uriPattern);
    for (const open of this.openItems.values()) open.update(this.props.children);
  }
  createPaneItem(match, deserialized = {}) {
    if (typeof this.props.createPaneItem !== "function")
      throw new Error("PaneItem requires a createPaneItem factory.");
    const item = this.props.createPaneItem({
      uri: match.getURI(),
      params: match.getParams(),
      deserialized,
    });
    if (!item || typeof item.getHydrationState !== "function")
      throw new Error("PaneItem factory must return a PaneItemHost.");
    return item;
  }
  opener = (uri) => {
    if (this.destroyed) return;
    const match = this.uriPattern.matches(uri);
    if (!match.ok()) return;
    const item = this.createPaneItem(match);
    this.adoptItem(item);
    return item;
  };
  adoptItem(item, fromWorkspace = false) {
    if (
      this.destroyed ||
      typeof item?.getHydrationState !== "function" ||
      item.getHydrationState() !== "pending" ||
      this.openItems.has(item) ||
      (fromWorkspace && !this.props.workspace.paneForItem(item))
    )
      return;
    const match = item.getURI ? this.uriPattern.matches(item.getURI()) : nonURIMatch;
    if (!match.ok() || !item.getElement?.()) return;
    const open = new OpenItem(match, item, this.props.className);
    this.openItems.set(item, open);
    open.destroySubscription = item.onDidDestroy(() => {
      this.openItems.delete(item);
      open.dispose();
    });
    item.setCopyFactory(({ uri, deserialized, signal }) => {
      signal?.throwIfAborted();
      if (this.destroyed || item.isDestroyed())
        throw new DOMException("Pane item provider was unloaded", "AbortError");
      const copy = this.createPaneItem(this.uriPattern.matches(uri), deserialized);
      this.adoptItem(copy);
      return copy;
    });
    open.update(this.props.children);
  }
  willDestroy() {
    this.subscriptions.dispose();
    for (const open of this.openItems.values()) open.dispose();
    this.openItems.clear();
  }
}

class OpenItem {
  constructor(match, paneItem, className) {
    this.match = match;
    this.paneItem = paneItem;
    this.domNode = paneItem.getElement();
    this.domNode.tabIndex = -1;
    if (className) this.domNode.classList.add(className);
    this.itemHolder = new RefHolder();
    this.disposed = false;
    this.onFocus = () => {
      if (this.disposed) return;
      if (
        this.lastFocus?.isConnected &&
        this.domNode.contains(this.lastFocus) &&
        !this.lastFocus.closest("[hidden]")
      )
        this.lastFocus.focus();
      else this.itemHolder.getOr(null)?.focus?.();
    };
    this.onFocusIn = (event) => {
      if (event.target !== this.domNode) this.lastFocus = event.target;
    };
    this.domNode.addEventListener("focus", this.onFocus);
    this.domNode.addEventListener("focusin", this.onFocusIn);
    this.hydrationSubscription = this.itemHolder.observe((view) => {
      if (this.disposed || paneItem.isDestroyed()) {
        view.destroy?.();
        return;
      }
      paneItem.hydrate(view);
    });
  }
  update(renderView) {
    if (this.disposed || this.paneItem.isDestroyed()) return;
    const node = renderView({
      paneItem: this.paneItem,
      itemHolder: this.itemHolder,
      deserialized: this.paneItem.getHydrationProps(),
      params: this.match.getParams(),
      uri: this.match.getURI(),
    });
    if (this.disposed || this.paneItem.isDestroyed()) return;
    transaction(() => {
      if (this.view) return this.view.update(node);
      const view = mount(node, this.domNode);
      if (this.disposed || this.paneItem.isDestroyed()) view.destroy();
      else this.view = view;
    });
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.destroySubscription?.dispose();
    this.hydrationSubscription.dispose();
    this.domNode.removeEventListener("focus", this.onFocus);
    this.domNode.removeEventListener("focusin", this.onFocusIn);
    this.view?.destroy();
    this.itemHolder.setter(null);
    this.paneItem.setCopyFactory(null);
    this.paneItem.destroy();
  }
}
