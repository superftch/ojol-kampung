import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_NEEDS,
  CHARACTER_NEEDS,
  OJOL_NEEDS,
  clampCharThreshold,
  clampDraggedHudPos,
  clampRestoredHudPos,
  evaluateAllKebutuhan,
  gymWaitMs,
  meterLevel,
  parseKebutuhanConfig,
  parseKebutuhanResponse,
  parseOjolBarsResponse,
  parseUsahaList,
  pickBestShopItem,
  solveFotoShots,
  solveGymHolds,
  solveNampanPicks,
  sortByDistanceFromHome
} from "../src/features/kebutuhan/engine.ts";
import { fulfillCharacterNeed, fulfillOjolNeed } from "../src/features/kebutuhan/actions.ts";
import { runModule } from "./helpers/bundle.mjs";

test("Auto-Kebutuhan Engine (Karakter & Ojol) - Unit Tests", async (t) => {
  await t.test("parseKebutuhanResponse handles needs array and kondisi/bersih", () => {
    const parsed = parseKebutuhanResponse({
      enabled: true,
      asleep: false,
      needs: [
        { id: "makan", value: 42 },
        { id: "kesehatan", value: 88 },
        { id: "wc", value: 15 },
        { id: "__proto__", value: 1 },
        { id: "fisik", value: "70" }
      ],
      rumah: 33,
      bersih: { mandi: 1, mandiMaks: 2, sikat: "x", sikatMaks: 3 },
      kondisi: { bau: false, kebelet: true }
    });
    assert.equal(parsed.asleep, false);
    assert.deepEqual(parsed.needs, { makan: 42, kesehatan: 88, wc: 15, rumah: 33 });
    assert.equal(parsed.kondisi.kebelet, true);
    assert.deepEqual(parsed.bersih, { mandi: 1, mandiMaks: 2, sikatMaks: 3 });
    assert.deepEqual(parseKebutuhanResponse(null), { asleep: false, needs: {}, bersih: {}, kondisi: {} });
    assert.deepEqual(parseKebutuhanResponse({ needs: "rusak", bersih: [1], kondisi: "x" }).needs, {});
  });

  await t.test("evaluateAllKebutuhan returns empty when asleep", () => {
    const charData = { asleep: true, needs: { makan: 10, wc: 5 }, kondisi: { kebelet: true } };
    const ojolData = { trip: null, bars: { bensin: 5, kendaraan: 10, kuota: 5 } };
    assert.deepEqual(evaluateAllKebutuhan(charData, ojolData, { autoOjolNeeds: true }), []);
  });

  await t.test("evaluateAllKebutuhan evaluates both Ojol and Karakter needs", () => {
    const charData = {
      asleep: false,
      needs: { makan: 30, kesehatan: 90, fisik: 80, rekreasi: 80, kebersihan: 80, wc: 80, penampilan: 80, rumah: 80 },
      kondisi: { bau: false, kebelet: false }
    };
    const ojolData = { trip: null, bars: { bensin: 15, kendaraan: 80, kuota: 90 } };
    const queue = evaluateAllKebutuhan(charData, ojolData, { autoOjolNeeds: true, defaultCharThreshold: 50 });
    assert.deepEqual(queue.map((q) => q.resource), ["makan", "bensin"]);
    assert.equal(queue[0].priority, 50 - 30 + 7);
    assert.equal(queue[1].priority, 20 - 15 + 12);
  });

  await t.test("evaluateAllKebutuhan respects disabled needs and custom thresholds", () => {
    const charData = { needs: { makan: 30, rumah: 60 } };
    const queue = evaluateAllKebutuhan(charData, null, {
      enabledNeeds: { makan: false },
      thresholds: { rumah: 70 }
    });
    assert.deepEqual(queue.map((q) => q.resource), ["rumah"]);
  });

  await t.test("evaluateAllKebutuhan skips Ojol needs during active trip", () => {
    const charData = { asleep: false, needs: { makan: 90 }, kondisi: {} };
    const ojolData = { trip: { id: "trip-1" }, bars: { bensin: 10, kendaraan: 10, kuota: 10 } };
    assert.equal(evaluateAllKebutuhan(charData, ojolData, { autoOjolNeeds: true }).length, 0);
  });

  await t.test("evaluateAllKebutuhan forces wc/kebersihan when kebelet/bau is true", () => {
    const charData = { asleep: false, needs: { wc: 75, kebersihan: 75 }, kondisi: { kebelet: true, bau: true } };
    const resources = evaluateAllKebutuhan(charData, null, { defaultCharThreshold: 50 }).map((q) => q.resource);
    assert.ok(resources.includes("wc"));
    assert.ok(resources.includes("kebersihan"));
  });

  await t.test("solveNampanPicks picks balanced 5-group healthy items avoiding junk", () => {
    const items = [
      { id: "gorengan" }, { id: "mi-instan" }, { id: "nasi" }, { id: "ayam" },
      { id: "bayam" }, { id: "pisang" }, { id: "susu" }, { id: "es-sirup" }
    ];
    assert.deepEqual(solveNampanPicks(items, 5), ["nasi", "ayam", "bayam", "pisang", "susu"]);
    // Nama properti prototipe bukan golongan makanan; diisi terakhir.
    assert.deepEqual(solveNampanPicks(["constructor", "nasi"], 2), ["nasi", "constructor"]);
    assert.deepEqual(solveNampanPicks("rusak"), []);
  });

  await t.test("solveFotoShots & solveGymHolds compute exact target timings", () => {
    assert.deepEqual(solveFotoShots([2000, 1600], 600), [1100, 1000]);
    assert.deepEqual(solveGymHolds([{ fill: 1000, center: 0.7 }, { fill: 1400, center: 0.5 }]), [700, 700]);
    assert.deepEqual(solveGymHolds([null, { fill: "x" }]), [980, 980]);
    assert.equal(gymWaitMs([700, 700]), 2500);
    assert.equal(gymWaitMs([9000, 9000]), 15000);
    assert.equal(gymWaitMs([]), 0);
  });

  await t.test("pickBestShopItem chooses lowest cost per usable gain point", () => {
    const menu = [
      { id: "mahal", name: "Steak", priceMilli: 5000, service: true, rasa: { isi: { makan: 50 } } },
      { id: "hemat", name: "Nasi Uduk", priceMilli: 800, service: true, rasa: { isi: { makan: 40 } } },
      { id: "habis", name: "Bubur", priceMilli: 200, stock: 0, service: true, rasa: { isi: { makan: 40 } } },
      { id: "simpan", name: "Beras", priceMilli: 300, service: false, eaten: false, effects: { makan: 50 } },
      null,
      "string"
    ];
    const best = pickBestShopItem(menu, "makan", 40);
    assert.equal(best?.id, "hemat");
    assert.equal(pickBestShopItem(menu, "makan", 40, { maxPriceMilli: 500 }), null);
    assert.equal(pickBestShopItem([], "makan"), null);
    // Barang rumah memakai efek cadangan berdasarkan id.
    assert.equal(pickBestShopItem([{ item: "cat-tembok", priceMilli: 100 }], "rumah", 0)?.gain, 40);
  });

  await t.test("parseOjolBarsResponse handles /api/ojol shape", () => {
    const ojol = parseOjolBarsResponse({
      enabled: true, mitra: true, vehicle: "mobil", trip: null, bars: { bensin: 45, kendaraan: 70, kuota: 80 }
    });
    assert.equal(ojol.vehicle, "mobil");
    assert.deepEqual(ojol.bars, { bensin: 45, kendaraan: 70, kuota: 80 });
    assert.deepEqual(parseOjolBarsResponse({ vehicle: 5, bars: { bensin: "1" } }).bars, { bensin: null, kendaraan: null, kuota: null });
    assert.equal(parseOjolBarsResponse({ vehicle: 5 }).vehicle, "motor");
  });

  await t.test("parseKebutuhanConfig merges valid saved fields onto defaults", () => {
    const cfg = parseKebutuhanConfig({
      enabled: true, defaultCharThreshold: 40, minBalanceKoin: "9", enabledNeeds: { wc: false, hack: true }, extra: 1
    });
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.defaultCharThreshold, 40);
    assert.equal(cfg.minBalanceKoin, 5);
    assert.equal(cfg.enabledNeeds.wc, false);
    assert.equal(cfg.enabledNeeds.makan, true);
    assert.equal("hack" in cfg.enabledNeeds, false);
    assert.equal("extra" in cfg, false);
    assert.deepEqual(Object.keys(parseKebutuhanConfig(null).enabledNeeds), [...ALL_NEEDS]);
    assert.equal(clampCharThreshold("200"), 95);
    assert.equal(clampCharThreshold("abc"), 50);
    assert.equal(clampCharThreshold("3"), 10);
  });

  await t.test("HUD helpers: meter level and position clamping", () => {
    assert.equal(meterLevel(40, 50), "crit");
    assert.equal(meterLevel(60, 50), "warn");
    assert.equal(meterLevel(70, 50), "ok");
    const view = { width: 1000, height: 700 };
    assert.deepEqual(clampRestoredHudPos(5000, 5000, view), { left: 740, top: 600 });
    assert.deepEqual(clampRestoredHudPos(-5, -5, view), { left: 8, top: 8 });
    assert.deepEqual(clampDraggedHudPos(5000, 5000, 288, view), { left: 704, top: 640 });
  });

  await t.test("directory parsing and distance sort", () => {
    const usaha = parseUsahaList([{ item: "spbu-pertamina", x: 10, y: 0, plotId: "far" }, { item: "spbu-pertamina", x: 1, plotId: "near" }, { x: 0 }, "x"]);
    assert.deepEqual(usaha.map((u) => u.plotId), ["far", "near"]);
    assert.deepEqual(sortByDistanceFromHome(usaha, { x: 0, y: 0 }).map((u) => u.plotId), ["near", "far"]);
  });

  await t.test("CHARACTER_NEEDS and OJOL_NEEDS cover all 11 needs", () => {
    assert.equal(CHARACTER_NEEDS.length, 8);
    assert.equal(OJOL_NEEDS.length, 3);
  });
});

