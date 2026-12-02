import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../background.js", import.meta.url), "utf8");
const endpoint = "https://ojol.jnck.pl/api/extension/config/diving";
const cacheKey = "ks_diving_ota_config";
const divingTab = { id: "extension", frameId: 0, url: "https://www.kampungsebelah.com/diving" };

function background(fetchConfig, cached) {
  let listener;
  const storage = new Map(cached ? [[cacheKey, cached]] : []);
  const calls = [];
  const event = { addListener() {} };
  runInNewContext(source, {
    AbortSignal,
    fetch: (url, options) => {
      calls.push({ url, options });
      return fetchConfig();
    },
    chrome: {
      runtime: {
        id: "extension",
        onMessage: { addListener(fn) { listener = fn; } },
        onConnect: event
      },
      storage: {
        local: {
          get: async (key) => ({ [key]: storage.get(key) }),
          set: async (entries) => Object.entries(entries).forEach(([key, value]) => storage.set(key, value))
        }
      },
      tabs: { onRemoved: event, onReplaced: event, onUpdated: event }
    }
  });
  const message = { type: "ks_diving_get_config", url: "https://example.com" };
  return {
    request: () => new Promise(resolve => listener(message, divingTab, resolve)),
    accepts: (sender) => listener(message, sender, () => {}),
    calls,
    storage
  };
}

test("OTA: permintaan serentak berbagi refresh dan memakai cache lokal", async () => {
  const client = background(async () => ({
    ok: true,
    json: async () => ({ schemaVersion: 1, shellCount: 72, unused: "discard" })
  }));
  const results = await Promise.all([client.request(), client.request()]);
  results.push(await client.request());
  assert.deepEqual(results.map(config => config.shellCount), [72, 72, 72]);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].url, endpoint);
  assert.equal(client.calls[0].options.credentials, "omit");
  assert.deepEqual(Object.keys(client.storage.get(cacheKey).config), ["schemaVersion", "shellCount"]);
});

test("OTA: JSON invalid dan API offline mempertahankan cache terakhir", async () => {
  const cache = { config: { schemaVersion: 1, shellCount: 80 }, fetchedAt: 0 };
  const invalid = background(async () => ({
    ok: true,
    json: async () => ({ schemaVersion: 2, shellCount: 8000 })
  }), cache);
  const offline = background(async () => { throw new Error("offline"); }, cache);
  assert.equal((await invalid.request()).shellCount, 80);
  assert.equal((await offline.request()).shellCount, 80);
  assert.equal(invalid.storage.get(cacheKey), cache);
});

test("OTA: daftar skip memuat koordinat dan menolak aturan rusak tanpa menimpa cache", async () => {
  const rule = { hari: "2026-12-02", i: 36, x: 207.2, z: -451.1, d: 46.6 };
  const fresh = background(async () => ({
    ok: true,
    json: async () => ({ schemaVersion: 1, shellCount: 72, skipShells: [rule] })
  }));
  assert.equal(JSON.stringify((await fresh.request()).skipShells), JSON.stringify([rule]));
  const cached = { ...fresh.storage.get(cacheKey), fetchedAt: 0 };
  const failed = background(async () => ({
    ok: true,
    json: async () => ({ schemaVersion: 1, shellCount: 72, skipShells: [{ ...rule, x: null }] })
  }), cached);
  assert.equal(await failed.request(), cached.config);
});

test("OTA: API offline tanpa cache memberi kesempatan pada default dan menolak sender lain", async () => {
  const client = background(async () => { throw new Error("offline"); });
  assert.equal(client.accepts({ ...divingTab, frameId: 1 }), undefined);
  assert.equal(client.accepts({ ...divingTab, url: "https://www.kampungsebelah.com/diving-extra" }), undefined);
  assert.equal(client.calls.length, 0);
  assert.equal(await client.request(), null);
  assert.equal(client.storage.has(cacheKey), false);
});
