/** @babel */
/** @jsx h */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { h, flushViews, createViewHost } from "../../spec/helpers/etch.js";
import OpenIssueishDialog from "../../lib/views/open-issueish-dialog.js";
import CreateDialogController from "../../lib/controllers/create-dialog-controller.js";
import os from "node:os";
import path from "node:path";

describe("GitHub issue dialog presentation", () => {
  let host, root, view, request, bindings;

  beforeEach((t) => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    host = document.createElement("div");
    document.body.append(host);
    root = createViewHost(host);
    bindings = lumine.keymaps.add(
      "github-dialog-presentation-spec",
      lumine.keymaps.readKeymap(path.join(import.meta.dirname, "../../keymaps/main.json")),
    );
    request = {
      accept: t.mock.fn(async () => undefined),
      cancel: t.mock.fn(),
    };
  });

  afterEach(async () => {
    await flushViews(async () => root.destroy());
    host.remove();
    bindings.dispose();
  });

  function render(inProgress = false, error = null) {
    return flushViews(async () =>
      root.update(
        <OpenIssueishDialog
          ref={(instance) => (view = instance)}
          workspace={lumine.workspace}
          commands={lumine.commands}
          environment={{}}
          request={request}
          inProgress={inProgress}
          error={error}
        />,
      ),
    );
  }

  it("preserves the URL and focus through busy and failed states with consistent action order", async () => {
    await render();
    const url = "https://github.com/lumine-code/lumine/issues/1";
    await flushViews(async () => view.url.setText(url));
    const form = document.querySelector(".github-panel-Dialog");
    const input = form.querySelector("lumine-text-editor[mini]");
    const editor = input.getModel();
    const [cancel, accept] = form.querySelectorAll(".dialog-actions button");
    assert.equal(form.getAttribute("role"), "dialog");
    assert.equal(form.getAttribute("aria-label"), "Open Issue or Pull Request");
    assert.equal(input.getAttribute("aria-label"), "Issue or pull request URL");
    assert.equal(form.closest("lumine-panel").classList.contains("dialog-panel"), true);
    assert.equal(cancel.textContent, "Cancel");
    assert.equal(accept.textContent, "Open Issue or Pull Request");
    assert.ok(accept.matches(".icon.icon-git-pull-request"), "Use the bundled pull request glyph");
    assert.equal(getComputedStyle(cancel.parentElement).flexDirection, "row");
    input.focus();
    await lumine.commands.dispatch(input, "core:focus-next");
    assert.equal(document.activeElement, cancel);
    await lumine.commands.dispatch(cancel, "core:focus-previous");
    assert.equal(input.hasFocus(), true);

    await render(true);
    assert.equal(form.querySelector("lumine-text-editor"), input);
    assert.equal(editor.isReadOnly(), true);
    assert.equal(input.hasFocus(), true);
    assert.equal(accept.disabled, true);
    assert.equal(cancel.disabled, true);
    await lumine.commands.dispatch(input, "core:cancel");
    assert.equal(request.cancel.mock.callCount(), 0);
    await lumine.commands.dispatch(input, "core:confirm");
    assert.equal(request.accept.mock.callCount(), 0);

    await render(false, new Error("The issue could not be opened"));
    assert.equal(editor.isReadOnly(), false);
    assert.equal(editor.getText(), url);
    assert.ok(
      form.querySelector(".dialog-status").textContent.includes("The issue could not be opened"),
    );
    assert.equal(accept.disabled, false);
    await lumine.commands.dispatch(input, "core:confirm");
    assert.deepEqual(globalThis.callArgs(request.accept), [[url]]);
    await flushViews(async () => root.destroy());
    assert.equal(editor.isDestroyed(), true);
  });

  it("locks every publish field while pending and preserves the complete form for retry", async (t) => {
    lumine.packages.loadPackage("github-panel");
    let controller;
    const localPath = path.join(os.tmpdir(), "github-dialog-repository");
    request.identifier = "publish";
    request.getParams = () => ({ localDir: localPath, pathEditable: true });
    const user = { id: "owner", login: "example", organizations: { edges: [] } };
    const publish = (inProgress = false, error = null) =>
      flushViews(async () =>
        root.update(
          <CreateDialogController
            ref={(instance) => (controller = instance)}
            workspace={lumine.workspace}
            commands={lumine.commands}
            config={lumine.config}
            environment={{}}
            request={request}
            user={user}
            inProgress={inProgress}
            error={error}
          />,
        ),
      );
    await publish();
    const form = document.querySelector(".github-panel-Dialog");
    assert.equal(form.querySelector(".dialog-title").textContent, "Publish GitHub repository");
    const inputs = [...form.querySelectorAll("lumine-text-editor[mini]")];
    const editors = inputs.map((input) => input.getModel());
    assert.deepEqual(
      inputs.map((input) => input.getAttribute("aria-label")),
      ["Repository name", "Local path", "Source remote name"],
    );
    const owner = form.querySelector(".github-panel-RepositoryHome-owner");
    owner.click();
    await flushViews(async () => {});
    const popup = document.querySelector(".select-box-context-view");
    assert.notEqual(popup, null);
    assert.notEqual(form.closest("lumine-panel").style.display, "none");
    assert.equal(request.cancel.mock.callCount(), 0);
    popup.querySelector('[role="option"]').click();
    await flushViews(async () => {});
    owner.focus();
    lumine.keymaps.handleKeyboardEvent(
      lumine.keymaps.constructor.buildKeydownEvent("Tab", { target: owner }),
    );
    await flushViews(async () => {});
    assert.equal(inputs[0].hasFocus(), true);
    let chooseFolder;
    t.mock.method(
      lumine.window,
      "pickFolder",
      globalThis.mockResult.value(new Promise((resolve) => (chooseFolder = resolve))),
    );
    const originalHasFocus = document.hasFocus;
    const windowFocused = t.mock.method(document, "hasFocus", () => false);
    form.querySelector(".github-panel-Dialog-rightBumper").click();
    inputs[0].dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    assert.notEqual(form.closest("lumine-panel").style.display, "none");
    assert.equal(request.cancel.mock.callCount(), 0);
    chooseFolder([localPath]);
    await flushViews(async () => {});
    windowFocused.mock.mockImplementation(originalHasFocus);
    await flushViews(async () => controller.repoName.setText("published-name"));
    await publish(true);
    assert.equal(
      editors.every((editor) => editor.isReadOnly()),
      true,
    );
    assert.equal(
      [...form.querySelectorAll('input[type="radio"]')].every((radio) => radio.disabled),
      true,
    );
    assert.ok(form.querySelector(".dialog-status").textContent.includes("Publishing repository"));
    assert.equal(form.querySelector("button.btn-primary").disabled, true);

    await publish(false, new Error("Repository already exists"));
    assert.equal(
      editors.every((editor) => !editor.isReadOnly()),
      true,
    );
    assert.equal(controller.localPath.getText(), localPath);
    assert.equal(controller.repoName.getText(), "published-name");
    assert.ok(
      form.querySelector(".dialog-status").textContent.includes("Repository already exists"),
    );
    await lumine.commands.dispatch(inputs[0], "core:confirm");
    assert.equal(request.accept.mock.callCount(), 1);
    const submitted = request.accept.mock.calls.at(-1).arguments[0];
    assert.equal(submitted.name, "published-name");
    assert.equal(submitted.localPath, localPath);
    assert.equal(submitted.sourceRemoteName, "origin");
    assert.equal(submitted.ownerID, "owner");
    owner.focus();
    lumine.keymaps.handleKeyboardEvent(
      lumine.keymaps.constructor.buildKeydownEvent("Escape", { target: owner }),
    );
    assert.equal(request.cancel.mock.callCount(), 1);
  });

  it("dismisses an idle outside click but preserves a pending request", async () => {
    await render(true);
    const form = document.querySelector(".github-panel-Dialog");
    const panel = lumine.workspace
      .getModalPanels()
      .find((item) => item.getElement().contains(form));
    const outside = document.createElement("button");
    document.body.append(outside);
    const clickOutside = async () => {
      outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    };
    try {
      await clickOutside();
      assert.equal(panel.isVisible(), true);
      assert.equal(request.cancel.mock.callCount(), 0);
      await render(false);
      await clickOutside();
      assert.equal(panel.isVisible(), false);
      assert.equal(request.cancel.mock.callCount(), 1);
    } finally {
      outside.remove();
    }
  });
});
