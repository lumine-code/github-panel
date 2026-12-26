const { it } = require("node:test");
const assert = require("node:assert/strict");
const { mapDiscovery } = require("../../lib/discovery");

it("keeps a bounded discovery window full and preserves selection order", async () => {
  const entries = Array.from({ length: 100 }, (_, i) => i);
  const gate = Promise.withResolvers();
  const started = [];
  let active = 0;
  const result = mapDiscovery(entries, async (i) => {
    started.push(i);
    assert.ok(++active <= 5);
    if (i === 0) await gate.promise;
    else await Promise.resolve();
    active--;
    return i;
  });
  assert.deepEqual(started, entries.slice(0, 5));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started.length, entries.length);
  gate.resolve();
  assert.deepEqual(await result, entries);
});

it("releases a cancelled caller before non-cancellable reads finish and abandons queued work", async (t) => {
  const request = new AbortController();
  const pending = Promise.withResolvers();
  const visit = t.mock.fn(() => pending.promise);
  const result = mapDiscovery(new Array(100), visit, request.signal);
  request.abort();
  await assert.rejects(result, (error) => error === request.signal.reason);
  pending.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(mapDiscovery([1], visit, request.signal), { name: "AbortError" });
  assert.equal(visit.mock.callCount(), 5);
});

it("stops scheduling work after a failed read", async (t) => {
  const pending = Promise.withResolvers();
  const failure = new Error("Cannot read local context");
  const visit = t.mock.fn((i) => (i === 0 ? Promise.reject(failure) : pending.promise));
  await assert.rejects(
    mapDiscovery(
      Array.from({ length: 100 }, (_, i) => i),
      visit,
    ),
    (error) => error === failure,
  );
  pending.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(visit.mock.callCount(), 5);
});
