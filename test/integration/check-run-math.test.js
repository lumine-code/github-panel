const { describe, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

describe("GitHub check run Markdown", () => {
  const url = "https://github.com/owner/repository/issues/42";
  const issueLink = `<a class="issue-link" href="${url}" data-url="${url}">`;
  let view;

  afterEach(async () => {
    await view?.destroy();
    view = null;
  });

  function checkRun(summary) {
    const { BareCheckRunView } = require("../../lib/views/check-run-view");
    view = new BareCheckRunView({
      checkRun: { name: "Example", status: "COMPLETED", conclusion: "SUCCESS", summary },
    });
    globalThis.attachToDOM(view.element);
    return view.element.querySelector(".github-panel-PrStatuses-list-item-summary");
  }

  function markdownView(props) {
    const GithubDotcomMarkdown = require("../../lib/views/github-dotcom-markdown").default;
    view = new GithubDotcomMarkdown(props);
    globalThis.attachToDOM(view.element);
    return view.element;
  }

  it("typesets a sanitized summary while retaining relative links, code and prices", async () => {
    const root = checkRun(
      [
        "See [results](./results.md) for $x_1$.",
        "",
        "$$\\frac{a}{b}$$",
        "",
        "`$literal$` costs $5 or $10.",
        "",
        '<span onclick="ignored()">Kept</span><script>ignored()</script>',
      ].join("\n"),
    );
    assert.equal(root.querySelector("script, [onclick]"), null);
    await globalThis.conditionPromise(
      () => root.querySelector(".lumine-math-display svg path"),
      "check run display equation",
      15000,
    );
    assert.ok(root.querySelector('.lumine-math-inline[data-tex="x_1"] svg path'));
    assert.equal(root.querySelectorAll(".lumine-math").length, 2);
    assert.equal(root.querySelector("a").getAttribute("href"), "./results.md");
    assert.equal(root.querySelector("code").textContent, "$literal$");
    assert.ok(root.textContent.includes("costs $5 or $10."));
    assert.ok(root.textContent.includes("Kept"));
    assert.equal(root.querySelector("script, [onclick], [data-mjx-error]"), null);
  });

  it("forwards clicks on equation glyphs to the surrounding issue link", async (t) => {
    const handleClickEvent = t.mock.fn((event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    const root = markdownView({ markdown: `See ${issueLink}$x$</a>.`, handleClickEvent });
    const glyph = () => root.querySelector(".issue-link .lumine-math svg path");
    await globalThis.conditionPromise(glyph, "linked check run equation", 15000);
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    root.addEventListener("click", (click) => click.preventDefault(), { once: true });
    glyph().dispatchEvent(event);
    globalThis.assertCalledWith(handleClickEvent, event, url);
  });

  it("shows ordinary summaries synchronously without typesetting prices or code", async (t) => {
    const batch = t.mock.method(lumine.tools.math, "renderBatch");
    const root = checkRun("**Total** $5 to $10.\n\n~~~text\n$x$\n~~~");
    assert.equal(root.querySelector("strong").textContent, "Total");
    assert.equal(root.querySelector("pre code").textContent.trim(), "$x$");
    await globalThis.flushMicrotasks();
    assert.equal(batch.mock.callCount(), 0);
  });

  it("leaves GitHub-rendered HTML with issue links, mentions and dollar signs intact", async (t) => {
    const batch = t.mock.method(lumine.tools.math, "renderBatch");
    const html = `<p>${issueLink}#42</a> <a class="user-mention" href="/user">@user</a> $x$</p>`;
    const root = markdownView({ html });
    await globalThis.flushMicrotasks();
    assert.equal(root.querySelector("p").textContent, "#42 @user $x$");
    assert.equal(root.querySelector(".issue-link").dataset.url, url);
    assert.equal(root.querySelector(".user-mention").getAttribute("href"), "/user");
    assert.equal(root.querySelector(".lumine-math"), null);
    assert.equal(batch.mock.callCount(), 0);
  });

  it("reuses unchanged summaries and discards late results after a refresh or teardown", async (t) => {
    const jobs = [];
    t.mock.method(lumine.tools.math, "renderBatch", (_batch, { signal }) => {
      const request = Promise.withResolvers();
      jobs.push({ signal, ...request });
      return request.promise;
    });
    const markdown = "**Result** $x$";
    const root = markdownView({ markdown });
    assert.ok(root.textContent.includes("Result"));
    await view.update({ markdown, className: "refreshed" });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].signal.aborted, false);

    await view.update({ html: "<em>GitHub HTML</em>" });
    assert.equal(jobs[0].signal.aborted, true);
    assert.equal(root.querySelector("em").textContent, "GitHub HTML");
    await view.update({ markdown });
    assert.equal(jobs.length, 2);
    const output = (text) => [{ kind: "math", svg: `<svg><text>${text}</text></svg>` }];
    jobs[1].resolve(output("Current"));
    await globalThis.conditionPromise(
      () => root.querySelector("svg text")?.textContent === "Current",
      "replacement equation",
    );
    jobs[0].resolve(output("Late"));
    await globalThis.flushMicrotasks();
    await view.update({ markdown });
    assert.equal(jobs.length, 2);
    assert.equal(root.querySelector("svg text").textContent, "Current");

    await view.update({ markdown: "$z$" });
    const update = t.mock.method(view, "updateState");
    await view.destroy();
    assert.equal(jobs[2].signal.aborted, true);
    jobs[2].reject(new Error("Late failure"));
    await globalThis.flushMicrotasks();
    assert.equal(update.mock.callCount(), 0);
  });
});