function fakeDeps(routes) {
  const calls = [];
  const respond = (method, url, body) => {
    calls.push({ method, url, body });
    const r = routes[`${method} ${url}`];
    const res = typeof r === "function" ? r(body) : r;
    return Promise.resolve(res ?? { ok: false, status: 404, data: null });
  };
  return {
    calls,
    deps: {
      get: (url) => respond("GET", url),
      post: (url, body) => respond("POST", url, body),
      sleep: async () => {},
      requestId: () => "rid"
    }
  };
}

test("Auto-Kebutuhan actions: fulfil needs through the injected API client", async (t) => {
  await t.test("bensin: nearest SPBU with plotId, datang -> isi -> pamit", async () => {
    const { calls, deps } = fakeDeps({
      "GET /api/kendaraan": { ok: true, status: 200, data: { items: [{ family: "motor", kode: "M1" }, { family: "mobil", kode: "C1" }] } },
      "GET /api/game/me": { ok: true, status: 200, data: { home: { x: 0, y: 0 }, balanceMilli: 9000 } },
      "GET /api/tujuan": {
        ok: true, status: 200,
        data: { usaha: [{ item: "spbu-pertamina", x: 1, y: 1 }, { item: "spbu-pertamina", x: 5, y: 5, plotId: "p-1", name: "SPBU A" }] }
      },
      "POST /api/spbu/p-1": (body) => ({ ok: true, status: 200, data: body.aksi === "isi" ? { item: "pertalite" } : {} })
    });
    const res = await fulfillOjolNeed(deps, "bensin", "mobil");
    assert.deepEqual(res, { success: true, detail: "SPBU A (pertalite)" });
    const spbuCalls = calls.filter((c) => c.url === "/api/spbu/p-1").map((c) => c.body.aksi);
    assert.deepEqual(spbuCalls, ["datang", "isi", "pamit"]);
    assert.equal(calls.find((c) => c.body?.aksi === "datang").body.kode, "C1");
  });

  await t.test("kuota: cheapest directory shop is chosen, ties randomized, and non-400/404 error reported", async () => {
    const { deps } = fakeDeps({
      "GET /api/game/me": { ok: true, status: 200, data: { home: { desa: "desa-utara" }, balanceMilli: 10000 } },
      "GET /api/tujuan": {
        ok: true,
        status: 200,
        data: {
          usaha: [
            { item: "konter-pulsa", businessId: "ak-1", plotId: "A01-U01", name: "Akademis.ai Konter", x: 1, y: 1 },
            { item: "konter-pulsa", businessId: "k-mahal", plotId: "B02-U02", name: "Konter Mahal", x: 2, y: 2 },
            { item: "konter-pulsa", businessId: "k-murah-1", plotId: "C03-U03", name: "Konter Murah 1", x: 50, y: 50 },
            { item: "konter-pulsa", businessId: "k-murah-2", plotId: "D04-U04", name: "Konter Murah 2", x: 80, y: 80 }
          ]
        }
      },
      "GET /api/shops/k-mahal": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ item: "pulsa", priceMilli: 900 }] } },
      "GET /api/shops/k-murah-1": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ item: "pulsa", priceMilli: 500 }] } },
      "GET /api/shops/k-murah-2": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ item: "pulsa", priceMilli: 500 }] } },
      "POST /api/shops/k-murah-1/buy": { ok: false, status: 500, data: { error: "Saldo kurang" } },
      "POST /api/shops/k-murah-2/buy": { ok: true, status: 200, data: {} }
    });
    // rng = 0.5 -> Akademis.ai dilewati (0.5 >= 0.03), pilih salah satu toko termurah yang setara
    const errRes = await fulfillOjolNeed(deps, "kuota", "motor", () => 0.5);
    if (errRes.success) {
      assert.equal(errRes.detail, "Konter Murah 2 (pulsa)");
    } else {
      assert.deepEqual(errRes, { success: false, error: "Saldo kurang" });
    }
  });

  await t.test("makan: skips Akademis.ai by default, randomizes equal-price shops, and falls back to Akademis.ai", async () => {
    const { deps } = fakeDeps({
      "GET /api/game/me": { ok: true, status: 200, data: { home: { desa: "pulau-seberang" }, balanceMilli: 20000 } },
      "GET /api/tujuan": {
        ok: true,
        status: 200,
        data: {
          usaha: [
            { item: "warung", businessId: "ak-food", name: "Akademis.ai Warung", x: 0, y: 0 },
            { item: "warung", businessId: "w-1", name: "Warung A", x: 10, y: 10 },
            { item: "warung", businessId: "w-2", name: "Warung B", x: 90, y: 90 }
          ]
        }
      },
      "GET /api/facilities/a2c2d43b-d560-4a0d-a393-aa6ae71877b9": { ok: true, status: 200, data: { state: "DONE", service: { open: true }, nextAt: "soon" } },
      "GET /api/shops/ak-food": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ id: "nasi", name: "Nasi", priceMilli: 200, service: true, rasa: { isi: { makan: 30 } } }] } },
      "GET /api/shops/w-1": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ id: "nasi", name: "Nasi", priceMilli: 1000, service: true, rasa: { isi: { makan: 30 } } }] } },
      "GET /api/shops/w-2": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ id: "nasi", name: "Nasi", priceMilli: 1000, service: true, rasa: { isi: { makan: 30 } } }] } },
      "POST /api/shops/w-1/buy": { ok: true, status: 200, data: {} },
      "POST /api/shops/w-2/buy": { ok: true, status: 200, data: {} },
      "POST /api/shops/ak-food/buy": { ok: true, status: 200, data: {} }
    });
    const res = await fulfillCharacterNeed(deps, "makan", 20, null);
    assert.equal(res.success, true);
    assert.ok(res.detail === "Warung A (Nasi)" || res.detail === "Warung B (Nasi)", `Expected non-Akademis shop, got ${res.detail}`);
  });

  await t.test("kebersihan: buys soap when mandi fails for missing sabun", async () => {
    let attempts = 0;
    const { calls, deps } = fakeDeps({
      "POST /api/rumah/kamar-mandi": (body) => {
        if (body.beli) return { ok: true, status: 200, data: {} };
        attempts += 1;
        return attempts === 1 ? { ok: false, status: 400, data: { error: "Sabun habis" } } : { ok: true, status: 200, data: {} };
      }
    });
    const charData = parseKebutuhanResponse({ bersih: { mandi: 0, mandiMaks: 2 } });
    assert.deepEqual(await fulfillCharacterNeed(deps, "kebersihan", 10, charData), { success: true, detail: "Kamar mandi (mandi)" });
    assert.deepEqual(calls.map((c) => c.body.aksi ?? c.body.beli), ["mandi", "sabun", "mandi"]);
  });

  await t.test("makan: falls back to the cheapest directory shop when SPPG is cooling down", async () => {
    const { calls, deps } = fakeDeps({
      "GET /api/game/me": { ok: true, status: 200, data: { home: { desa: "pulau-seberang" }, balanceMilli: 20000 } },
      "GET /api/tujuan": { ok: true, status: 200, data: { usaha: [{ item: "warung", businessId: "w/1", name: "Warung <b>" }] } },
      "GET /api/facilities/a2c2d43b-d560-4a0d-a393-aa6ae71877b9": { ok: true, status: 200, data: { state: "DONE", service: { open: true }, nextAt: "soon" } },
      "GET /api/shops/w%2F1": { ok: true, status: 200, data: { menu: [{ id: "nasi", name: "Nasi", priceMilli: 1000, service: true, rasa: { isi: { makan: 30 } } }] } },
      "POST /api/shops/w%2F1/buy": { ok: true, status: 200, data: {} }
    });
    assert.deepEqual(await fulfillCharacterNeed(deps, "makan", 20, null), { success: true, detail: "Warung <b> (Nasi)" });
    assert.ok(!calls.some((c) => c.url.includes("/use")), "fasilitas yang masih cooldown tidak dipakai");
  });
});

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

