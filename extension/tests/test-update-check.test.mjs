// Cek versi extension terhadap build terbaru di server (About + peringatan "Update available").
import assert from "node:assert/strict";
import test from "node:test";
import { runModule } from "./helpers/bundle.mjs";

const U = await import("../src/shared/update-check.ts");
const endpoint = "https://ojol.jnck.pl/api/extension/info";
const gameTab = { id: "extension", frameId: 0, url: "https://www.kampungsebelah.com/kampung" };

test("compareVersions/updateState: SemVer numerik, versi tidak valid = unknown", () => {
  assert.equal(U.compareVersions("4.0.0", "4.0.0"), 0);
  assert.ok(U.compareVersions("4.0.9", "4.0.10") < 0, "numerik, bukan leksikal");
  assert.ok(U.compareVersions("4.10.0", "4.9.9") > 0);
  assert.ok(U.compareVersions("3.99.99", "4.0.0") < 0);
  assert.equal(U.compareVersions("4.0", "4.0.0"), null);
  assert.equal(U.updateState("4.0.0", "4.1.0"), "outdated");
  assert.equal(U.updateState("4.1.0", "4.1.0"), "current");
  assert.equal(U.updateState("4.2.0", "4.1.0"), "current", "build lokal lebih baru tidak dianggap outdated");
  assert.equal(U.updateState("4.0.0", "latest"), "unknown");
  assert.equal(U.updateState("", "4.0.0"), "unknown");
});

test("parseServerInfo/parseUpdateCache: data server tidak tepercaya divalidasi", () => {
  assert.equal(U.parseServerInfo({ version: "4.1.0" }), "4.1.0");
  assert.equal(U.parseServerInfo({ version: "4.1.0<script>" }), null);
  assert.equal(U.parseServerInfo({ version: 4 }), null);
  assert.equal(U.parseServerInfo(null), null);
  assert.deepEqual(U.parseUpdateCache({ latest: "4.1.0", checkedAt: 5 }), { latest: "4.1.0", checkedAt: 5 });
  assert.equal(U.parseUpdateCache({ latest: "4.1.0" }), null);
  assert.equal(U.parseUpdateCache({ latest: "x", checkedAt: 5 }), null);
});

function background(fetchInfo, cached) {
  let listener;
  const storage = new Map(cached ? [[U.UPDATE_CACHE_KEY, cached]] : []);
  const calls = [];
  const event = { addListener() {} };
  runModule("entrypoints/background.ts", {
    AbortSignal,
    fetch: (url, options) => { calls.push({ url, options }); return fetchInfo(); },
    chrome: {
      runtime: { id: "extension", onMessage: { addListener(fn) { listener = fn; } }, onConnect: event },
      storage: {
        local: {
          get: async (key) => ({ [key]: storage.get(key) }),
          set: async (entries) => Object.entries(entries).forEach(([k, v]) => storage.set(k, v))
        }
      },
      tabs: { onRemoved: event, onReplaced: event, onUpdated: event }
    }
  });
  const message = { type: "ks_extension_latest" };
  return {
    request: (sender = gameTab) => new Promise((resolve) => listener(message, sender, resolve)),
    accepts: (sender) => listener(message, sender, () => {}),
    calls,
    storage
  };
}

test("background ks_extension_latest: ambil versi server, cache di storage, serentak berbagi satu request", async () => {
  const client = background(async () => ({ ok: true, json: async () => ({ version: "4.1.0" }) }));
  const results = await Promise.all([client.request(), client.request()]);
  results.push(await client.request());
  assert.deepEqual(results.map((r) => r.latest), ["4.1.0", "4.1.0", "4.1.0"]);
  assert.equal(client.calls.length, 1, "request kedua & ketiga dari cache/inflight");
  assert.equal(client.calls[0].url, endpoint);
  assert.equal(client.calls[0].options.credentials, "omit");
  assert.equal(client.storage.get(U.UPDATE_CACHE_KEY).latest, "4.1.0", "popup membaca cache yang sama");
});

test("background ks_extension_latest: offline / respons invalid memakai cache terakhir; tanpa cache = null", async () => {
  const stale = { latest: "4.0.5", checkedAt: 0 };
  const offline = background(async () => { throw new Error("offline"); }, stale);
  assert.deepEqual({ ...(await offline.request()) }, stale);
  const invalid = background(async () => ({ ok: true, json: async () => ({ version: "nope" }) }), stale);
  assert.deepEqual({ ...(await invalid.request()) }, stale);
  const notBuilt = background(async () => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.equal(await notBuilt.request(), null);
});

test("background ks_extension_latest: hanya frame utama halaman game milik extension ini", () => {
  const client = background(async () => ({ ok: true, json: async () => ({ version: "4.1.0" }) }));
  assert.equal(client.accepts(gameTab), true);
  assert.equal(client.accepts({ ...gameTab, frameId: 2 }), undefined, "iframe ditolak");
  assert.equal(client.accepts({ ...gameTab, id: "other" }), undefined, "extension lain ditolak");
  assert.equal(client.accepts({ ...gameTab, url: "https://example.com/" }), undefined, "origin lain ditolak");
});
