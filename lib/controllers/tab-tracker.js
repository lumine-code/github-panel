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
    return item ? this.getWorkspace().toggleDockItem(item) : this.reveal();
  }

  toggleFocus() {
    if (this.hasFocus()) {
      this.getWorkspace().getCenter().getActivePane().activate();
      return;
    }
    return this.reveal({ focus: true });
  }

  ensureVisible() {
    this.ensureCorrectLocation();
    if (this.isVisible()) return false;
    return Boolean(this.reveal());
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
  reveal({ focus = false } = {}) {
    const workspace = this.getWorkspace();
    const existing = this.ensureCorrectLocation();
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
    const pane = this.getWorkspace().paneForURI(this.uri);
    if (!pane) {
      return null;
    }
    const paneItem = pane.itemForURI(this.uri);
    if (!paneItem) {
      return null;
    }
    return paneItem;
  }
  getDOMElement() {
    const paneItem = this.getItem();
    if (!paneItem) {
      return null;
    }
    if (typeof paneItem.getElement !== "function") {
      return null;
    }
    return paneItem.getElement();
  }
  isRendered() {
    return !!this.getWorkspace().paneForURI(this.uri);
  }
  isVisible() {
    const workspace = this.getWorkspace();
    return workspace
      .getPaneContainers()
      .filter((container) => container === workspace.getCenter() || container.isVisible())
      .some((container) =>
        container.getPanes().some((pane) => {
          const item = pane.getActiveItem();
          return item && item.getURI && item.getURI() === this.uri;
        }),
      );
  }
  hasFocus() {
    const root = this.getDOMElement();
    return root && root.contains(document.activeElement);
  }
}
