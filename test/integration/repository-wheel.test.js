import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import GithubTabHeaderView from "../../lib/views/github-tab-header-view.js";

describe("GitHub repository selector", () => {
  const workdirs = ["one", "two", "three"].map((name) => path.join("projects", name));
  let view, control, changes;

  beforeEach(() => {
    changes = [];
    view = new GithubTabHeaderView({
      workdir: workdirs[1],
      workdirs,
      user: { getLogin: () => "sample", getAvatarUrl: () => null },
      handleWorkDirChange: (value) => changes.push(value),
    });
    globalThis.attachToDOM(view.element);
    control = view.selectRef.controlElement;
  });
  afterEach(() => view.destroy());

  function wheel(options, claimed = false) {
    const event = new WheelEvent("wheel", { cancelable: true, bubbles: true, ...options });
    if (claimed) event.preventDefault();
    control.dispatchEvent(event);
    return event;
  }

  it("keeps the repository button label and icon in sync when locking and unlocking", async () => {
    const button = view.element.querySelector(".github-panel-Project-lock");
    for (const contextLocked of [false, true, false]) {
      await view.update({ ...view.props, contextLocked });
      const svg = button.querySelector("svg");
      const icon = lumine.icons.getData(contextLocked ? "lock" : "unlock", { set: "svg" });
      assert.equal(svg.querySelector("path").getAttribute("d"), icon.d);
      assert.equal(svg.getAttribute("aria-hidden"), "true");
      assert.equal(
        button.getAttribute("aria-label"),
        contextLocked ? "Change repository with the dropdown" : "Follow the active pane item",
      );
    }
  });

  it("leaves horizontal and zero movement alone", () => {
    for (const options of [{}, { deltaX: 120 }, { deltaX: 120, shiftKey: true }]) {
      const event = wheel(options);
      assert.deepEqual(changes, []);
      assert.equal(event.defaultPrevented, false);
    }
    assert.equal(view.selectRef.value, workdirs[1]);
  });

  it("ignores wheel input already consumed by a child", () => {
    wheel({ deltaY: 120 }, true);
    assert.deepEqual(changes, []);
    assert.equal(view.selectRef.value, workdirs[1]);
  });

  it("moves by one repository and keeps vertical input off the parent at both ends", (t) => {
    const parent = t.mock.fn();
    view.element.addEventListener("wheel", parent);
    try {
      for (const deltaY of [120, 120, -0.5, -0.5, -0.5]) {
        assert.equal(wheel({ deltaY }).defaultPrevented, true);
      }
      assert.deepEqual(changes, [workdirs[2], workdirs[1], workdirs[0]]);
      assert.equal(parent.mock.callCount(), 0);
    } finally {
      view.element.removeEventListener("wheel", parent);
    }
  });

  it("leaves scrolling available while disabled and after teardown", async () => {
    await view.update({ ...view.props, changingWorkDir: true });
    assert.equal(wheel({ deltaY: 100 }).defaultPrevented, false);
    await view.update({ ...view.props, changingWorkDir: false });
    await view.destroy();
    assert.equal(wheel({ deltaY: 100 }).defaultPrevented, false);
    assert.deepEqual(changes, []);
  });
});
