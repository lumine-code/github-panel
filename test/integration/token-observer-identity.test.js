/** @babel */
import { describe, beforeEach, afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { Emitter } from "lumine";
import GitHubTabContainer from "../../lib/containers/github-tab-container.js";
import CommentDecorationsContainer from "../../lib/containers/comment-decorations-container.js";
import RemoteSet from "../../lib/models/remote-set.js";
import { getEndpoint } from "../../lib/models/endpoint.js";
import { createViewModel, createViewHost, flushViews, h } from "../../spec/helpers/etch.js";

function deferred() {
  let resolve;
  const promise = new Promise((complete) => (resolve = complete));
  return { promise, resolve };
}

function remote(name, endpoint) {
  return {
    getName: () => name,
    getEndpoint: () => endpoint,
    getEndpointOrDotcom: () => endpoint,
    isGithubRepo: () => true,
    isPresent: () => true,
    getProtocol: () => "https",
    getSlug: () => `${name}/repo`,
  };
}

describe("token observer account identity", () => {
  let element, host, container, emitter;
  const firstEndpoint = getEndpoint("first.example");
  const secondEndpoint = getEndpoint("second.example");
  const firstAccount = firstEndpoint.getLoginAccount();
  const secondAccount = secondEndpoint.getLoginAccount();
  const firstRemote = remote("first", firstEndpoint);
  const secondRemote = remote("second", secondEndpoint);
  const allRemotes = new RemoteSet([firstRemote, secondRemote]);
  const branches = {
    getHeadBranch: () => ({ getPush: () => ({ getRemoteName: () => "first" }) }),
  };

  beforeEach(() => {
    emitter = new Emitter();
    element = document.createElement("div");
    globalThis.attachToDOM(element);
    host = createViewHost(element);
  });

  afterEach(async () => {
    await host.destroy();
    await container?.destroy();
    emitter.dispose();
    element.remove();
  });

  for (const kind of ["tab", "comment decorations"]) {
    function makeRenderer(loginModel, renderToken) {
      if (kind === "tab") {
        const repository = { isLoading: () => false };
        container = createViewModel(GitHubTabContainer, { loginModel, repository });
        container.renderToken = renderToken;
        return (currentRemote) =>
          container.renderRepositoryData({
            repository,
            allRemotes: new RemoteSet(
              Array.from(allRemotes, (existing) =>
                existing.getName() === currentRemote.getName() ? currentRemote : existing,
              ),
            ),
            branches,
            selectedRemoteName: currentRemote.getName(),
          });
      }
      container = createViewModel(CommentDecorationsContainer, { loginModel });
      container.renderWithToken = (token, { repoData }) => renderToken(token, repoData);
      return (currentRemote) =>
        container.renderWithLocalRepositoryData({
          branches,
          remotes: allRemotes,
          currentRemote,
        });
    }

    it(`clears the ${kind} token on an account switch and ignores a late previous-account read`, async (t) => {
      const oldRead = deferred();
      const currentRead = deferred();
      const plans = new Map([
        [firstAccount, [Promise.resolve("first-token"), oldRead.promise]],
        [secondAccount, [currentRead.promise]],
      ]);
      const loginModel = {
        onDidUpdate: (callback) => emitter.on("did-update", callback),
        getToken: t.mock.fn((account) => plans.get(account).shift()),
      };
      const uses = [];
      const render = makeRenderer(loginModel, (token, repoData) => {
        const account = repoData.currentRemote.getEndpoint().getLoginAccount();
        uses.push({ account, token });
        return h("output", {}, token || "pending");
      });

      await flushViews(() => host.update(render(firstRemote)));
      assert.equal(element.textContent, "first-token");
      await flushViews(() => emitter.emit("did-update"));
      assert.equal(element.textContent, "first-token");

      await flushViews(() => host.update(render(secondRemote)));
      assert.ok(
        loginModel.getToken.mock.calls.some((call) =>
          isDeepStrictEqual(call.arguments, [secondAccount]),
        ),
      );
      assert.equal(element.textContent, "pending");
      assert.equal(
        uses.some(({ account, token }) => account === secondAccount && token === "first-token"),
        false,
      );

      oldRead.resolve("late-first-token");
      await flushViews(() => {});
      assert.equal(element.textContent, "pending");
      assert.equal(
        uses.some(
          ({ account, token }) => account === secondAccount && token === "late-first-token",
        ),
        false,
      );
      assert.equal(
        uses.some(({ token }) => token === "late-first-token"),
        false,
      );

      currentRead.resolve("second-token");
      await flushViews(() => {});
      assert.equal(element.textContent, "second-token");
      assert.deepEqual(uses.at(-1), { account: secondAccount, token: "second-token" });
    });

    it(`retains the ${kind} token when repository metadata changes within the same account`, async (t) => {
      const nextRead = deferred();
      const loginModel = {
        onDidUpdate: (callback) => emitter.on("did-update", callback),
        getToken: t.mock.fn(
          (
            (values) => () =>
              values.shift()
          )([
            Promise.resolve("accepted-token"),
            nextRead.promise,
            Promise.resolve("accepted-token"),
          ]),
        ),
      };
      const render = makeRenderer(loginModel, (token) => h("output", {}, token || "pending"));
      await flushViews(() => host.update(render(firstRemote)));
      const output = element.querySelector("output");
      await flushViews(() => emitter.emit("did-update"));
      const updatedRemote = remote("first", getEndpoint("first.example"));
      await flushViews(() => host.update(render(updatedRemote)));
      assert.equal(element.querySelector("output"), output);
      assert.equal(element.textContent, "accepted-token");
      assert.equal(
        loginModel.getToken.mock.calls
          .map((call) => call.arguments)
          .every(([account]) => account === firstAccount),
        true,
      );
      nextRead.resolve("accepted-token");
      await flushViews(() => {});
      assert.equal(element.textContent, "accepted-token");
    });
  }
});
