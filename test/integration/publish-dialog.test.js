/** @babel */
import { describe, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { createViewModel } from "../../spec/helpers/etch.js";
import CreateDialogController from "../../lib/controllers/create-dialog-controller.js";
import { dialogRequests } from "../../lib/controllers/dialogs-controller.js";

describe("GitHub publish folder choice", () => {
  let controller;
  const root = path.join(os.tmpdir(), "github-publish-dialog");

  function dialog(params) {
    controller = createViewModel(CreateDialogController, {
      config: lumine.config,
      request: dialogRequests.publish(params),
      user: { id: "owner" },
    });
    return controller;
  }

  afterEach(() => {
    controller?.destroy();
    for (const buffer of [
      controller?.repoName,
      controller?.localPath,
      controller?.sourceRemoteName,
    ])
      buffer?.destroy();
  });

  it("requires an explicit choice when several folders were selected", () => {
    const directories = [path.join(root, "first"), path.join(root, "second")];
    const view = dialog({ directories });
    view.repoName.setText("remote-name");
    assert.equal(view.localPath.isEmpty(), true);
    assert.equal(view.acceptIsEnabled(), false);
    view.didSelectPublishDirectory({ value: directories[1] });
    assert.equal(view.localPath.getText(), directories[1]);
    assert.equal(view.repoName.getText(), "remote-name");
    assert.equal(view.acceptIsEnabled(), true);
  });

  it("keeps the explicit local folder when the remote repository is renamed", () => {
    const directory = path.join(root, "selected");
    const view = dialog({ localDir: directory });
    view.repoName.setText("different-github-name");
    assert.equal(view.localPath.getText(), directory);
    assert.equal(view.render().props.pathEditable, false);
  });

  it("makes the local path editable only for a manual folder choice", () => {
    const view = dialog({ pathEditable: true });
    assert.equal(view.render().props.pathEditable, true);
    view.localPath.setText(path.join(root, "manual"));
    assert.equal(view.repoName.getText(), "manual");
  });
});