function fakeElement(tag = "div") {
  const children = new Map();
  const el = {
    ...fakeTarget(),
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    attrs: {},
    innerHTML: "",
    textContent: "",
    removed: false,
    offsetWidth: 288,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector(sel) {
      if (!children.has(sel)) children.set(sel, fakeElement());
      return children.get(sel);
    },
    closest() { return null; },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 288, height: 300 }),
    remove() { this.removed = true; }
  };
  return el;
}

test("Auto-Kebutuhan runtime: start() boots the HUD and stop() releases everything", () => {
  let seq = 0;
  const live = new Map();
  const win = fakeTarget();
  const doc = fakeTarget();
  const appended = [];
  doc.readyState = "complete";
  doc.getElementById = () => null;
  doc.createElement = (tag) => fakeElement(tag);
  doc.body = { appendChild: (el) => appended.push(el) };
  win.location = { pathname: "/kampung" };
  win.innerWidth = 1200;
  win.innerHeight = 800;
  const store = new Map([["ks_kebutuhan_config", "{bukan json"], ["ks_hud_pos_kebutuhan", JSON.stringify({ left: 5000, top: 2 })]]);
  const storageListeners = new Set();
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    document: doc,
    Element: class {},
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    chrome: {
      storage: {
        local: { get: (_k, cb) => cb({ ks_kebutuhan_hud_visible: false }), set() {} },
        onChanged: { addListener: (fn) => storageListeners.add(fn), removeListener: (fn) => storageListeners.delete(fn) }
      }
    },
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => live.delete(h),
    fetch: async () => ({ ok: false, status: 0, json: async () => null })
  };
  const ns = runModule("features/kebutuhan/content.ts", sandbox);
  const stop = ns.start();

  assert.equal(appended.length, 1);
  const hud = appended[0];
  assert.equal(hud.id, "ks-kebutuhan-hud");
  assert.equal(hud.style.display, "none", "HUD tersembunyi bila ks_kebutuhan_hud_visible false");
  assert.equal(hud.style.left, "940px", "posisi tersimpan dijepit ke innerWidth - 260");
  assert.equal(hud.style.top, "8px");
  assert.match(hud.innerHTML, /id="ks-keb-btn-start"/);
  assert.deepEqual([...live.values()].map((t) => t.ms), [15000], "satu poll 15 detik");
  assert.deepEqual([...win.listeners].filter(([, s]) => s.size).map(([type]) => type).sort(), ["mousemove", "mouseup"]);
  assert.equal(storageListeners.size, 1);
  assert.equal(hud.querySelector("#ks-keb-header").count(), 1, "mousedown pada header");

  stop();
  assert.equal(win.count(), 0, "listener window dilepas");
  assert.equal(hud.querySelector("#ks-keb-header").count(), 0, "listener drag pada header dilepas");
  assert.equal(live.size, 0, "poll berhenti");
  assert.equal(storageListeners.size, 0, "listener chrome.storage dilepas");
  assert.equal(hud.removed, true, "HUD dicabut");
  stop();
});

test("Auto-Kebutuhan runtime: tidak aktif di halaman minigame berat", () => {
  const appended = [];
  const ns = runModule("features/kebutuhan/content.ts", {
    console: { log() {} },
    window: { location: { pathname: "/mancing" } },
    document: { body: { appendChild: (el) => appended.push(el) } }
  });
  const stop = ns.start();
  assert.equal(typeof stop, "function");
  assert.equal(appended.length, 0);
});
