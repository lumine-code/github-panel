"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
// Ported from pulsar-edit/github test/models/author.test.js.
const {
  default: Author,
  nullAuthor,
  NO_REPLY_GITHUB_EMAIL,
} = require("../../lib/models/author.js");

describe("Author", () => {
  it("recognizes the no-reply GitHub email address", () => {
    const a0 = new Author("foo@bar.com", "Eh");
    assert.equal(a0.isNoReply(), false);

    const a1 = new Author(NO_REPLY_GITHUB_EMAIL, "Whatever");
    assert.equal(a1.isNoReply(), true);
  });

  it("distinguishes authors with a GitHub handle", () => {
    const a0 = new Author("foo@bar.com", "Eh", "handle");
    assert.equal(a0.hasLogin(), true);

    const a1 = new Author("other@bar.com", "Nah");
    assert.equal(a1.hasLogin(), false);
  });

  it("implements matching by email address", () => {
    const a0 = new Author("same@same.com", "Zero");
    const a1 = new Author("same@same.com", "One");
    const a2 = new Author("same@same.com", "Two", "two");
    const a3 = new Author("different@same.com", "Three");

    assert.equal(a0.matches(a1), true);
    assert.equal(a0.matches(a2), true);
    assert.equal(a0.matches(a3), false);
    assert.equal(a0.matches(nullAuthor), false);
  });

  it("creates the correct avatar urls", () => {
    const a0 = new Author("same@same.com", "Zero");
    const a1 = new Author("0000000+testing@users.noreply.github.com", "One");
    const a2 = new Author("", "Blank Email");
    const a3 = new Author(null, "Null Email");

    assert.equal(
      a0.getAvatarUrl(),
      "https://avatars.githubusercontent.com/u/e?email=same%40same.com&s=32",
    );
    assert.equal(a1.getAvatarUrl(), "https://avatars.githubusercontent.com/u/0000000?s=32");
    assert.equal(a2.getAvatarUrl(), "");
    assert.equal(a3.getAvatarUrl(), "");
    assert.equal(nullAuthor.getAvatarUrl(), "");
  });

  it("returns name and email as a string", () => {
    const a0 = new Author("same@same.com", "Zero");
    assert.equal(a0.toString(), "Zero <same@same.com>");
  });

  it("returns name, email, and login as a string", () => {
    const a0 = new Author("same@same.com", "Zero", "handle");
    assert.equal(a0.toString(), "Zero <same@same.com> @handle");
  });

  it("compares names by alphabetical order", () => {
    const a0 = new Author("same@same.com", "Zero");
    const a1 = new Author("same@same.com", "One");
    const a2 = new Author("same@same.com", "Two", "two");

    assert.equal(Author.compare(a0, a0), 0);
    assert.equal(Author.compare(a0, a1), 1);
    assert.equal(Author.compare(a1, a2), -1);
    assert.equal(Author.compare(a0, nullAuthor), 1);
  });

  it("returns null author as a string", () => {
    assert.equal(nullAuthor.toString(), "null author");
  });

  it("assumes 2 null authors are equal", () => {
    assert.equal(nullAuthor.matches(nullAuthor), true);
  });

  it("assumes nullAuthors are never present", () => {
    assert.equal(nullAuthor.isPresent(), false);
  });

  it("assumes nullAuthors are never new", () => {
    assert.equal(nullAuthor.isNew(), false);
  });

  it("assumes nullAuthors don't have logins", () => {
    assert.equal(nullAuthor.hasLogin(), false);
    assert.equal(nullAuthor.getLogin(), null);
  });

  it("assumes nullAuthors don't use a no reply email", () => {
    assert.equal(nullAuthor.isNoReply(), false);
  });
});
