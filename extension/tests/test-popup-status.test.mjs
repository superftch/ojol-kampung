import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

const {
  formatWibResetCountdown,
  formatTpuAngkerStatus,
  parseBerburuStatus,
  parseMutiaraStatus,
  parseMancingStatus,
  parseOjolStatus,
  parseKebutuhanStatus,
  parseKerjaMalamStatus,
  fetchKampungJson
} = await import("../src/entrypoints/popup/status.ts");

test("Popup daily status helpers", async (t) => {
  await t.test("formatWibResetCountdown computes remaining time until 00:00 WIB", () => {
    // 2026-12-02 18:20:00 WIB = 2026-12-02 11:20:00 UTC -> 5h 40m until 00:00 WIB
    const nowMs = Date.UTC(2026, 11, 2, 11, 20, 0);
    const res = formatWibResetCountdown(nowMs);
    assert.equal(res.resetLabel, "00:00 WIB");
    assert.equal(res.remainText, "5h 40m");
    assert.equal(res.text, "Resets 00:00 WIB (5h 40m)");

    // 2026-12-02 23:45:00 WIB = 2026-12-02 16:45:00 UTC -> 15m
    const lateMs = Date.UTC(2026, 11, 2, 16, 45, 0);
    const lateRes = formatWibResetCountdown(lateMs);
    assert.equal(lateRes.remainText, "15m");
  });

  await t.test("parseBerburuStatus parses kuota babi-hutan, celeng, and daily user quota", () => {
    const parsed = parseBerburuStatus({
      hariIni: 2,
      perHari: 5,
      kuota: { "babi-hutan": 4, celeng: 1 }
    });
    assert.deepEqual(parsed, {
      hariIni: 2,
      perHari: 5,
      babiHutan: 4,
      celeng: 1
    });

    assert.equal(parseBerburuStatus(null), null);
    assert.equal(parseBerburuStatus({}), null);
  });

  await t.test("parseMutiaraStatus computes available pearls and clamps negative values", () => {
    const parsed = parseMutiaraStatus({
      serverTime: "2026-12-02T11:20:00.000Z",
      mutiara: {
        perHari: 7,
        ketemu: 3,
        dipegang: 1,
        langka: { perHari: 2 }
      }
    });
    assert.deepEqual(parsed, {
      tersedia: 4,
      perHari: 7,
      ketemu: 3,
      dipegang: 1,
      langkaPerHari: 2,
      serverTimeMs: Date.UTC(2026, 11, 2, 11, 20, 0)
    });

    const exhausted = parseMutiaraStatus({
      mutiara: { perHari: 7, ketemu: 9 }
    });
    assert.equal(exhausted.tersedia, 0);
    assert.equal(parseMutiaraStatus({}), null);
  });

  await t.test("fetchKampungJson falls back to non-www origin on 401/error", async () => {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.startsWith("https://www.kampungsebelah.com")) {
        return { ok: false, status: 401, json: async () => null };
      }
      return { ok: true, status: 200, json: async () => ({ mutiara: { perHari: 7, ketemu: 2 } }) };
    };
    const res = await fetchKampungJson("/api/diving", mockFetch);
    assert.equal(res.ok, true);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(res.data.mutiara.ketemu, 2);
  });

  await t.test("fetchKampungJson reports authError when both origins return 401", async () => {
    const mockFetch = async () => ({ ok: false, status: 401, json: async () => null });
    const res = await fetchKampungJson("/api/berburu?hutan=buru-curug", mockFetch);
    assert.equal(res.ok, false);
    assert.equal(res.authError, true);
    assert.equal(res.status, 401);
  });

  await t.test("formatTpuAngkerStatus computes active & countdown around 23:00-03:00 WIB", () => {
    // 2026-12-02 20:15:00 WIB = 13:15:00 UTC -> starts in 2j 45m
    const beforeMs = Date.UTC(2026, 11, 2, 13, 15, 0);
    const beforeRes = formatTpuAngkerStatus(beforeMs);
    assert.equal(beforeRes.active, false);
    assert.equal(beforeRes.remainText, "2h 45m");
    assert.equal(beforeRes.label, "Starts in 2h 45m");

    // 2026-12-02 23:30:00 WIB = 16:30:00 UTC -> active, 3j 30m left until 03:00 WIB
    const activeNightMs = Date.UTC(2026, 11, 2, 16, 30, 0);
    const activeNightRes = formatTpuAngkerStatus(activeNightMs);
    assert.equal(activeNightRes.active, true);
    assert.equal(activeNightRes.remainText, "3h 30m");
    assert.equal(activeNightRes.label, "Active · 3h 30m left");

    // 2026-12-03 01:45:00 WIB = 2026-12-02 18:45:00 UTC -> active, 1j 15m left
    const earlyMorningMs = Date.UTC(2026, 11, 2, 18, 45, 0);
    const earlyRes = formatTpuAngkerStatus(earlyMorningMs);
    assert.equal(earlyRes.active, true);
    assert.equal(earlyRes.remainText, "1h 15m");
  });

  await t.test("parseMancingStatus computes remaining sell quota and bag capacity", () => {
    const parsed = parseMancingStatus({
      jual: { hariIni: 12, maks: 30 },
      tas: { ikan: 7, maks: 20 }
    });
    assert.deepEqual(parsed, {
      jualHariIni: 12,
      jualMaks: 30,
      sisaJual: 18,
      tasIkan: 7,
      tasMaks: 20,
      sisaTas: 13
    });
    assert.equal(parseMancingStatus({}), null);
  });

  await t.test("parseOjolStatus, parseKebutuhanStatus, and parseKerjaMalamStatus extract summaries", () => {
    const ojol = parseOjolStatus({
      mitra: true,
      enabled: true,
      bars: { bensin: 80, kendaraan: 95, kuota: 60 },
      narikMenit: 120,
      narikMaksMenit: 720,
      trip: null
    });
    assert.equal(ojol.mitra, true);
    assert.equal(ojol.bensin, 80);
    assert.equal(ojol.narikMenit, 120);
    assert.equal(parseOjolStatus({}), null);

    const keb = parseKebutuhanStatus({
      asleep: false,
      kondisi: { bau: false },
      needs: [
        { id: "energi", value: 72 },
        { id: "lapar", value: 24 },
        { id: "haus", value: 65 }
      ]
    });
    assert.equal(keb.minKey, "lapar");
    assert.equal(keb.minLabel, "Lapar");
    assert.equal(keb.minVal, 24);
    assert.equal(parseKebutuhanStatus({}), null);

    const malam = parseKerjaMalamStatus({ enabled: true, buka: true, lampuMati: ["a", "b"] });
    assert.deepEqual(malam, { enabled: true, buka: true, lampuMati: 2 });
  });

});

