/** @babel */
export default class TabTracker {
  constructor(name, { getWorkspace, uri, createItem }) {
    this.name = name;
    this.getWorkspace = getWorkspace;
    this.uri = uri;
    this.createItem = createItem;
  }
  toggle() {
    const item = this.ensureCorrectLocation();
    return item ? this.getWorkspace().toggleDockItem(item) : this.reveal(item);
  }

  toggleFocus() {
    const existing = this.getItem();
    if (this.hasFocus(existing)) {
      this.getWorkspace().getCenter().getActivePane().activate();
      return;
    }
    return this.reveal(this.ensureCorrectLocation(existing), { focus: true });
  }

  ensureVisible() {
    const item = this.ensureCorrectLocation();
    if (this.isVisible(item)) return false;
    return Boolean(this.reveal(item));
  }

  ensureRendered({ signal } = {}) {
    return this.getWorkspace()
      .open(this.uri, {
        searchAllPanes: true,
        activateItem: false,
        activatePane: false,
        signal,
      })
      .then((item) => {
        this.ensureCorrectLocation(item);
        return item;
      });
  }
  reveal(existing, { focus = false } = {}) {
    const workspace = this.getWorkspace();
    if (existing) return workspace.showDockItem(existing, { focus });

    const item = this.createItem();
    try {
      return workspace.showDockItem(item, { focus });
    } finally {
      if (!workspace.paneForItem(item)) item.destroy();
    }
  }

  ensureCorrectLocation(item = this.getItem()) {
    const workspace = this.getWorkspace();
    const pane = item ? workspace.paneForItem(item) : null;
    const allowedLocations = item?.getAllowedLocations?.();
    const currentLocation = pane?.getContainer?.().getLocation?.();
    if (!pane || !Array.isArray(allowedLocations) || allowedLocations.includes(currentLocation)) {
      return item;
    }
    const desiredLocation = item.getDefaultLocation?.();
    const container = workspace
      .getPaneContainers?.()
      ?.find((candidate) => candidate.getLocation?.() === desiredLocation);
    const destination = container?.getActivePane?.();
    if (destination && destination !== pane) {
      pane.moveItemToPane(item, destination);
    }
    return item;
  }
  getItem() {
    return this.getWorkspace().getPaneItemForURI(this.uri) ?? null;
  }

  isRendered() {
    return Boolean(this.getItem());
  }

  isVisible(item = this.getItem()) {
    if (!item) return false;
    const workspace = this.getWorkspace();
    if (workspace.paneForItem(item)?.getActiveItem() !== item) return false;
    const container = workspace.paneContainerForItem(item);
    return container === workspace.getCenter() || Boolean(container?.isVisible());
  }

  hasFocus(item = this.getItem()) {
    const root = item?.getElement?.();
    return root && root.contains(root.ownerDocument.activeElement);
  }
}
