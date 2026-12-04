import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createManifest } from "../src/manifest.ts";
import { runModule } from "./helpers/bundle.mjs";
import * as as from "../src/features/airsoft/engine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");
const airsoftSources = ["engine.ts", "hud.ts", "content.ts"]
  .map((f) => fs.readFileSync(path.resolve(extDir, "src/features/airsoft", f), "utf-8"))
  .join("\n");

// Fake DOM minimal: querySelector dicocokkan persis dengan selector string.
function el({ text = "", attrs = {}, children = {} } = {}) {
  return {
    textContent: text,
    getAttribute: (n) => (n in attrs ? attrs[n] : null),
    querySelector: (sel) => children[sel] || null
  };
}
function fakeDoc(map) {
  return { querySelector: (sel) => map[sel] || null };
}

test("Airsoft engine - unit tests", async (t) => {
  await t.test("engine ter-export dan aturan cocok dengan config bundle", () => {
    assert.ok(as, "__KS_AIRSOFT_ENGINE__ harus ada");
    assert.equal(as.AIRSOFT_RULES.magasin, 30);
    assert.equal(as.AIRSOFT_RULES.rondeMenang, 3);
    assert.equal(as.AIRSOFT_RULES.tiketMilli, 5000);
    assert.deepEqual([...as.TEAM_NAMES], ["Red", "Blue"]);
  });

  await t.test("isAirsoftPath hanya untuk /airsoft", () => {
    assert.equal(as.isAirsoftPath("/airsoft"), true);
    assert.equal(as.isAirsoftPath("/airsoft/"), true);
    assert.equal(as.isAirsoftPath("/airsoftx"), false);
    assert.equal(as.isAirsoftPath("/berburu"), false);
    assert.equal(as.isAirsoftPath(undefined), false);
  });

  await t.test("summarizeLoket: tiket aktif, ruang main, papan", () => {
    const now = Date.parse("2026-11-30T10:00:00Z");
    const s = as.summarizeLoket({
      aktif: true,
      bisaBeli: true,
      harga: { tiketMilli: 5000, menit: 60 },
      tiket: { id: "t1", hangus: "2026-11-30T10:12:30Z" },
      ruang: { st: "main", ronde: 2, skor: [1, 0], merah: 4, biru: 5, tunggu: 0 },
      papan: [{ n: "A", mg: 9, lg: 12, kn: 20 }, { n: "Saya", mg: 3, lg: 6, kn: 7, saya: true }]
    }, now);
    assert.equal(s.tiketAktif, true);
    assert.equal(s.tiketSisaMs, 750000);
    assert.equal(s.tiketSisaMenit, 13);
    assert.equal(s.hargaKoin, 5);
    assert.equal(s.ruangText, "Round 2: Red 1 - Blue 0");
    assert.deepEqual({ ...s.papanSaya }, { rank: 2, menang: 3, laga: 6, kena: 7 });
  });

  await t.test("summarizeLoket: tanpa tiket, ruang tunggu/kosong, data rusak", () => {
    const now = Date.parse("2026-11-30T10:00:00Z");
    const a = as.summarizeLoket({ tiket: null, ruang: { st: "tunggu", merah: 2, biru: 1, tunggu: 3 } }, now);
    assert.equal(a.tiketAktif, false);
    assert.equal(a.tiketSisaMs, 0);
    assert.equal(a.ruangText, "Waiting room: 2 Red, 1 Blue, 3 queued");
    const b = as.summarizeLoket({ tiket: { id: "x", hangus: "2026-11-30T09:00:00Z" }, ruang: { st: "tunggu", merah: 0, biru: 0 } }, now);
    assert.equal(b.tiketAktif, false, "tiket hangus tidak aktif");
    assert.equal(b.ruangText, "Field empty");
    assert.equal(as.summarizeLoket(null, now), null);
    assert.equal(as.summarizeLoket({ aktif: false }, now).aktif, false);
  });

  await t.test("serverClockOffset + summarizeLoket mengoreksi jam lokal yang melenceng", () => {
    const local = Date.parse("2026-11-30T10:00:00Z");
    assert.equal(as.serverClockOffset("2026-11-30T10:02:00Z", local), 120000);
    assert.equal(as.serverClockOffset("2026-11-30T10:00:00.400Z", local), 0, "selisih < 1 dtk diabaikan");
    assert.equal(as.serverClockOffset("bukan-tanggal", local), 0);
    assert.equal(as.serverClockOffset(undefined, local), 0);
    const data = { tiket: { id: "t", hangus: "2026-11-30T10:10:00Z" } };
    assert.equal(as.summarizeLoket(data, local, 120000).tiketSisaMs, 480000, "jam lokal telat 2 menit");
  });

  await t.test("summarizeLoket menerima bentuk respons live 30 Nov 2026", () => {
    const live = {
      aktif: true, nama: "Lapangan Airsoft", di: "x", harga: { tiketMilli: 5000, menit: 60 }, perTim: 5,
      tiket: null, bisaBeli: true,
      ruang: { st: "tunggu", merah: 0, biru: 0, tunggu: 0, mulaiMs: 0, skor: [1, 3], ronde: 4, saya: false },
      papan: [{ n: "A", mg: 3, lg: 6, kn: 15 }, { n: "B", mg: 1, lg: 2, kn: 4 }],
      hiasan: { senapan: "standar", rompi: "standar", kacamata: "standar" },
      serverTime: "2026-11-30T10:00:00.000Z"
    };
    const s = as.summarizeLoket(live, Date.parse("2026-11-30T10:00:00Z"));
    assert.equal(s.tiketAktif, false);
    assert.equal(s.hargaKoin, 5);
    assert.equal(s.ruangText, "Field empty");
    assert.equal(s.papanSaya, null);
  });

  await t.test("ticketAlertDue hanya sekali, saat sisa <= ambang", () => {
    assert.equal(as.ticketAlertDue(4 * 60000, 5, false), true);
    assert.equal(as.ticketAlertDue(4 * 60000, 5, true), false);
    assert.equal(as.ticketAlertDue(6 * 60000, 5, false), false);
    assert.equal(as.ticketAlertDue(0, 5, false), false, "tiket habis bukan pengingat");
    assert.equal(as.ticketAlertDue(60000, 0, false), false, "ambang 0 = mati");
  });

  await t.test("formatSisa mm:ss", () => {
    assert.equal(as.formatSisa(750000), "12:30");
    assert.equal(as.formatSisa(-5), "0:00");
  });

  await t.test("parsePeluruText", () => {
    assert.deepEqual({ ...as.parsePeluruText("12 / 30") }, { peluru: 12, magasin: 30, mengisi: false });
    assert.equal(as.parsePeluruText("Mengisi…").mengisi, true);
    assert.equal(as.parsePeluruText(""), null);
  });

  await t.test("parseAkhir + matchOutcome", () => {
    const a = as.parseAkhir("Tim Biru menang!", "1 : 3");
    assert.equal(a.mng, 1);
    assert.deepEqual([...a.sk], [1, 3]);
    assert.equal(as.parseAkhir("Laga seri", "2 : 2").mng, -1);
    assert.equal(as.parseAkhir("", ""), null);
    assert.equal(as.matchOutcome(1, 1), "menang");
    assert.equal(as.matchOutcome(0, 1), "kalah");
    assert.equal(as.matchOutcome(-1, 0), "seri");
    assert.equal(as.matchOutcome(0, null), "?");
  });

  await t.test("recordMatch: terbaru di depan, dedupe, batas maksimum", () => {
    let h = [];
    h = as.recordMatch(h, { t: 1000, mng: 0, sk: [3, 1], hasil: "menang" });
    const same = as.recordMatch(h, { t: 5000, mng: 0, sk: [3, 1], hasil: "menang" });
    assert.equal(same.length, 1, "layar akhir yang sama tidak dicatat dua kali");
    h = as.recordMatch(h, { t: 200000, mng: 0, sk: [3, 1], hasil: "menang" });
    assert.equal(h.length, 2, "laga baru dengan skor sama setelah 90 dtk tetap dicatat");
    for (let i = 0; i < 40; i++) h = as.recordMatch(h, { t: 1e6 + i * 1e6, mng: 1, sk: [i, 3], hasil: "kalah" });
    assert.equal(h.length, as.HISTORY_MAX);
    assert.deepEqual([...h[0].sk], [39, 3]);
  });

  await t.test("summarizeHistory win rate", () => {
    const r = as.summarizeHistory([{ hasil: "menang" }, { hasil: "menang" }, { hasil: "kalah" }, { hasil: "seri" }, { hasil: "?" }]);
    assert.equal(r.total, 5);
    assert.equal(r.menang, 2);
    assert.equal(r.kalah, 1);
    assert.equal(r.seri, 1);
    assert.equal(r.lain, 1);
    assert.equal(r.winRate, 67);
    assert.equal(as.summarizeHistory([]).winRate, 0);
  });

  await t.test("readSnapshot membaca data-testid halaman laga", () => {
    const doc = fakeDoc({
      '[data-testid="airsoft"]': el({ attrs: { "data-tahap": "laga", "data-st": "main", "data-fase": "main" } }),
      '[data-testid="airsoft-skor-0"]': el({ text: "2" }),
      '[data-testid="airsoft-skor-1"]': el({ text: "1" }),
      '[data-testid="airsoft-skor"] [data-saya]': el({ attrs: { "data-tim": "1" } }),
      '[data-testid="airsoft-waktu"]': el({ text: "1:05" }),
      '[data-testid="airsoft-peluru"]': el({ text: "4 / 30" }),
      '[data-testid="airsoft-sinyal"]': el({ text: " 120 ms" })
    });
    const s = as.readSnapshot(doc);
    assert.equal(s.tahap, "laga");
    assert.deepEqual([...s.skor], [2, 1]);
    assert.equal(s.myTeam, 1);
    assert.equal(s.waktu, "1:05");
    assert.equal(s.peluru.peluru, 4);
    assert.equal(s.sinyalMs, 120);
    assert.equal(s.akhir, null);
  });

  await t.test("readSnapshot: layar akhir & bukan halaman airsoft", () => {
    const doc = fakeDoc({
      '[data-testid="airsoft"]': el({ attrs: { "data-tahap": "laga", "data-st": "akhir" } }),
      '[data-testid="airsoft-akhir"]': el({ children: { h2: el({ text: " Tim Merah menang!" }), b: el({ text: "3 : 2" }) } })
    });
    const s = as.readSnapshot(doc);
    assert.equal(s.akhir.mng, 0);
    assert.deepEqual([...s.akhir.sk], [3, 2]);
    assert.equal(as.readSnapshot(fakeDoc({})), null);
    assert.equal(as.readSnapshot(null), null);
  });

  await t.test("modul tidak mengirim aksi laga, beli tiket, token WS, atau pembayaran", () => {
    assert.ok(!/aksi\s*:\s*["'](tiket|token)["']/.test(airsoftSources), "tidak boleh POST aksi tiket/token");
    assert.ok(!airsoftSources.includes("/api/airsoft/hiasan"), "tidak boleh menyentuh hiasan/QRIS");
    assert.ok(!/new\s+WebSocket/.test(airsoftSources), "tidak boleh membuka WebSocket laga");
    assert.ok(!/method:\s*["']POST["']/.test(airsoftSources), "modul hanya membaca (GET)");
  });

  await t.test("computeRelativeDirection mengembalikan arah relatif airsoft", () => {
    assert.equal(as.computeRelativeDirection(0), "Ahead");
    assert.equal(as.computeRelativeDirection(Math.PI), "Behind");
    assert.equal(as.computeRelativeDirection(Math.PI / 2), "Right");
    assert.equal(as.computeRelativeDirection(-Math.PI / 2), "Left");
  });

  await t.test("selectBestTarget memprioritaskan target LOS terdekat dalam jarak 60m", () => {
    const targets = [
      { id: 1, hidup: true, dist: 10, los: false },
      { id: 2, hidup: true, dist: 25, los: true },
      { id: 3, hidup: true, dist: 18, los: true },
      { id: 4, hidup: true, dist: 75, los: true }
    ];
    assert.equal(as.selectBestTarget(targets)?.id, 3);
    assert.equal(as.selectBestTarget([{ id: 4, hidup: true, dist: 75, los: true }]), null);
  });

  await t.test("decideAirsoftCombat: reload, aim, aim_shoot, idle", () => {
    const base = {
      ready: true,
      st: "main",
      fase: "main",
      hidup: true,
      peluru: 10,
      reloading: false,
      targets: [{ id: 5, hidup: true, dist: 15, los: true }]
    };
    assert.equal(as.decideAirsoftCombat(base, { autoAim: true, autoShoot: false }).action, "aim");
    assert.equal(as.decideAirsoftCombat(base, { autoAim: true, autoShoot: true, aimZona: "kepala" }).action, "aim_shoot");
    assert.equal(as.decideAirsoftCombat(base, { autoAim: true, autoShoot: true, aimZona: "kepala" }).zona, "kepala");
    assert.equal(as.decideAirsoftCombat({ ...base, peluru: 0 }, { autoReload: true, autoAim: true }).action, "reload");
    assert.equal(as.decideAirsoftCombat({ ...base, fase: "siap" }, { autoAim: true, autoShoot: true }).action, "idle");
  });

  await t.test("parseAirsoftConfig, parseAirsoftHistory & parseAirsoftSnapshot3d memvalidasi data luar", () => {
    const cfg = as.parseAirsoftConfig({ warnMinutes: 999, aimZona: "kepala", autoAim: "yes" });
    assert.equal(cfg.warnMinutes, 60);
    assert.equal(cfg.aimZona, "kepala");
    assert.equal(cfg.autoAim, false);

    const hist = as.parseAirsoftHistory([{ t: 1000, mng: 0, sk: [3, 1], tim: 0, hasil: "menang" }, "bad"]);
    assert.equal(hist.length, 1);
    assert.deepEqual(hist[0].sk, [3, 1]);

    assert.equal(as.parseAirsoftSnapshot3d(null), null);
    const snap = as.parseAirsoftSnapshot3d({
      ready: true,
      mode: "laga",
      st: "main",
      hidup: true,
      peluru: "12",
      targets: [{ id: 5, nama: "Lawan", dist: 20, los: true }, { id: "bad" }]
    });
    assert.equal(snap.peluru, 12);
    assert.equal(snap.targets.length, 1);
  });

  await t.test("airsoft/page.ts solver: checkLos, computeAimAngles, parseAirsoftCmd & stop() lifecycle", async () => {
    const pageMod = await import("../src/features/airsoft/page.ts");
    // Peti tengah di (0,0) ukuran w=2.4, d=2.4, h=1.8 harus menghalangi garis pandang (-5,1,0) -> (5,1,0)
    assert.equal(pageMod.checkLos({ x: -5, y: 1, z: 0 }, { x: 5, y: 1, z: 0 }), false);
    // Di atas tinggi peti (y=2.2) harus tembus pandang
    assert.equal(pageMod.checkLos({ x: -5, y: 2.2, z: 0 }, { x: 5, y: 2.2, z: 0 }), true);
    const ang = pageMod.computeAimAngles({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: 10 });
    assert.ok(Math.abs(ang.h - Math.PI / 2) < 1e-6);
    assert.ok(Math.abs(ang.dg) < 1e-6);

    assert.deepEqual(pageMod.parseAirsoftCmd({ action: "aim", targetId: 3, zona: "kepala" }),
      { action: "aim", targetId: 3, zona: "kepala" });
    assert.deepEqual(pageMod.parseAirsoftCmd({ action: "aim", targetId: "bad", zona: "<script>" }),
      { action: "aim", targetId: null, zona: "dada" });
    assert.equal(pageMod.parseAirsoftCmd({ action: "unknown" }), null);
    assert.equal(pageMod.parseAirsoftCmd(null), null);

    const listeners = new Map();
    const intervals = new Set();
    const rafs = new Set();
    let seq = 0;
    const injSandbox = {
      console: { log() {}, warn() {} },
      window: {
        location: { pathname: "/airsoft" },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          listeners.get(type)?.delete(fn);
        },
        dispatchEvent() {}
      },
      document: { querySelector: () => null, getElementById: () => null },
      requestAnimationFrame() { const id = ++seq; rafs.add(id); return id; },
      cancelAnimationFrame(id) { rafs.delete(id); },
      setInterval() { const id = ++seq; intervals.add(id); return id; },
      clearInterval(id) { intervals.delete(id); },
      setTimeout() { return ++seq; },
      clearTimeout() {},
      CustomEvent: class CustomEvent {}
    };
    injSandbox.globalThis = injSandbox;
    const ns = runModule("features/airsoft/page.ts", injSandbox);
    const stop = ns.start();
    const solver = injSandbox.window.__KS_AIRSOFT_SOLVER;
    assert.ok(solver, "__KS_AIRSOFT_SOLVER harus diekspor");
    assert.equal(listeners.get("ks_airsoft_cmd")?.size, 1);
    assert.equal(intervals.size, 1);
    assert.equal(rafs.size, 1);
    stop();
    assert.equal(listeners.get("ks_airsoft_cmd")?.size, 0, "stop() melepas listener ks_airsoft_cmd");
    assert.equal(intervals.size, 0, "stop() melepas interval snapshot");
    assert.equal(rafs.size, 0, "stop() membatalkan requestAnimationFrame");
  });
});

test("Airsoft wiring - manifest, CRX, popup", async (t) => {
  const manifest = createManifest("0.0.0");

  // Boot entrypoint dicek lewat graf import di test-architecture ("setiap fitur di-boot ...").
  await t.test("nama manifest maksimal 75 karakter", () => {
    assert.ok(manifest.name.length <= 75, "nama manifest maksimal 75 karakter");
  });

  await t.test("popup punya toggle HUD, tombol buka /airsoft, dan runtime airsoft/content.ts bersih saat stop()", async () => {
    const html = fs.readFileSync(path.resolve(extDir, "src/entrypoints/popup/index.html"), "utf-8");
    const { POPUP_SWITCHES, POPUP_LINKS } = await import("../src/entrypoints/popup/popup.ts");
    // Baris switch dibangun dari registri panel (tab HUD popup): panel persisten → id btn-toggle-airsoft-hud.
    const { HUD_PANELS } = await import("../src/shared/hud-registry.ts");
    assert.equal(HUD_PANELS.find((p) => p.id === "airsoft")?.kind, "persistent");
    assert.ok(html.includes('id="btn-open-airsoft"'));
    assert.deepEqual(POPUP_SWITCHES.find((s) => s.id === "btn-toggle-airsoft-hud"),
      { id: "btn-toggle-airsoft-hud", key: "ks_airsoft_hud_visible", defaultOn: true });
    assert.equal(POPUP_LINKS["btn-open-airsoft"], "https://www.kampungsebelah.com/airsoft");

    const storageKeys = [];
    const storageListeners = new Set();
    const winListeners = new Map();
    const docListeners = new Map();
    const intervals = new Set();
    const byId = new Map();
    let seq = 0;
    let hudRemoved = false;
    const makeEl = (tag) => ({
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      style: {},
      dataset: {},
      _innerHTML: "",
      set innerHTML(v) {
        this._innerHTML = v;
        for (const m of v.matchAll(/id="([^"]+)"/g)) {
          if (!byId.has(m[1])) byId.set(m[1], makeEl("div"));
        }
      },
      get innerHTML() { return this._innerHTML; },
      setAttribute() {},
      appendChild(child) { if (child.id) byId.set(child.id, child); },
      querySelector(sel) { return sel.startsWith("#") ? byId.get(sel.slice(1)) ?? null : null; },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
      remove() { hudRemoved = true; byId.delete(this.id); }
    });
    const rtSandbox = {
      console: { log() {}, warn() {} },
      window: {
        innerWidth: 1280,
        innerHeight: 720,
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
        dispatchEvent() {}
      },
      document: {
        readyState: "complete",
        visibilityState: "visible",
        body: makeEl("body"),
        documentElement: { clientWidth: 1280, clientHeight: 720 },
        getElementById: (id) => byId.get(id) ?? null,
        querySelector: () => null,
        createElement: makeEl,
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
      },
      location: { pathname: "/kota" },
      localStorage: { getItem: () => null, setItem() {} },
      chrome: {
        storage: {
          local: {
            get(keys, cb) { storageKeys.push(...keys); cb?.({ ks_airsoft_hud_visible: false }); },
            set() {}
          },
          onChanged: {
            addListener(fn) { storageListeners.add(fn); },
            removeListener(fn) { storageListeners.delete(fn); }
          }
        }
      },
      setInterval() { const id = ++seq; intervals.add(id); return id; },
      clearInterval(id) { intervals.delete(id); },
      CustomEvent: class CustomEvent {},
      fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
    };
    rtSandbox.globalThis = rtSandbox;
    const ns = runModule("features/airsoft/content.ts", rtSandbox);
    const stop = ns.start();
    assert.ok(storageKeys.includes("ks_airsoft_hud_visible"), "content script memakai kunci storage yang sama");
    assert.ok(byId.has("ks-airsoft-hud"), "HUD terpasang");
    assert.equal(intervals.size, 1);
    assert.equal(storageListeners.size, 1);
    assert.equal(winListeners.get("ks_airsoft_state")?.size, 1);
    assert.equal(docListeners.get("visibilitychange")?.size, 1);
    stop();
    assert.equal(hudRemoved, true, "stop() mencabut HUD");
    assert.equal(intervals.size, 0, "stop() melepas interval");
    assert.equal(storageListeners.size, 0, "stop() melepas listener storage");
    assert.equal(winListeners.get("ks_airsoft_state")?.size, 0, "stop() melepas listener ks_airsoft_state");
    assert.equal(docListeners.get("visibilitychange")?.size, 0, "stop() melepas listener visibilitychange");
    assert.equal(winListeners.get("resize")?.size ?? 0, 0, "stop() melepas listener resize draggable");
  });
});
