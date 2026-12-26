/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, View, flushViews, createViewHost } from "../../spec/helpers/etch.js";
import { makeTabbable, TabbableButton, TabbableSummary } from "../../lib/views/tabbable.js";
import TabGroup from "../../lib/tab-group.js";

describe("Tabbable native controls", () => {
  let container, root, tabGroup, commands, registries;

  beforeEach(() => {
    container = document.createElement("div");
    globalThis.attachToDOM(container);
    root = createViewHost(container);
    tabGroup = new TabGroup();
    commands = new lumine.commands.constructor();
    commands.attach(container);
    registries = [commands];
  });

  afterEach(async () => {
    await flushViews(async () => root.destroy());
    for (const registry of registries) registry.destroy();
    container.remove();
  });

  it("renders dialog button labels from JSX children and an explicit children prop", async () => {
    await flushViews(async () =>
      root.update(
        <div>
          <TabbableButton tabGroup={tabGroup} commands={commands}>
            Cancel
          </TabbableButton>
          <TabbableButton tabGroup={tabGroup} commands={commands} children="Publish" />
        </div>,
      ),
    );
    const buttons = container.querySelectorAll("button");
    assert.deepEqual(
      Array.from(buttons, (button) => button.textContent),
      ["Cancel", "Publish"],
    );
    assert.equal(buttons[0].parentElement, buttons[1].parentElement);
    assert.equal(buttons[0].parentElement.children.length, 2);
    assert.equal(buttons[0].tabIndex, -1);
    assert.ok(buttons[0].children.length === 0);
  });

  it("updates button text and the native disabled state without replacing the control", async (t) => {
    const clicked = t.mock.fn();
    const buttonView = (label, disabled) => (
      <TabbableButton
        tabGroup={tabGroup}
        commands={commands}
        children={label}
        disabled={disabled}
        onClick={clicked}
      />
    );
    await flushViews(async () => root.update(buttonView("Publish", true)));
    const button = container.querySelector("button");
    assert.equal(button.disabled, true);
    button.click();
    assert.equal(clicked.mock.callCount(), 0);

    await flushViews(async () => root.update(buttonView("Publishing…", false)));
    assert.equal(container.querySelector("button"), button);
    assert.equal(button.textContent, "Publishing…");
    assert.equal(button.disabled, false);
    button.click();
    assert.equal(clicked.mock.callCount(), 1);
  });

  it("renders Advanced as the direct summary and preserves native details toggling", async () => {
    await flushViews(async () =>
      root.update(
        <details>
          <TabbableSummary tabGroup={tabGroup} commands={commands}>
            Advanced
          </TabbableSummary>
          <p>Remote configuration</p>
        </details>,
      ),
    );
    const details = container.querySelector("details");
    const summary = details.querySelector(":scope > summary");
    assert.notEqual(summary, null);
    assert.equal(summary.textContent, "Advanced");
    assert.equal(details.firstElementChild, summary);
    assert.equal(details.open, false);
    summary.click();
    assert.equal(details.open, true);
    summary.click();
    assert.equal(details.open, false);
  });

  it("routes focus commands between controls and releases them on destruction", async () => {
    await flushViews(async () =>
      root.update(
        <div>
          <TabbableButton tabGroup={tabGroup} commands={commands} autofocus>
            Cancel
          </TabbableButton>
          <TabbableButton tabGroup={tabGroup} commands={commands}>
            Publish
          </TabbableButton>
        </div>,
      ),
    );
    const [cancel, publish] = container.querySelectorAll("button");
    tabGroup.autofocus();
    assert.equal(document.activeElement, cancel);
    await commands.dispatch(cancel, "core:focus-next");
    assert.equal(document.activeElement, publish);
    await commands.dispatch(publish, "core:focus-previous");
    assert.equal(document.activeElement, cancel);

    await flushViews(async () => root.destroy());
    assert.equal(commands.canDispatch(cancel, "core:focus-next"), false);
    assert.equal(commands.canDispatch(publish, "core:focus-previous"), false);
    assert.ok(tabGroup.nodesByElement.size === 0);
  });

  it("binds class controls to their DOM root and refreshes a changed command registry", async () => {
    class FocusControl extends View {
      constructor(props, children) {
        super(props, children);
        this.initialize();
      }
      render() {
        return (
          <div>
            <button ref={this.props.refElement.setter} tabIndex={this.props.tabIndex}>
              Owner
            </button>
          </div>
        );
      }
      focus() {
        this.element.querySelector("button").focus();
      }
    }
    const TabbableControl = makeTabbable(FocusControl, {
      rootRefProp: "refElement",
      passCommands: true,
    });
    let view;
    const controls = (registry) => (
      <div>
        <TabbableControl
          tabGroup={tabGroup}
          commands={registry}
          ref={(control) => (view = control)}
        />
        <TabbableButton tabGroup={tabGroup} commands={registry}>
          Publish
        </TabbableButton>
      </div>
    );
    await flushViews(async () => root.update(controls(commands)));
    const [owner, publish] = container.querySelectorAll("button");
    const control = view.elementRef.get();
    assert.equal(view.rootRef.get(), owner);
    assert.equal(tabGroup.nodesByElement.has(control), true);
    await commands.dispatch(owner, "core:focus-next");
    assert.equal(document.activeElement, publish);

    const replacement = new lumine.commands.constructor();
    replacement.attach(container);
    registries.push(replacement);
    await flushViews(async () => root.update(controls(replacement)));
    assert.equal(control.props.commands, replacement);
    assert.equal(commands.canDispatch(owner, "core:focus-next"), false);
    assert.equal(replacement.canDispatch(owner, "core:focus-next"), true);
    await replacement.dispatch(publish, "core:focus-previous");
    assert.equal(document.activeElement, owner);

    const retainedView = view;
    await flushViews(async () => root.destroy());
    retainedView.rootRef.setter(document.createElement("button"));
    assert.equal(replacement.canDispatch(owner, "core:focus-next"), false);
    assert.equal(replacement.canDispatch(retainedView.rootRef.get(), "core:focus-next"), false);
    assert.ok(tabGroup.nodesByElement.size === 0);
  });
});
