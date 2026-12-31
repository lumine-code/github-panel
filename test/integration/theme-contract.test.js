const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("GitHub panel theme roles", () => {
  let stylesheet;
  let container;

  beforeEach(() => {
    stylesheet = lumine.themes.requireStylesheet(
      path.join(__dirname, "../..", "styles", "main.css"),
    );
    container = document.createElement("div");
    container.style.cssText =
      "--accent-indicator-color: rgb(10,20,30); --accent-background-color: rgb(40,50,60); --accent-foreground-color: rgb(230,240,250); --button-background-color-selected: rgb(100,110,120); --text-color: rgb(70,80,90);";
    globalThis.attachToDOM(container);
  });

  afterEach(() => {
    container.remove();
    stylesheet.dispose();
  });

  it("paints the commit avatar stack's theme colors around the images", async () => {
    const module = require("../../lib/views/timeline-items/commit-view");
    const commit = new module.BareCommitView({
      commit: {
        sha: "0123456789abcdef",
        messageHeadlineHTML: "Update the project",
        author: { name: "Author" },
        committer: { name: "Committer" },
      },
    });
    container.className = "github-panel-PrTimeline";
    container.style.cssText += ";position:fixed;left:-500px;width:300px";
    container.style.setProperty("--base-background-color", "rgb(10,20,30)");
    container.appendChild(commit.element);

    try {
      const images = container.querySelectorAll(".commit-author > .author-avatar > img");
      assert.deepEqual(
        [...images].map((image) => image.title),
        ["Author", "Committer"],
      );
      assert.ok(getComputedStyle(images[0].parentElement).boxShadow.includes("rgb(10, 20, 30)"));
      assert.equal(getComputedStyle(images[0]).boxShadow, "none");
      assert.equal(getComputedStyle(images[0]).backgroundColor, "rgba(0, 0, 0, 0)");
      const [author, committer] = [...images].map((image) => image.parentElement);
      assert.equal(author.offsetWidth, 20);
      assert.equal(committer.offsetLeft - author.offsetLeft, 21);
      assert.equal(committer.getBoundingClientRect().left - author.getBoundingClientRect().left, 4);
      assert.equal(getComputedStyle(author.parentElement).pointerEvents, "none");
      assert.equal(getComputedStyle(committer).pointerEvents, "auto");
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      assert.equal(getComputedStyle(committer).transitionProperty, reduced ? "none" : "translate");
    } finally {
      await commit.destroy();
    }
  });

  it("keeps resolved review references readable without fading their child controls", () => {
    container.style.setProperty("--text-color-subtle", "rgb(100,110,120)");
    container.innerHTML =
      '<details class="resolved"><summary class="github-panel-Review-reference"><span class="github-panel-Review-file">source.js</span></summary></details>';
    const reference = container.querySelector("summary");
    assert.equal(getComputedStyle(reference).opacity, "1");
    assert.equal(getComputedStyle(reference).color, "rgb(100, 110, 120)");
  });

  it("colors the GitHub loading mark and its ring from the current theme accent", () => {
    container.innerHTML =
      '<div class="github-panel-Loader"><span class="github-panel-Spinner"></span></div>';
    const spinner = container.querySelector(".github-panel-Spinner");
    const mark = () => getComputedStyle(spinner, "::before");
    const ring = () => getComputedStyle(spinner, "::after");

    assert.equal(mark().color, "rgb(10, 20, 30)");
    assert.equal(ring().borderRightColor, "rgb(10, 20, 30)");

    container.style.setProperty("--accent-indicator-color", "rgb(80, 100, 120)");
    assert.equal(mark().color, "rgb(80, 100, 120)");
    assert.equal(ring().borderRightColor, "rgb(80, 100, 120)");
  });

  it("keeps the rotating loading ring within the spinner's scroll range", () => {
    container.style.cssText = "width:48px;height:48px;font-size:24px;overflow:auto";
    const spinner = document.createElement("span");
    spinner.className = "github-panel-Spinner";
    spinner.style.display = "block";
    container.append(spinner);
    assert.equal(spinner.offsetWidth, 48);
    assert.equal(spinner.offsetHeight, 48);
    const rings = spinner.getAnimations({ subtree: true });
    assert.equal(rings.length, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 2);
    for (const ring of rings) ring.pause();
    for (const time of [0, 500, 1000, 1500, 48500]) {
      for (const ring of rings) ring.currentTime = time;
      assert.equal(container.scrollWidth, container.clientWidth);
      assert.equal(container.scrollHeight, container.clientHeight);
    }
  });

  it("pauses loading and refresh while the containing dock is collapsed", () => {
    container.className = "lumine-dock-content-wrapper";
    container.innerHTML =
      '<span class="github-panel-Spinner"></span><div class="github-panel-Reviews-topHeader"><button class="icon icon-repo-sync refreshing"></button></div>';
    const active = () =>
      container.getAnimations({ subtree: true }).filter((a) => a.playState === "running");
    const before = active();
    assert.equal(before.length, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 3);
    container.inert = true;
    assert.equal(active().length, 0);
    container.inert = false;
    const after = active();
    assert.equal(after.length, before.length);
    assert.ok(
      before.every((a) => after.includes(a)),
      "resume the existing animations",
    );
  });

  it("centers the loader both directly in the pane host and inside the GitHub content", async () => {
    const module = require("../../lib/views/loading-view");
    const LoadingView = module.default || module;
    const loader = new LoadingView();
    const host = document.createElement("div");
    host.className = "github-panel-PaneItemHost-github";
    host.style.cssText = "width: 320px; height: 240px";
    container.appendChild(host);
    host.appendChild(loader.element);

    const expectCentered = () => {
      const mark = loader.element.querySelector(".github-panel-Spinner").getBoundingClientRect();
      const pane = host.getBoundingClientRect();
      assert.ok(Math.abs(mark.x + mark.width / 2 - (pane.x + pane.width / 2)) < 1);
      assert.ok(Math.abs(mark.y + mark.height / 2 - (pane.y + pane.height / 2)) < 1);
    };

    try {
      expectCentered();
      const panel = document.createElement("div");
      panel.className = "github-panel-GitHub";
      const content = document.createElement("div");
      content.className = "github-panel-GitHub-content";
      panel.appendChild(content);
      host.appendChild(panel);
      content.appendChild(loader.element);
      expectCentered();
    } finally {
      await loader.destroy();
    }
  });

  it("pairs focused owner options and keeps focus indicators independent of button fills", () => {
    container.innerHTML =
      '<input><div class="github-panel-RepositoryHome-owner"><div class="Select__option Select__option--is-focused">Owner</div></div><button class="github-panel-Dialog--insetButton">Focus</button><div class="github-panel-Review github-panel-Review--highlight"></div>';
    const option = getComputedStyle(container.querySelector(".Select__option"));
    assert.equal(option.color, "rgb(230, 240, 250)");
    assert.equal(option.backgroundColor, "rgb(40, 50, 60)");
    const button = container.querySelector("button");
    container.querySelector("input").focus();
    button.focus();
    assert.equal(button.matches(":focus-visible"), true);
    assert.equal(getComputedStyle(button).borderTopColor, "rgb(10, 20, 30)");
    assert.equal(
      getComputedStyle(container.querySelector(".github-panel-Review")).borderTopColor,
      "rgb(10, 20, 30)",
    );
  });

  it("uses a readable foreground on info-colored tooltips", () => {
    container.style.setProperty("--background-color-info", "rgb(40,50,60)");
    container.style.setProperty("--text-color-on-info", "rgb(230,240,250)");
    container.style.setProperty("--base-background-color", "rgb(100,110,120)");
    container.innerHTML =
      '<div class="github-panel-PrComment"><div class="js-suggested-changes-blob"><span class="tooltipped" aria-label="Description"></span></div></div>';
    const tooltip = getComputedStyle(container.querySelector(".tooltipped"), "::after");
    assert.equal(tooltip.color, "rgb(230, 240, 250)");
    assert.equal(tooltip.backgroundColor, "rgb(40, 50, 60)");
  });

  it("preserves outline and shadow theme rings on the add-reaction button", () => {
    container.innerHTML =
      '<input type="text"><button class="btn github-panel-EmojiReactions-add">Add reaction</button>';
    const button = container.querySelector("button");
    container.querySelector("input").focus();
    button.focus();
    assert.equal(button.matches(":focus-visible"), true);
    for (const [declarations, ringProperty] of [
      ["outline: 2px solid rgb(10, 20, 30); box-shadow: none", "outlineColor"],
      ["outline: none; box-shadow: 0 0 0 2px rgb(10, 20, 30)", "boxShadow"],
    ]) {
      const theme = lumine.styles.addStyleSheet(
        `.btn:focus-visible { border-color: rgb(10, 20, 30); ${declarations}; }`,
      );
      try {
        const style = getComputedStyle(button);
        assert.ok(style[ringProperty].includes("rgb(10, 20, 30)"));
        assert.equal(style.borderTopColor, "rgb(10, 20, 30)");
      } finally {
        theme.dispose();
      }
    }
  });

  it("uses Git status colors for review diff lines instead of diagnostic colors", () => {
    container.style.setProperty("--text-color-removed", "rgb(140,30,20)");
    container.style.setProperty("--text-color-error", "rgb(10,20,180)");
    container.style.setProperty("--background-color-error", "rgb(20,30,190)");
    container.innerHTML = '<div class="github-panel-Review-diffLine is-deleted">Removed</div>';
    const removed = container.firstElementChild;
    const before = [getComputedStyle(removed).color, getComputedStyle(removed).backgroundColor];
    container.style.setProperty("--text-color-error", "rgb(1,2,3)");
    container.style.setProperty("--background-color-error", "rgb(4,5,6)");
    assert.deepEqual(
      [getComputedStyle(removed).color, getComputedStyle(removed).backgroundColor],
      before,
    );
    container.style.setProperty("--text-color-removed", "rgb(30,140,40)");
    assert.notEqual(getComputedStyle(removed).color, before[0]);
    assert.notEqual(getComputedStyle(removed).backgroundColor, before[1]);
  });
});
