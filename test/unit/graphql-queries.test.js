"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const queries = require("../../lib/graphql/queries.js");

test("exposes every Relay operation text as an extracted query string", () => {
  assert.equal(typeof queries.remoteContainerQuery, "string");
  assert.match(queries.remoteContainerQuery, /query remoteContainerQuery/);
  assert.equal(typeof queries.createRepositoryMutation, "string");
  assert.equal(typeof queries.issueishDetailContainerQuery, "string");
});

test("leaves existing queries intact until all Relay operations are readable", (t) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const os = require("node:os");
  const extract = require("../../scripts/extract-queries");
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), "extract-queries-"));
  t.after(() => fs.rmSync(lib, { force: true, recursive: true }));
  const source = path.join(lib, "model", "__generated__");
  const output = path.join(lib, "graphql", "queries.js");
  fs.mkdirSync(source, { recursive: true });
  fs.mkdirSync(path.dirname(output));
  fs.writeFileSync(output, "previous");
  const preserved = (reason) => {
    assert.throws(() => extract(lib), reason);
    assert.equal(fs.readFileSync(output, "utf8"), "previous");
  };
  const emit = (file, text) => {
    const params = { name: "sample", operationKind: "query", text };
    const target = path.join(source, file + ".graphql.js");
    fs.writeFileSync(target, "module.exports = " + JSON.stringify({ params }));
    return target;
  };
  preserved(/No Relay operations/);
  const query = "query sample { viewer { login } }";
  emit("sample", query);
  const broken = emit("missing", null);
  preserved(/Missing operation/);
  fs.unlinkSync(broken);
  const duplicate = emit("duplicate", "query sample { viewer { id } }");
  preserved(/Conflicting Relay operations/);
  fs.unlinkSync(duplicate);
  assert.deepEqual(extract(lib), ["sample"]);
  assert.equal(require(output).sample, query);
});
