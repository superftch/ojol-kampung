import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKOFF_MS, PING_MS, PRESENCE_URL, SHARED_SKIP_MS, STORAGE_ENABLED, STORAGE_LAST, createPresence, isPresenceEnabled
} from "../src/features/presence/content.ts";
import { importGraph } from "./helpers/analysis.mjs";

function env({ stored = {}, status = 200 } = {}) {
  let clock = 1_000_000;
  let seq = 0;
  const timers = new Map();
  const storage = { ...stored };
  const fetched = [];
  let listener = null;
  let removed = 0;
  const presence = createPresence({
    storageGet: async (keys) => Object.fromEntries(keys.filter((k) => k in storage).map((k) => [k, storage[k]])),
    storageSet: (items) => Object.assign(storage, items),
    onStorageChanged: (fn) => { listener = fn; return () => { listener = null; removed++; }; },
    fetchStatus: async (url) => { fetched.push(url); return typeof status === "function" ? status() : status; },
    now: () => clock,
    random: () => 0,
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => timers.delete(h)
  });
  const flush = () => new Promise((r) => setImmediate(r));
  async function fire(ms) {
    const entry = [...timers].find(([, t]) => t.ms === ms);
    assert.ok(entry, `timer ${ms} ms terjadwal`);
    timers.delete(entry[0]);
    entry[1].fn();
    await flush(); await flush();
  }
  return {
    presence, timers, storage, fetched, fire, flush,
    advance: (ms) => { clock += ms; },
    change: (changes, area = "local") => listener?.(changes, area),
    get listening() { return listener !== null; },
    get removed() { return removed; }
  };
}

test("presence: aktif bawaan, hanya false eksplisit yang mematikan", () => {
  assert.equal(isPresenceEnabled(undefined), true);
  assert.equal(isPresenceEnabled(true), true);
  assert.equal(isPresenceEnabled("false"), true);
  assert.equal(isPresenceEnabled(false), false);
});

test("presence: ping awal lalu berkala ke /api/chat?toa=0, dilewati bila tab lain baru ping", async () => {
  const e = env();
  e.presence.start();
  await e.flush();
  assert.deepEqual([...e.timers.values()].map((t) => t.ms).sort((a, b) => a - b), [3000, PING_MS]);

  await e.fire(3000);
  assert.deepEqual(e.fetched, [PRESENCE_URL]);
  assert.equal(e.storage[STORAGE_LAST], 1_000_000, "waktu ping dibagi lewat storage");

  // Tab lain baru saja ping (< 35 dtk): siklus ini dilewati tetapi tetap dijadwalkan ulang.
  e.advance(SHARED_SKIP_MS - 1);
  await e.fire(PING_MS);
  assert.equal(e.fetched.length, 1);
  assert.equal(e.timers.size, 1);
  e.advance(2);
  await e.fire(PING_MS);
  assert.equal(e.fetched.length, 2);
});

test("presence: 401/403 menjeda 5 menit; dimatikan dari popup tidak ping; stop melepas semuanya", async () => {
  const e = env({ status: 401 });
  e.presence.start();
  await e.flush();
  await e.fire(3000);
  assert.equal(e.fetched.length, 1);
  e.advance(SHARED_SKIP_MS + 1);
  await e.fire(PING_MS);
  assert.equal(e.fetched.length, 1, "masih dalam backoff");
  e.advance(BACKOFF_MS);
  await e.fire(PING_MS);
  assert.equal(e.fetched.length, 2);

  // Mematikan dari popup (perubahan storage area lain diabaikan)
  e.change({ [STORAGE_ENABLED]: { newValue: false } }, "sync");
  assert.equal(e.presence.enabled, true);
  e.change({ [STORAGE_ENABLED]: { newValue: false } });
  assert.equal(e.presence.enabled, false);
  e.advance(SHARED_SKIP_MS + BACKOFF_MS);
  await e.fire(PING_MS);
  assert.equal(e.fetched.length, 2);
  // Dinyalakan lagi: backoff direset dan langsung ping
  e.change({ [STORAGE_ENABLED]: { newValue: true } });
  await e.flush(); await e.flush();
  assert.equal(e.fetched.length, 3);

  e.presence.stop();
  assert.equal(e.timers.size, 0);
  assert.equal(e.listening, false);
  assert.equal(e.removed, 1);
});

test("presence: setelan tersimpan false mencegah ping; stop sebelum storage menjawab tidak menjadwalkan apa pun", async () => {
  const off = env({ stored: { [STORAGE_ENABLED]: false } });
  off.presence.start();
  await off.flush();
  await off.fire(3000);
  assert.equal(off.fetched.length, 0);

  const early = env();
  early.presence.start();
  early.presence.stop();
  await early.flush();
  assert.equal(early.timers.size, 0);
});

test("presence dimuat entrypoint content untuk semua halaman game", () => {
  const { graph } = importGraph({ content: "src/entrypoints/content.ts" });
  assert.ok(graph.get("entrypoints/content.ts")?.has("features/presence/content.ts"));
});
