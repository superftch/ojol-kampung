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

  await t.test("popup.html punya elemen kartu status & setiap switch", () => {
    const html = fs.readFileSync(path.resolve(extDir, "src/entrypoints/popup/index.html"), "utf-8");
    assert.match(html, /id="daily-status-card"/, "popup.html missing #daily-status-card");
    for (const id of [
      "status-reset-time", "btn-refresh-daily-status", "status-berburu-jatah", "status-berburu-curug",
      "status-berburu-seberang", "status-mutiara-count", "status-mutiara-sub", "status-mancing-jual",
      "status-mancing-sub", "status-tpu-angker", "status-tpu-sub", "status-ojol", "status-ojol-sub", "status-kebutuhan", "status-kebutuhan-sub", "status-kerja", "status-kerja-sub",
      // Switch panel dibangun dari registri (tab HUD); hanya Stay online yang statis.
      "btn-toggle-presence", "hud-persistent-list", "hud-contextual-list", "btn-reset-all-positions", "about-version", "about-build"
    ]) {
      assert.match(html, new RegExp(`id="${id}"`), `popup.html missing #${id}`);
    }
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

test("popup: setelan futsal tersimpan divalidasi per kolom", async () => {
  const { mergeFutsalSettings, DEFAULT_FUTSAL_SETTINGS } = await import("../src/entrypoints/popup/popup.ts");
  assert.deepEqual(mergeFutsalSettings(undefined), DEFAULT_FUTSAL_SETTINGS);
  assert.deepEqual(mergeFutsalSettings({ mode: "tim", perTim: "3", tingkat: 9, autoStart: 0 }),
    { mode: "tim", perTim: 3, tingkat: "sulit", autoStart: false });
  assert.equal(mergeFutsalSettings({ perTim: "x" }).perTim, 4);
});

test("popup: boot memasang switch ke storage, tab, dan tombol buka fitur", async () => {
  const { runModule } = await import("./helpers/bundle.mjs");
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) {
      const node = {
        id, attrs: {}, textContent: "", innerHTML: "", className: "", hidden: false, disabled: false, tabIndex: 0, value: "", checked: false,
        listeners: {}, children: [],
        state: { textContent: "" },
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k] ?? null; },
        removeAttribute(k) { delete this.attrs[k]; },
        closest() { return null; },
        querySelector(sel) { return sel === ".state" ? this.state : null; },
        addEventListener(t, fn) { this.listeners[t] = fn; },
        appendChild(c) { this.children.push(c); },
        append(...c) { this.children.push(...c); }
      };
      els.set(id, node);
    }
    return els.get(id);
  };
  const store = { ks_kerja_hud_visible: true };
  const created = [];
  const intervals = [];
  const ls = new Map([["ks_popup_active_tab", "panels"]]);
  const chrome = {
    storage: { local: {
      get: (keys, cb) => cb(Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]]))),
      set: (items, cb) => { Object.assign(store, items); cb?.(); return Promise.resolve(); }
    } },
    runtime: { getManifest: () => ({ version: "9.9.9" }) },
    tabs: { create: (o) => { created.push(o.url); return Promise.resolve(); } }
  };
  runModule("entrypoints/popup/popup.ts", {
    chrome,
    document: {
      getElementById: el, createElement: () => ({ textContent: "", setAttribute() {}, append() {} }), querySelectorAll: () => [],
      querySelector: () => null, documentElement: el("__html"), body: { classList: { add() {} } }
    },
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) },
    fetch: async () => ({ ok: false, status: 401, json: async () => null }),
    setInterval: (fn, ms) => intervals.push(ms),
    setTimeout, clearTimeout, requestAnimationFrame: () => 0,
    Date, Promise, Object, Array, Number, String, Math, Boolean, JSON
  });

  assert.equal(el("popup-version").textContent, "v9.9.9");
  assert.equal(el("btn-toggle-presence").attrs["aria-checked"], "true", "presence aktif bawaan");
  assert.equal(el("btn-toggle-presence").state.textContent, "Enabled");
  assert.equal(el("btn-toggle-kerja-hud").attrs["aria-checked"], "true");
  assert.equal(el("btn-toggle-ojol-hud").state.textContent, "Hidden");
  el("btn-toggle-presence").onclick();
  assert.equal(store.ks_presence_toa_enabled, false);
  assert.equal(el("btn-toggle-presence").state.textContent, "Disabled");
  assert.equal(el("about-version").textContent, "9.9.9");
  assert.equal(el("about-build").textContent, "Release");

  assert.equal(el("popup-panel-quick").hidden, true, "tab tersimpan dipulihkan");
  assert.equal(el("popup-tabs").attrs["data-active"], "panels", "indikator geser mengikuti tab tersimpan");
  el("popup-tab-quick").onclick();
  assert.equal(el("popup-panel-quick").hidden, false);
  assert.equal(el("popup-tabs").attrs["data-active"], "quick");
  assert.equal(ls.get("ks_popup_active_tab"), "quick");

  // Appearance: tanpa preferensi tersimpan = Light; memilih Dark menyimpan & menerapkan seketika.
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(el("__html").attrs["data-kp-theme"], "light");
  assert.equal(el("theme-light").checked, true);
  el("theme-dark").checked = true;
  el("theme-dark").listeners.change();
  assert.equal(el("__html").attrs["data-kp-theme"], "dark", "tema diterapkan tanpa menunggu storage");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(store.ks_ui_theme, "dark");
  assert.equal(ls.get("ks_ui_theme_mirror"), "dark");
  assert.equal(el("theme-status").textContent, "", "tidak ada pesan galat bila tersimpan");

  el("btn-open-ojol").onclick();
  el("btn-open-airsoft").onclick();
  assert.equal(store.ks_ojol_hud_visible, true);
  assert.deepEqual(created, ["https://www.kampungsebelah.com/?narik=1", "https://www.kampungsebelah.com/airsoft"]);
  assert.deepEqual(intervals, [30000], "label jam diperbarui tiap 30 dtk");
  assert.match(el("status-reset-time").textContent, /^Resets 00:00 WIB/);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(el("btn-refresh-daily-status").attrs["aria-busy"], undefined, "Refresh tidak tertinggal busy setelah selesai");
});
