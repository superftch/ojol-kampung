// serverFetch: request ke ojol.jnck.pl menyambung ulang sendiri saat server restart / tunnel putus sesaat.
import test from "node:test";
import assert from "node:assert/strict";
import { backoffDelay, serverFetch, ServerUnavailableError, isTransientStatus } from "../src/core/net.ts";

/** Jam palsu: sleep memajukan waktu, sehingga budget diuji tanpa menunggu. */
function harness(responses) {
  let clock = 0;
  const calls = [];
  const sleeps = [];
  const queue = [...responses];
  return {
    calls,
    sleeps,
    opts: {
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        const next = queue.shift();
        if (next instanceof Error) throw next;
        return new Response(JSON.stringify({ detail: `status ${next}` }), { status: next });
      },
      sleep: async (ms) => { sleeps.push(ms); clock += ms; },
      now: () => clock,
      random: () => 1
    }
  };
}

test("backoff grows exponentially, is capped, and keeps jitter in the upper half", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => backoffDelay(n, 1000, 8000, () => 1)), [1000, 2000, 4000, 8000, 8000, 8000]);
  assert.equal(backoffDelay(2, 1000, 8000, () => 0), 2000);
});

test("Cloudflare 520 on an idempotent request is retried until the server answers", async () => {
  const h = harness([520, 520, 200]);
  const res = await serverFetch("https://ojol.jnck.pl/x", { method: "POST", body: "{}" }, { timeoutMs: 1000, idempotent: true, ...h.opts });
  assert.equal(res.status, 200);
  assert.equal(h.calls.length, 3);
  assert.deepEqual(h.sleeps, [1000, 2000]);
  assert.equal(h.calls[2].init.body, "{}");
});

test("network errors on GET are retried", async () => {
  const h = harness([new TypeError("Failed to fetch"), 200]);
  const res = await serverFetch("https://ojol.jnck.pl/x", {}, { timeoutMs: 1000, ...h.opts });
  assert.equal(res.status, 200);
  assert.equal(h.calls.length, 2);
});

test("gives up with ServerUnavailableError once the retry budget is spent (no Cloudflare text)", async () => {
  const h = harness(Array(20).fill(520));
  await assert.rejects(
    serverFetch("https://ojol.jnck.pl/x", {}, { timeoutMs: 1000, budgetMs: 10_000, ...h.opts }),
    (error) => error instanceof ServerUnavailableError && error.status === 520 && !/cloudflare/i.test(error.message)
  );
  // 1 + 2 + 4 = 7 dtk; jeda berikutnya (8 dtk) melewati budget 10 dtk.
  assert.deepEqual(h.sleeps, [1000, 2000, 4000]);
  assert.equal(h.calls.length, 4);
});

test("non-idempotent POST is not retried when the server may have processed it", async () => {
  for (const failure of [520, 524, new TypeError("Failed to fetch")]) {
    const h = harness([failure, 200]);
    await assert.rejects(serverFetch("https://ojol.jnck.pl/x", { method: "POST" }, { timeoutMs: 1000, ...h.opts }), ServerUnavailableError);
    assert.equal(h.calls.length, 1);
  }
});

test("non-idempotent POST is retried when Cloudflare never reached the origin", async () => {
  const h = harness([521, 522, 200]);
  const res = await serverFetch("https://ojol.jnck.pl/x", { method: "POST" }, { timeoutMs: 1000, ...h.opts });
  assert.equal(res.status, 200);
  assert.equal(h.calls.length, 3);
});

test("application errors are returned as-is without retrying", async () => {
  for (const status of [400, 401, 403, 404, 409, 500, 503]) {
    assert.equal(isTransientStatus(status), false);
    const h = harness([status]);
    const res = await serverFetch("https://ojol.jnck.pl/x", {}, { timeoutMs: 1000, ...h.opts });
    assert.equal(res.status, status);
    assert.equal(h.calls.length, 1);
  }
});
