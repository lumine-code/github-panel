/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
// Ported from pulsar-edit/github test/models/remote.test.js.
import Remote, { nullRemote } from "../../lib/models/remote.js";

describe("Remote", () => {
  it("detects and extracts information from GitHub repository URLs", () => {
    const urls = [
      ["git@github.com:example/project.git", "ssh"],
      ["git@github.com:/example/project.git", "ssh"],
      ["https://github.com/example/project.git", "https"],
      ["https://git:pass@github.com/example/project.git", "https"],
      ["git://github.com/example/project", "git"],
      ["ssh://git@github.com/example/project.git", "ssh"],
      ["ssh://alice@github.com:2222/example/project.git", "ssh"],
    ];

    for (const [url, proto] of urls) {
      const remote = new Remote("origin", url);

      assert.equal(remote.isPresent(), true);
      assert.equal(remote.getName(), "origin");
      assert.equal(remote.getNameOr("else"), "origin");
      assert.equal(remote.getUrl(), url);
      assert.equal(remote.isGithubRepo(), true);
      assert.equal(remote.getDomain(), "github.com");
      assert.equal(remote.getProtocol(), proto);
      assert.equal(remote.getOwner(), "example");
      assert.equal(remote.getRepo(), "project");
      assert.equal(remote.getSlug(), "example/project");
    }
  });

  it("detects non-GitHub remotes", () => {
    const urls = [
      "git@gitlab.com:example/project.git",
      "example/project",
      "ssh+https://github.com/example/project.git",
      "ssh://git@github.com:example/project.git",
      "https://notgithub.com/example/project.git",
      "https://github.com.example/example/project.git",
    ];

    for (const url of urls) {
      const remote = new Remote("origin", url);

      assert.equal(remote.isPresent(), true);
      assert.equal(remote.getName(), "origin");
      assert.equal(remote.getNameOr("else"), "origin");
      assert.equal(remote.getUrl(), url);
      assert.equal(remote.isGithubRepo(), false);
      assert.equal(remote.getDomain(), null);
      assert.equal(remote.getOwner(), null);
      assert.equal(remote.getRepo(), null);
      assert.equal(remote.getSlug(), null);
    }
  });

  it("may be created without a URL", () => {
    const remote = new Remote("origin");

    assert.equal(remote.isPresent(), true);
    assert.equal(remote.getName(), "origin");
    assert.equal(remote.getNameOr("else"), "origin");
    assert.equal(remote.getUrl(), undefined);
    assert.equal(remote.isGithubRepo(), false);
    assert.equal(remote.getDomain(), null);
    assert.equal(remote.getOwner(), null);
    assert.equal(remote.getRepo(), null);
    assert.equal(remote.getSlug(), null);
  });

  it("has a corresponding null object", () => {
    assert.equal(nullRemote.isPresent(), false);
    assert.equal(nullRemote.getName(), "");
    assert.equal(nullRemote.getUrl(), "");
    assert.equal(nullRemote.isGithubRepo(), false);
    assert.equal(nullRemote.getDomain(), null);
    assert.equal(nullRemote.getProtocol(), null);
    assert.equal(nullRemote.getOwner(), null);
    assert.equal(nullRemote.getRepo(), null);
    assert.equal(nullRemote.getSlug(), null);
    assert.equal(nullRemote.getNameOr("else"), "else");
    assert.equal(nullRemote.getEndpoint(), null);
    assert.equal(
      nullRemote.getEndpointOrDotcom().getGraphQLRoot(),
      "https://api.github.com/graphql",
    );
  });

  describe("getEndpoint", () => {
    it("accesses an Endpoint for the corresponding GitHub host", () => {
      const remote = new Remote("origin", "git@github.com:example/project.git");
      assert.equal(remote.getEndpoint().getGraphQLRoot(), "https://api.github.com/graphql");
    });

    it("returns null for non-GitHub URLs", () => {
      const elsewhere = new Remote("mirror", "https://me@bitbucket.org/team/repo.git");
      assert.equal(elsewhere.getEndpoint(), null);
    });
  });

  describe("getEndpointOrDotcom", () => {
    it("accesses the same Endpoint for the corresponding GitHub host", () => {
      const remote = new Remote("origin", "git@github.com:example/project.git");
      assert.equal(remote.getEndpointOrDotcom().getGraphQLRoot(), "https://api.github.com/graphql");
    });

    it("returns dotcom for non-GitHub URLs", () => {
      const elsewhere = new Remote("mirror", "https://me@bitbucket.org/team/repo.git");
      assert.equal(
        elsewhere.getEndpointOrDotcom().getGraphQLRoot(),
        "https://api.github.com/graphql",
      );
    });
  });
});
