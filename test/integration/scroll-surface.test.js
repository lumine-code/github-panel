"use strict";
const { it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

function content(t, hostClass, scrollClass) {
  const styles = lumine.themes.requireStylesheet(path.resolve(__dirname, "../../styles/main.css"));
  t.after(() => styles.dispose());
  const parent = document.createElement("div");
  parent.className = hostClass;
  const port = document.createElement("div");
  port.className = scrollClass;
  parent.append(port);
  globalThis.attachToDOM(parent);
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = () => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = getComputedStyle(port).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  return { parent, rgba };
}

it("keeps the issue text on its panel color and leaves translucent hosts alone", (t) => {
  const { parent, rgba } = content(
    t,
    "github-panel-IssueishDetailView",
    "github-panel-IssueishDetailView-issueBody",
  );
  for (const [value, result] of [
    ["rgb(250 251 252)", [250, 251, 252, 255]],
    ["#172328", [23, 35, 40, 255]],
    ["rgb(13 17 20 / 40%)", [0, 0, 0, 0]],
    ["transparent", [0, 0, 0, 0]],
  ]) {
    parent.style.setProperty("--base-background-color", value);
    assert.deepEqual(rgba(), result);
  }
});

it("uses the current dock background for reviews and clears it after leaving the dock", (t) => {
  const { parent, rgba } = content(t, "github-panel-Reviews", "github-panel-Reviews-list");
  assert.deepEqual(rgba(), [0, 0, 0, 0]);
  parent.style.setProperty("--dock-scroll-background-color", "#162435");
  assert.deepEqual(rgba(), [22, 36, 53, 255]);
  parent.style.removeProperty("--dock-scroll-background-color");
  assert.deepEqual(rgba(), [0, 0, 0, 0]);
});
