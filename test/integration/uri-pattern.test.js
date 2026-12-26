/** @babel */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import URIPattern from "../../lib/lumine/uri-pattern.js";
import { getDataFromGithubUrl } from "../../lib/views/issueish-link.js";

// The real PaneItem patterns registered by the item classes. These route every
// `lumine-github://` workspace item, so the WHATWG-URL migration of URIPattern
// must keep matching them and capturing the same params.
const ISSUEISH_PATTERN =
  "lumine-github://issueish/{host}/{owner}/{repo}/{issueishNumber}?workdir={workingDirectory}";
const REVIEWS_PATTERN = "lumine-github://reviews/{host}/{owner}/{repo}/{number}?workdir={workdir}";
const TAB_PATTERN = "lumine-github://dock-item/github";

describe("URIPattern (WHATWG URL migration)", () => {
  it("matches an issueish-detail URI and decodes its captured params", () => {
    // buildURI encodes the workdir, so use an encoded value with a separator and
    // a space to prove the query value is decoded on the way back out.
    const workingDirectory = "C:\\Users\\me\\my repo";
    const uri =
      "lumine-github://issueish/github.com/example/project/1807?workdir=" +
      encodeURIComponent(workingDirectory);

    const match = new URIPattern(ISSUEISH_PATTERN).matches(uri);
    assert.equal(match.ok(), true);
    assert.deepEqual(match.getParams(), {
      host: "github.com",
      owner: "example",
      repo: "project",
      issueishNumber: "1807",
      workingDirectory,
    });
  });

  it("matches a reviews URI and captures its params", () => {
    const uri =
      "lumine-github://reviews/github.com/example/project/42?workdir=" +
      encodeURIComponent("/home/me/repo");

    const match = new URIPattern(REVIEWS_PATTERN).matches(uri);
    assert.equal(match.ok(), true);
    assert.deepEqual(match.getParams(), {
      host: "github.com",
      owner: "example",
      repo: "project",
      number: "42",
      workdir: "/home/me/repo",
    });
  });

  it("matches the static dock-item tab URI exactly", () => {
    const pattern = new URIPattern(TAB_PATTERN);
    assert.equal(pattern.matches("lumine-github://dock-item/github").ok(), true);
    assert.equal(pattern.matches("lumine-github://dock-item/other").ok(), false);
  });

  it("does not match a URI aimed at a different host segment", () => {
    const match = new URIPattern(ISSUEISH_PATTERN).matches(
      "lumine-github://reviews/github.com/example/project/1?workdir=/x",
    );
    assert.equal(match.ok(), false);
  });

  it("captures a splat of trailing path segments", () => {
    const pattern = new URIPattern("lumine-github://host/root/{segments...}");
    const match = pattern.matches("lumine-github://host/root/foo/bar/baz");
    assert.equal(match.ok(), true);
    assert.deepEqual(match.getParams(), { segments: ["foo", "bar", "baz"] });
  });

  it("captures a single query value but rejects a repeated one", () => {
    const pattern = new URIPattern("lumine-github://hostname?q={value}");
    assert.deepEqual(pattern.matches("lumine-github://hostname?q=foo").getParams(), {
      value: "foo",
    });
    assert.equal(pattern.matches("lumine-github://hostname?q=one&q=two").ok(), false);
  });

  it("captures repeated query values with a splat", () => {
    const pattern = new URIPattern("lumine-github://hostname?q={value...}");
    const match = pattern.matches("lumine-github://hostname?q=one&q=two");
    assert.equal(match.ok(), true);
    assert.deepEqual(match.getParams(), { value: ["one", "two"] });
  });

  it("returns a non-match instead of throwing on unparseable input", () => {
    const pattern = new URIPattern(ISSUEISH_PATTERN);
    assert.equal(pattern.matches("not a url").ok(), false);
    assert.equal(pattern.matches(null).ok(), false);
    assert.equal(pattern.matches(undefined).ok(), false);
  });
});

describe("getDataFromGithubUrl (WHATWG URL migration)", () => {
  it("extracts owner/repo/type/number from a github issue or PR URL", () => {
    assert.deepEqual(getDataFromGithubUrl("https://github.com/example/project/pull/1807"), {
      hostname: "github.com",
      repoOwner: "example",
      repoName: "project",
      type: "pull",
      issueishNumber: 1807,
    });
  });

  it("yields empty fields without throwing for an unparseable URL", () => {
    const data = getDataFromGithubUrl("not a url");
    assert.equal(data.hostname, "");
    assert.equal(isNaN(data.issueishNumber), true);
  });
});