test("popup: teks kartu status dari hasil fetch (login gagal, kosong, server clock)", async () => {
  const { describeDailyStatus, shouldCacheDailyStatus } = await import("../src/entrypoints/popup/status.ts");
  const now = Date.UTC(2026, 11, 2, 11, 20); // 18:20 WIB
  const ok = (data) => ({ ok: true, status: 200, authError: false, data });
  const auth = { ok: false, status: 401, authError: true, data: null };

  const v = describeDailyStatus({
    curugRes: ok({ kuota: { "babi-hutan": 2, celeng: 1 }, hariIni: 3, perHari: 5 }),
    seberangRes: auth,
    divingRes: ok({ mutiara: { perHari: 4, ketemu: 1, dipegang: 2, langka: { perHari: 1 } }, serverTime: new Date(now + 60000).toISOString() }),
    mancingRes: ok({ jual: { hariIni: 30, maks: 30 }, tas: { ikan: 5, maks: 20 } }),
    ojolRes: ok({ mitra: true, bars: { bensin: 20, kendaraan: 90 } }),
    kebutuhanRes: auth,
    kerjaMalamRes: ok({ enabled: true, buka: true, lampuMati: ["a"] })
  }, now, 0);
  assert.equal(v.serverClockOffsetMs, 60000);
  assert.deepEqual(v.berburuJatah, { text: "Hunted today: 3/5", tone: "ok" });
  assert.equal(v.berburuCurug, "Babi hutan 2 · Celeng 1");
  assert.equal(v.berburuSeberang, "–");
  assert.deepEqual(v.mutiara, { text: "3/4 available", tone: "ok" });
  assert.equal(v.mutiaraSub, "1 rare/day · Held: 2 · Resets 00:00 WIB");
  assert.deepEqual(v.mancing, { text: "Sales left: 0/30", tone: "empty" });
  assert.equal(v.mancingSub, "Tas: 5/20 · 15 slots free");
  assert.deepEqual(v.ojol, { line: { text: "Needs fuel", tone: "warn" }, sub: "Fuel 20% · Vehicle 90%" });
  assert.deepEqual(v.kebutuhan.line, { text: "Sign-in required", tone: "empty" });
  assert.deepEqual(v.kerja, { line: { text: "Open", tone: "ok" }, sub: "1 light out" });

  const fail = describeDailyStatus({ curugRes: auth, seberangRes: auth, divingRes: auth, mancingRes: { ok: false, status: 500 } }, now, 5000);
  assert.equal(fail.serverClockOffsetMs, null, "offset lama dipertahankan pemanggil");
  assert.deepEqual(fail.berburuJatah, { text: "Sign-in required", tone: "empty" });
  assert.deepEqual(fail.mutiara, { text: "Sign-in required", tone: "empty" });
  assert.deepEqual(fail.mancing, { text: "Couldn't load", tone: "empty" });
  assert.equal(fail.mutiaraSub, "Daily sea quota · Resets 00:00 WIB");
  assert.equal(fail.ojol.line.text, "Couldn't load", "Ojol tanpa respons = gagal muat, bukan sign-in");
  assert.equal(fail.kerja, null, "Kerja Malam tanpa respons: baris disembunyikan");
  assert.equal(shouldCacheDailyStatus({ curugRes: auth, kerjaMalamRes: ok({}) }), false, "kerja malam saja tidak di-cache");
  assert.equal(shouldCacheDailyStatus({ mancingRes: ok({ jual: {} }) }), true);
});

