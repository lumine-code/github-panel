"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/branch.test.js.
const { default: Branch, nullBranch } = require("../../lib/models/branch.js");

describe("Branch", () => {
  it("creates a branch with no upstream", () => {
    const b = new Branch("feature");
    assert.equal(b.getName(), "feature");
    assert.equal(b.getShortRef(), "feature");
    assert.equal(b.getFullRef(), "refs/heads/feature");
    assert.equal(b.getRemoteName(), "");
    assert.equal(b.getRemoteRef(), "");
    assert.equal(b.getShortRemoteRef(), "");
    assert.equal(b.getSha(), "");
    assert.equal(b.getUpstream().isPresent(), false);
    assert.equal(b.getPush().isPresent(), false);
    assert.equal(b.isHead(), false);
    assert.equal(b.isDetached(), false);
    assert.equal(b.isRemoteTracking(), false);
    assert.equal(b.isPresent(), true);
  });

  it("creates a branch with an upstream", () => {
    const upstream = new Branch("upstream");
    const b = new Branch("feature", upstream);
    assert.equal(b.getUpstream(), upstream);
    assert.equal(b.getPush(), upstream);
  });

  it("creates a branch with separate upstream and push destinations", () => {
    const upstream = new Branch("upstream");
    const push = new Branch("push");
    const b = new Branch("feature", upstream, push);
    assert.equal(b.getUpstream(), upstream);
    assert.equal(b.getPush(), push);
  });

  it("creates a head branch", () => {
    const b = new Branch("current", nullBranch, nullBranch, true);
    assert.equal(b.isHead(), true);
  });

  it("creates a detached branch", () => {
    const b = Branch.createDetached("master~2");
    assert.equal(b.isDetached(), true);
    assert.equal(b.getFullRef(), "");
  });

  it("creates a remote tracking branch", () => {
    const b = Branch.createRemoteTracking(
      "refs/remotes/origin/feature",
      "origin",
      "refs/heads/feature",
    );
    assert.equal(b.isRemoteTracking(), true);
    assert.equal(b.getFullRef(), "refs/remotes/origin/feature");
    assert.equal(b.getShortRemoteRef(), "feature");
    assert.equal(b.getRemoteName(), "origin");
    assert.equal(b.getRemoteRef(), "refs/heads/feature");
  });

  it("getShortRef() truncates the refs/<type> prefix from a ref", () => {
    assert.equal(new Branch("refs/heads/feature").getShortRef(), "feature");
    assert.equal(new Branch("heads/feature").getShortRef(), "feature");
    assert.equal(new Branch("feature").getShortRef(), "feature");
  });

  it("getFullRef() reconstructs the full ref name", () => {
    assert.equal(new Branch("refs/heads/feature").getFullRef(), "refs/heads/feature");
    assert.equal(new Branch("heads/feature").getFullRef(), "refs/heads/feature");
    assert.equal(new Branch("feature").getFullRef(), "refs/heads/feature");

    const r0 = Branch.createRemoteTracking(
      "refs/remotes/origin/feature",
      "origin",
      "refs/heads/feature",
    );
    assert.equal(r0.getFullRef(), "refs/remotes/origin/feature");
    const r1 = Branch.createRemoteTracking(
      "remotes/origin/feature",
      "origin",
      "refs/heads/feature",
    );
    assert.equal(r1.getFullRef(), "refs/remotes/origin/feature");
    const r2 = Branch.createRemoteTracking("origin/feature", "origin", "refs/heads/feature");
    assert.equal(r2.getFullRef(), "refs/remotes/origin/feature");
  });

  it("getRemoteName() returns the name of a remote", () => {
    assert.equal(
      Branch.createRemoteTracking("origin/master", "origin", "refs/heads/master").getRemoteName(),
      "origin",
    );
    assert.equal(
      Branch.createRemoteTracking("origin/master", undefined, "refs/heads/master").getRemoteName(),
      "",
    );
  });

  it("getRemoteRef() returns the name of the remote ref", () => {
    assert.equal(
      Branch.createRemoteTracking("origin/master", "origin", "refs/heads/master").getRemoteRef(),
      "refs/heads/master",
    );
    assert.equal(
      Branch.createRemoteTracking("origin/master", "origin", undefined).getRemoteRef(),
      "",
    );
  });
});
