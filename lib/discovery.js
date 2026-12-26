// Match the background lanes in the shared Git host. Do not enqueue an
// entire workspace ahead of interactive work, even if core owns the I/O.
const DISCOVERY_WIDTH = 5;

async function mapDiscovery(items, visit, signal) {
  signal?.throwIfAborted();
  const results = new Array(items.length);
  let next = 0;
  let failed = false;
  async function worker() {
    try {
      while (!failed && !signal?.aborted && next < items.length) {
        const index = next++;
        results[index] = await visit(items[index]);
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  }
  const workers = Array.from({ length: Math.min(DISCOVERY_WIDTH, items.length) }, worker);
  await waitForSignal(Promise.all(workers), signal);
  return results;
}

// Some operations, including registry path discovery, are shared with core.
// Stop waiting immediately and let the existing owner finish in-flight work.
function waitForSignal(promise, signal) {
  const source = Promise.resolve(promise);
  if (!signal) return source;
  if (signal.aborted) {
    source.catch(() => {});
    return Promise.reject(signal.reason || new Error("Activation cancelled"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let aborted;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", aborted);
      callback(value);
    };
    aborted = () => finish(reject, signal.reason || new Error("Activation cancelled"));
    signal.addEventListener("abort", aborted, {
      once: true,
    });
    source.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
}

module.exports = { mapDiscovery, waitForSignal };