test("R7A.2 popup minimal: boot = satu halaman remote; tanpa Home/Monitor/Settings, opsi Futsal, atau status harian", async () => {
  const { runModule } = await import("./helpers/bundle.mjs");
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) {
      const node = {
        id, attrs: {}, dataset: {}, textContent: "", innerHTML: "", className: "", hidden: true, disabled: false, tabIndex: 0, value: "", checked: false,
        listeners: {}, children: [], onclick: null,
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k] ?? null; },
        removeAttribute(k) { delete this.attrs[k]; },
        closest() { return null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener(t, fn) { this.listeners[t] = fn; },
        appendChild(c) { this.children.push(c); },
        append(...c) { this.children.push(...c); },
        replaceChildren(...c) { this.children = c; }
      };
      els.set(id, node);
    }
    return els.get(id);
  };
  const store = { ks_ui_theme: "dark", ks_futsal_settings: { mode: "team", autoStart: false, perTim: 3 } };
  const fetched = [];
  const sent = [];
  const chrome = {
    storage: { local: {
      get: (keys, cb) => { const r = Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, store[k]])); return cb ? cb(r) : Promise.resolve(r); },
      set: (items, cb) => { Object.assign(store, items); cb?.(); return Promise.resolve(); }
    } },
    runtime: { getManifest: () => ({ version: "9.9.9" }) },
    tabs: {
      query: async (info) => (info.active ? [{ id: 7 }] : [{ id: 7, windowId: 1, url: "https://www.kampungsebelah.com/mancing", status: "complete" }]),
      sendMessage: async (id, msg) => { sent.push([id, msg.type]); return { mancing: "running" }; },
      create: async () => { throw new Error("tidak boleh membuka tab baru saat tab game ada"); }
    }
  };
  const created = [];
  runModule("entrypoints/popup/popup.ts", {
    chrome,
    document: {
      getElementById: el,
      createElement: () => ({ textContent: "", dataset: {}, setAttribute() {}, append() {}, addEventListener() {} }),
      createTextNode: (t) => ({ textContent: t }),
      querySelectorAll: () => [], querySelector: () => null, documentElement: el("__html"), body: { classList: { add() {} } }
    },
    window: { close() {} },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async (url) => { fetched.push(url); return { ok: false, status: 401, json: async () => null }; },
    setInterval: (fn, ms) => created.push(ms),
    setTimeout, clearTimeout, requestAnimationFrame: () => 0,
    Date, Promise, Object, Array, Number, String, Math, Boolean, JSON, URL
  });
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(el("popup-remote").hidden, false, "remote tampil");
  assert.equal(el("popup-version").textContent, "v9.9.9");
  assert.equal(el("__html").attrs["data-kp-theme"], "dark", "tema dibaca dari chrome.storage");
  assert.deepEqual(sent, [[7, "KS_GET_RUN_STATES"]], "satu permintaan status per tab game");
  assert.equal(fetched.length, 1, "satu GET status sesi, bukan tujuh GET status harian");
  assert.match(el("remote-conn").textContent, /signed out/, "sesi berakhir dinyatakan jelas");
  assert.equal(el("btn-open-workspace-label").textContent, "Open workspace");
  assert.equal(el("remote-tabs-section").hidden, false);
  assert.deepEqual(created, [], "tanpa timer/polling di popup");
  // Setelan Futsal tidak lagi disentuh popup (pembersihan kolom usang pindah ke fitur Futsal).
  assert.deepEqual(store.ks_futsal_settings, { mode: "team", autoStart: false, perTim: 3 });
});
