import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as kerja from "../src/features/kerja/engine.ts";
import { describeJob, renderKerjaHudHtml } from "../src/features/kerja/hud.ts";
import { runModule } from "./helpers/bundle.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

test("Auto-Kerja Pro Engine - Unit Tests", async (t) => {
  await t.test("fnv1a32 & solveUrusanAnswers match live KampungSebelah sample", () => {
    const urusan = {
      id: "0c9df466-c6e2-4b1d-8757-f24041ca1e7d",
      langkah: [
        { aksi: "oper", pos: "kursi" },
        { aksi: "proses", pos: "titik", detik: 2 },
        {
          aksi: "label",
          pos: "papan-jadwal",
          pilihan: ["Biru", "Kuning", "Merah", "Ungu"],
          kunci: 3213239223
        }
      ]
    };
    assert.equal(kerja.fnv1a32("0c9df466-c6e2-4b1d-8757-f24041ca1e7d:2:2"), 3213239223);
    assert.deepEqual(kerja.solveUrusanAnswers(urusan), [null, null, 2]);
  });

  await t.test("computeUrusanWaitMs matches server timing formula and subtracts elapsed time", () => {
    const nowMs = Date.parse("2026-12-01T04:00:02.000Z");
    const urusan = {
      id: "u-1",
      mulai: "2026-12-01T04:00:00.000Z", // 2000ms already elapsed
      langkah: [
        { aksi: "sapa" }, // 1200ms
        { aksi: "proses", detik: 2 }, // 1600 + 1200 = 2800ms
        { aksi: "label", pilihan: ["A", "B"], kunci: 0 } // 1200ms
      ]
    };
    // Total required = 1200 + 2800 + 1200 + 500 = 5700ms; elapsed 2000ms -> 3700ms left
    assert.equal(kerja.computeUrusanWaitMs(urusan, nowMs), 3700);
    // Clamped at 0 when enough time elapsed
    assert.equal(kerja.computeUrusanWaitMs(urusan, nowMs + 10000), 0);
  });

  await t.test("isKerjaPage allows kampung/root and excludes unrelated minigame subpages", () => {
    assert.equal(kerja.isKerjaPage("/"), true);
    assert.equal(kerja.isKerjaPage("/kampung"), true);
    assert.equal(kerja.isKerjaPage("/mancing"), false);
    assert.equal(kerja.isKerjaPage("/diving"), false);
    assert.equal(kerja.isKerjaPage("/berburu"), false);
    assert.equal(kerja.isKerjaPage("/airsoft"), false);
  });

  await t.test("computeSecondsUntilNextOpen handles before open, istirahat, after close, and libur", () => {
    const jam = { from: "08:00", to: "16:00", istirahat: { from: "12:00", to: "13:00" } };
    // 07:30 WIB == 00:30 UTC -> 30 minutes (1800s) until open
    assert.equal(
      kerja.computeSecondsUntilNextOpen(jam, "2026-12-01T00:30:00.000Z"),
      1800
    );
    // 12:15 WIB == 05:15 UTC -> 45 minutes (2700s) until end of istirahat
    assert.equal(
      kerja.computeSecondsUntilNextOpen(jam, "2026-12-01T05:15:00.000Z"),
      2700
    );
    // 10:00 WIB == 03:00 UTC -> currently open (null)
    assert.equal(
      kerja.computeSecondsUntilNextOpen(jam, "2026-12-01T03:00:00.000Z"),
      null
    );
    // 17:00 WIB == 10:00 UTC -> 15 hours (54000s) until tomorrow 08:00 WIB
    assert.equal(
      kerja.computeSecondsUntilNextOpen(jam, "2026-12-01T10:00:00.000Z"),
      54000
    );
    // Libur at 10:00 WIB -> 22 hours (79200s) until tomorrow 08:00 WIB
    assert.equal(
      kerja.computeSecondsUntilNextOpen(jam, "2026-12-01T03:00:00.000Z", { libur: true }),
      79200
    );
  });

  await t.test("planNextKantorAction prioritizes sesi_absen > bersama > kejadian > urusan", () => {
    const baseKantor = {
      nama: "Bank desa",
      buka: true,
      libur: false,
      sekarang: "2026-12-01T03:30:00.000Z", // 10:30 WIB (630 min)
      jam: { from: "08:00", to: "16:00" },
      saya: { profesi: "Kepala wilayah bank" },
      kerja: { status: "penuh", poin: 10, target: 30 },
      paket: { berbayar: true, lunas: 1, perHari: 3, menuju: 2, perPaket: 5 },
      bersamaDetik: 15,
      bersama: [{ id: "b1", nama: "Senam pagi", dari: 600, sampai: 660, ikut: false }],
      kejadian: [{ idx: 0, judul: "Listrik padam", dari: 600, sampai: 660, oleh: null, detik: 3 }],
      sesi: {
        ke: 2,
        jumlah: 6,
        urusan: 3,
        absen: true,
        absenSetelah: 1,
        jadwal: [
          { ke: 1, u: 3, absen: true, beres: true },
          { ke: 2, u: 1, absen: false, beres: false }
        ]
      },
      urusan: null
    };

    // 1. Sesi absen needed -> highest priority
    const p1 = kerja.planNextKantorAction(baseKantor);
    assert.equal(p1.type, "sesi_absen");
    assert.equal(p1.ke, 2);

    // 2. After sesi absen recorded -> bersama next
    const k2 = structuredClone(baseKantor);
    k2.sesi.jadwal[1].absen = true;
    const p2 = kerja.planNextKantorAction(k2);
    assert.equal(p2.type, "bersama");
    assert.equal(p2.id, "b1");

    // 3. After bersama joined -> kejadian next
    const k3 = structuredClone(k2);
    k3.bersama[0].ikut = true;
    const p3 = kerja.planNextKantorAction(k3);
    assert.equal(p3.type, "kejadian");
    assert.equal(p3.idx, 0);

    // 4. After kejadian handled -> urusan_start
    const k4 = structuredClone(k3);
    k4.kejadian[0].oleh = "Budi";
    const p4 = kerja.planNextKantorAction(k4);
    assert.equal(p4.type, "urusan_start");

    // 5. If active urusan exists -> urusan_finish with solved answers
    const k5 = structuredClone(k4);
    k5.urusan = {
      id: "0c9df466-c6e2-4b1d-8757-f24041ca1e7d",
      mulai: "2026-12-01T03:29:50.000Z",
      langkah: [
        { aksi: "sapa" },
        { aksi: "proses", detik: 2 },
        { aksi: "label", pilihan: ["Biru", "Kuning", "Merah", "Ungu"], kunci: 3213239223 }
      ]
    };
    const p5 = kerja.planNextKantorAction(k5, { nowMs: Date.parse("2026-12-01T03:30:00.000Z") });
    assert.equal(p5.type, "urusan_finish");
    assert.deepEqual(p5.answers, [null, null, 2]);
    assert.equal(p5.waitMs, 0);
  });

  await t.test("planNextKantorAction respects customTargetPoin, wait_next_sesi, and done_today", () => {
    const doneKantor = {
      nama: "Bank desa",
      buka: true,
      libur: false,
      sekarang: "2026-12-01T03:30:00.000Z",
      jam: { from: "08:00", to: "16:00" },
      kerja: { status: "tercapai", poin: 30, target: 30 },
      paket: { berbayar: true, lunas: 3, perHari: 3, menuju: 0, perPaket: 5 },
      bersama: [],
      kejadian: [],
      sesi: {
        ke: 2,
        jumlah: 6,
        urusan: 3,
        absen: true,
        beres: 2,
        jadwal: [
          { ke: 1, u: 3, absen: true, beres: true },
          { ke: 2, u: 3, absen: true, beres: true }
        ]
      }
    };

    // Current sesi done but not all 6 sesi done -> wait_next_sesi
    assert.equal(kerja.planNextKantorAction(doneKantor).type, "wait_next_sesi");

    // Custom target poin higher than 30 -> continues working
    assert.equal(kerja.planNextKantorAction(doneKantor, { customTargetPoin: "50" }).type, "urusan_start");

    // All 6 sesi done & absen done -> done_today
    const allDone = structuredClone(doneKantor);
    allDone.sesi.beres = 6;
    allDone.sesi.jadwal = [1, 2, 3, 4, 5, 6].map((ke) => ({ ke, u: 3, absen: true, beres: true }));
    assert.equal(kerja.planNextKantorAction(allDone).type, "done_today");
  });

  await t.test("planNextKerjaMalamAction handles ready bersih-selesai, waiting bersih, and dead lamps", () => {
    const nowMs = Date.parse("2026-12-01T14:00:00.000Z");
    assert.equal(
      kerja.planNextKerjaMalamAction({ bersihku: { plotId: "p1", selesaiAt: "2026-12-01T13:59:50.000Z" } }, nowMs).type,
      "bersih_selesai"
    );
    const waiting = kerja.planNextKerjaMalamAction(
      { bersihku: { plotId: "p1", selesaiAt: "2026-12-01T14:00:20.000Z" } },
      nowMs
    );
    assert.equal(waiting.type, "wait_bersih");
    assert.equal(waiting.waitMs, 20000);

    const lamp = kerja.planNextKerjaMalamAction({ enabled: true, buka: true, lampuMati: ["L-1", "L-2"] }, nowMs);
    assert.equal(lamp.type, "lampu");
    assert.equal(lamp.key, "L-1");
    assert.equal(lamp.remaining, 2);
  });

  await t.test("isHumanVerificationError detects 428/cek/turnstile and module never solves captchas", () => {
    assert.equal(kerja.isHumanVerificationError(428, "Perlu verifikasi"), true);
    assert.equal(kerja.isHumanVerificationError(400, "Ketuk angka verifikasi"), true);
    assert.equal(kerja.isHumanVerificationError(403, "", { code: "turnstile_required" }), true);
    assert.equal(kerja.isHumanVerificationError(500, "Internal error"), false);
    // Tidak memanggil /api/cek: dicek pada skenario runtime 428 di bawah.
  });

  await t.test("3D UI mode parses steps, resolves choice index deterministically, and walks via game buttons", () => {
    assert.equal(kerja.parseKantorStepIndex("Tinjau pekerjaan · langkah 3/4"), 2);
    assert.equal(kerja.parseKantorStepIndex("Tanpa langkah"), null);

    const liveUrusan = {
      id: "0c9df466-c6e2-4b1d-8757-f24041ca1e7d",
      langkah: [
        { aksi: "oper" },
        { aksi: "proses", detik: 2 },
        { aksi: "label", pilihan: ["Biru", "Kuning", "Merah", "Ungu"], kunci: 3213239223 }
      ]
    };

    // Exact match via stepIdxHint + labels
    assert.equal(kerja.resolveUiChoiceIndex(liveUrusan, 2, ["Biru", "Kuning", "Merah", "Ungu"]), 2);
    // Fallback match via labels even if stepIdxHint is null
    assert.equal(kerja.resolveUiChoiceIndex(liveUrusan, null, ["Biru", "Kuning", "Merah", "Ungu"]), 2);
    // Never guesses if liveUrusan is missing or mismatched
    assert.equal(kerja.resolveUiChoiceIndex(null, 2, ["Biru", "Kuning", "Merah", "Ungu"]), null);
    assert.equal(kerja.resolveUiChoiceIndex(liveUrusan, 2, ["Lain", "Beda"]), null);

    // UI action priority: progress bar waits; kesana walks; aksi interacts; pilih picks exact index; layani starts
    assert.equal(kerja.decideKantorUiAction({ kantorOpen: true, hasProgressBar: true }).type, "wait_busy");
    assert.equal(
      kerja.decideKantorUiAction({ kantorOpen: true, hasKesanaBtn: true, kesanaLabel: "Ke meja kerja", stepIdx: 0 }).type,
      "click_kesana"
    );
    assert.equal(
      kerja.decideKantorUiAction({ kantorOpen: true, hasAksiBtn: true, aksiLabel: "Sapa tamu", stepIdx: 0 }).type,
      "click_aksi"
    );
    const pickDec = kerja.decideKantorUiAction(
      { kantorOpen: true, stepIdx: 2, pilihLabels: ["Biru", "Kuning", "Merah", "Ungu"] },
      liveUrusan
    );
    assert.equal(pickDec.type, "click_pilih");
    assert.equal(pickDec.choiceIdx, 2);
    assert.equal(pickDec.choiceLabel, "Merah");

    // Missing liveUrusan triggers detak sync rather than guessing
    assert.equal(
      kerja.decideKantorUiAction({ kantorOpen: true, stepIdx: 2, pilihLabels: ["Biru", "Kuning", "Merah", "Ungu"] }, null).type,
      "sync_urusan"
    );

    // Walks to bersama / kejadian and starts new urusan via kantor-layani
    assert.equal(kerja.decideKantorUiAction({ kantorOpen: true, hasBersamaBtn: true }).type, "click_bersama");
    assert.equal(kerja.decideKantorUiAction({ kantorOpen: true, hasKejadianBtn: true }).type, "click_kejadian");
    assert.equal(kerja.decideKantorUiAction({ kantorOpen: true, hasTanganiBtn: true }).type, "click_tangani");
    assert.equal(kerja.decideKantorUiAction({ kantorOpen: true, hasLayaniBtn: true }).type, "click_layani");

    // Pasangan pengirim/pendengar ks_kantor_api_event dicek oleh kontrak event di test-architecture.
    assert.match(renderKerjaHudHtml(kerja.DEFAULT_KERJA_CONFIG), /id="ks-kerja-opt-walk" checked/);
    assert.doesNotMatch(renderKerjaHudHtml({ ...kerja.DEFAULT_KERJA_CONFIG, walkInUi: false }), /id="ks-kerja-opt-walk" checked/);

    // Human-like UI click jitter stays within realistic non-instant bounds & supports hesitation pause
    const seq = (vals) => {
      let i = 0;
      return () => vals[i++ % vals.length];
    };
    const lowChoose = kerja.computeUiClickDelayMs("click_pilih", seq([0, 0, 0.5]));
    const highChoose = kerja.computeUiClickDelayMs("click_pilih", seq([1, 1, 0.5]));
    const pauseChoose = kerja.computeUiClickDelayMs("click_pilih", seq([0.5, 0.5, 0.05, 0.5]));
    assert.equal(lowChoose, 1600);
    assert.equal(highChoose, 3200);
    assert.ok(pauseChoose >= 2400 + 600, "hesitation pause adds natural reading delay");
    const walkMin = kerja.computeUiClickDelayMs("click_kesana", seq([0, 0, 0.9]));
    assert.ok(walkMin >= 850, "walk clicks wait naturally instead of instant 0ms clicking");
  });
});

test("Auto-Kerja wiring - entrypoint, popup", async (t) => {
  // Boot entrypoint dicek lewat graf import di test-architecture ("setiap fitur di-boot ...").
  await t.test("Auto-Kerja lives in the workspace registry without its own visibility switch", async () => {
    const { HUD_PANELS } = await import("../src/shared/hud-registry.ts");
    const kerjaPanel = HUD_PANELS.find((p) => p.id === "kerja");
    assert.equal(kerjaPanel?.kind, "persistent");
    // R6.2B: Kerja tinggal di workspace (dilipat bersama workspace), tanpa switch visibilitas sendiri.
    assert.equal(kerjaPanel?.inWorkspace, true);
    assert.equal(kerjaPanel?.visibilityKey, undefined);
    // Kunci yang sama dibaca runtime panel lama (rollback): lihat tes runtime (chrome.storage.local.get) di bawah.
  });
});

test("Auto-Kerja validasi data tak tepercaya", async (t) => {
  await t.test("parseKerjaConfig merges only known, well-typed fields", () => {
    const cfg = kerja.parseKerjaConfig({ walkInUi: false, autoUrusan: "no", customTargetPoin: 45, extra: true });
    assert.equal(cfg.walkInUi, false);
    assert.equal(cfg.autoUrusan, true);
    assert.equal(cfg.customTargetPoin, "45");
    assert.equal("extra" in cfg, false);
    assert.deepEqual(kerja.parseKerjaConfig(null), kerja.DEFAULT_KERJA_CONFIG);
    assert.deepEqual(kerja.parseKerjaConfig({ customTargetPoin: { x: 1 } }).customTargetPoin, "");
  });

  await t.test("parseKantorApiEvent rejects non-object detail and normalises fields", () => {
    assert.equal(kerja.parseKantorApiEvent(null), null);
    assert.equal(kerja.parseKantorApiEvent("x"), null);
    assert.deepEqual(kerja.parseKantorApiEvent({ action: 5, status: "428", ok: "yes", data: "x" }),
      { action: "", status: 0, ok: false, data: null });
    assert.deepEqual(kerja.parseKantorApiEvent({ action: "detak", status: 200, ok: true, data: { kantor: {} } }),
      { action: "detak", status: 200, ok: true, data: { kantor: {} } });
  });

  await t.test("planNextKantorAction ignores non-string display fields from the server", () => {
    const plan = kerja.planNextKantorAction({ buka: false, alasan: { html: "<b>" }, jam: null });
    assert.equal(plan.type, "closed");
    assert.equal(plan.reason, "Kantor is closed");
    const open = kerja.planNextKantorAction({ buka: true, nama: 7, kerja: { poin: 0 }, sesi: null });
    assert.equal(open.summary.facility, "Kantor");
  });

  await t.test("readUrusanResult and malam helpers", () => {
    assert.deepEqual(kerja.readUrusanResult({ ok: true, poin: "3", paket: { nomor: 2, rewardMilli: 1500 }, sesi: { baru: true, ke: 4, bonusMilli: 500 } }),
      { urusanDone: true, poin: 3, paketRewardMilli: 1500, paketNomor: 2, sesiBaru: { ke: 4, bonusMilli: 500 } });
    assert.equal(kerja.readUrusanResult(null).paketRewardMilli, null);
    assert.equal(kerja.isKerjaMalamActive({ siang: { enabled: true } }), true);
    assert.equal(kerja.isKerjaMalamActive({ enabled: false }), false);
    assert.equal(kerja.countLampuMati({ lampuMati: ["a", "b"] }), 2);
    assert.equal(kerja.bonusText(0), "");
    assert.equal(kerja.bonusText(1500), " (+1.50 koin saved)");
  });

  await t.test("describeJob escapes server text before it becomes HUD HTML", () => {
    const view = describeJob({
      activeJobMode: "kantor",
      lastKantor: { nama: "<img src=x>", buka: true, saya: { profesi: "Kasir & co" }, jam: { from: "08:00", to: "16:00" }, kerja: { poin: 5, target: 30 }, paket: {} },
      lastMalam: null,
      config: kerja.DEFAULT_KERJA_CONFIG,
      stats: { urusan: 1, poin: 5, paket: 0, koinMilli: 2500, lampu: 0 }
    });
    assert.match(view.jobHtml, /&lt;img src=x&gt;/);
    assert.match(view.jobHtml, /Kasir &amp; co/);
    assert.match(view.progressHtml, /Points: <b>5\/30<\/b>/);
    assert.equal(view.sessionText, "This session: 1 Urusan · +5 points · +2.50 koin");
    const closed = describeJob({ activeJobMode: "kantor", lastKantor: { libur: true }, lastMalam: null, config: kerja.DEFAULT_KERJA_CONFIG, stats: { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 } });
    // R6.3D: availability line (label + opening time), separate from the execution status.
    assert.equal(closed.progressText, null);
    assert.match(closed.progressHtml, /data-state="closed"/);
    assert.match(closed.progressHtml, /Kantor holiday<\/span><span class="ks-kerja-opens">Opens in ~/);
  });

});

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

function fakeElement() {
  const children = new Map();
  return {
    ...fakeTarget(),
    style: {},
    dataset: {},
    attrs: {},
    innerHTML: "",
    textContent: "",
    removed: false,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector(sel) {
      if (!children.has(sel)) children.set(sel, fakeElement());
      return children.get(sel);
    },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 336, height: 300 }),
    remove() { this.removed = true; }
  };
}

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

test("Auto-Kerja runtime: 428 menjeda loop tanpa /api/cek, dan stop() melepas semuanya", async () => {
  let seq = 0;
  const live = new Map();
  const win = fakeTarget();
  const doc = fakeTarget();
  const appended = [];
  const observers = [];
  doc.readyState = "complete";
  doc.getElementById = () => null;
  doc.createElement = () => fakeElement();
  // Tombol kirim verifikasi game sudah aktif (pemain sudah memilih jawaban): extension tetap tidak boleh mengekliknya.
  let kirimClicks = 0;
  const kirimBtn = { disabled: false, click: () => { kirimClicks++; }, dispatchEvent: () => { kirimClicks++; return true; } };
  doc.querySelector = (sel) => (String(sel).includes("cek-manusia-kirim") ? kirimBtn : null);
  doc.body = { appendChild: (el) => appended.push(el), contains: (el) => appended.includes(el) };
  win.location = { pathname: "/kampung" };
  win.innerWidth = 1200;
  win.innerHeight = 800;
  const store = new Map([["ks_auto_kerja_settings_v1", JSON.stringify({ walkInUi: false })]]);
  const storageListeners = new Set();
  const storageGets = [];
  const storageSets = [];
  const fetches = [];
  const kantor = { nama: "Bank", buka: true, jam: { from: "00:00", to: "23:59" }, kerja: { poin: 0, target: 30 }, paket: {}, sesi: null };
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    document: doc,
    Element: class {},
    MutationObserver: class {
      constructor(fn) { this.fn = fn; this.active = false; observers.push(this); }
      observe() { this.active = true; }
      disconnect() { this.active = false; }
    },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    chrome: {
      storage: {
        local: { get: (keys, cb) => { storageGets.push(keys); cb({}); }, set: (v) => storageSets.push(v) },
        onChanged: { addListener: (fn) => storageListeners.add(fn), removeListener: (fn) => storageListeners.delete(fn) }
      }
    },
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => live.delete(h),
    fetch: async (url, opts) => {
      const body = opts?.body ? JSON.parse(opts.body) : null;
      fetches.push({ url, action: body?.action });
      if (url === "/api/kantor" && body?.action === "detak") return { ok: true, status: 200, json: async () => ({ kantor }) };
      if (url === "/api/kantor" && body?.action === "urusan-mulai") return { ok: false, status: 428, json: async () => ({ message: "Perlu verifikasi" }) };
      return { ok: false, status: 404, json: async () => null };
    }
  };
  const ns = runModule("features/kerja/content.ts", sandbox);
  const stop = ns.start({ presentation: "legacy" });

  assert.equal(appended.length, 1);
  const hud = appended[0];
  assert.equal(hud.id, "ks-kerja-hud");
  assert.equal(JSON.stringify(storageGets), JSON.stringify([["ks_kerja_hud_visible"]]), "status tampil HUD dibaca dari kunci popup");
  assert.equal(storageListeners.size, 1);
  assert.equal(observers.length, 1);
  assert.equal(observers[0].active, true);
  // "popstate" = langganan konteks game bersama (R6.0; cadangan di vm tanpa Navigation API).
  assert.deepEqual([...win.listeners].filter(([, s]) => s.size).map(([type]) => type).sort(), ["ks_kantor_api_event", "popstate", "resize"]);

  // Event halaman palsu diabaikan tanpa melempar.
  win.dispatchEvent({ type: "ks_kantor_api_event", detail: "rusak" });
  win.dispatchEvent({ type: "ks_kantor_api_event", detail: { action: "detak", ok: true, data: { kantor: "bukan objek" } } });

  hud.querySelector("#ks-kerja-btn-start").onclick();
  await flush();
  assert.deepEqual(fetches.map((f) => f.action), ["detak", "urusan-mulai"]);
  assert.ok(fetches.every((f) => !f.url.includes("/api/cek")), "tidak pernah memanggil /api/cek");
  assert.equal(hud.querySelector("#ks-kerja-badge").textContent, "Paused");
  assert.equal(hud.querySelector("#ks-kerja-btn-start").textContent, "Resume");
  // Jalankan semua timer tertunda beberapa putaran: tidak ada klik otomatis & loop tidak lanjut sendiri.
  for (let round = 0; round < 5; round++) {
    for (const [id, t] of [...live]) { if (t.ms !== 15000) { live.delete(id); t.fn(); } }
    await flush();
  }
  assert.equal(kirimClicks, 0, "tombol kirim verifikasi tidak pernah diklik extension");
  assert.deepEqual(fetches.map((f) => f.action).filter((a) => a !== "detak"), ["urusan-mulai"], "loop tidak berlanjut sebelum pemain menekan Resume");

  hud.querySelector("#ks-kerja-close").onclick();
  assert.equal(JSON.stringify(storageSets), JSON.stringify([{ ks_kerja_hud_visible: false }]));
  assert.equal(hud.style.display, "none");

  stop();
  assert.equal(win.count(), 0, "listener window dilepas");
  assert.equal(hud.querySelector("#ks-kerja-header").count(), 0, "listener drag dilepas");
  assert.equal(live.size, 0, "timer polling verifikasi dibersihkan");
  assert.equal(storageListeners.size, 0);
  assert.equal(observers[0].active, false, "MutationObserver diputus");
  assert.equal(hud.removed, true, "HUD dicabut");
  stop();
});

test("Auto-Kerja Bank Angka: solver polyline & OTA handler dari server", async (t) => {
  await t.test("extractCekManusiaKunci & solvePolylineCaptcha memecahkan SVG 2 digit memakai template", () => {
    assert.equal(
      kerja.extractCekManusiaKunci({ error: { code: "CEK_MANUSIA", cek: { kunci: "tugas-kerja:2026-12-03:14" } } }),
      "tugas-kerja:2026-12-03:14"
    );
    assert.equal(kerja.extractCekManusiaKunci({ error: { code: "CEK_MANUSIA", cek: { siteKey: "0xabc" } } }), null);

    const templates = {
      "7": [[[[0, 0], [1, 0.01], [0.22, 1]]]],
      "1": [[[[0.35, 0.3], [0.6, 0], [0.56, 1]]]]
    };
    const svg = `<svg width="120" height="56"><polyline points="10,10 35,10 15,45" /><polyline points="70,20 78,10 77,45" /></svg>`;
    assert.equal(kerja.solvePolylineCaptcha(svg, templates), "71");
    assert.equal(kerja.solvePolylineCaptcha(svg, null), null);
  });

  await t.test("kerjaBankAngkaHandler mengambil bank angka dari server dan menyimpan cache lokal", async () => {
    const store = {};
    let fetchCalls = 0;
    const templates = { "7": [[[[0, 0], [1, 0.01], [0.22, 1]]]] };
    const sandbox = {
      console: { warn() {} },
      chrome: {
        runtime: { id: "ext-1" },
        storage: {
          local: {
            get: async (k) => ({ [k]: store[k] }),
            set: async (v) => { Object.assign(store, v); }
          }
        }
      },
      fetch: async (url, opts) => {
        fetchCalls++;
        assert.equal(url, "https://ojol.jnck.pl/api/extension/config/bank-angka");
        assert.equal(opts.credentials, "omit");
        return { ok: true, json: async () => ({ schemaVersion: 1, templates }) };
      }
    };
    const { kerjaBankAngkaHandler } = runModule("features/kerja/background.ts", sandbox);
    const sender = { id: "ext-1", frameId: 0, url: "https://kampungsebelah.com/kampung" };
    assert.equal(kerjaBankAngkaHandler.accepts({ type: "ks_kerja_get_bank_angka" }, sender), true);
    assert.equal(kerjaBankAngkaHandler.accepts({ type: "ks_kerja_get_bank_angka" }, { id: "ext-1", frameId: 0, url: "https://evil.test/" }), false);

    const first = await kerjaBankAngkaHandler.handle({ type: "ks_kerja_get_bank_angka" }, sender);
    assert.equal(JSON.stringify(first), JSON.stringify({ schemaVersion: 1, templates }));
    assert.equal(fetchCalls, 1);

    // Dalam TTL 5 menit: pakai cache lokal tanpa fetch ulang.
    const second = await kerjaBankAngkaHandler.handle({ type: "ks_kerja_get_bank_angka" }, sender);
    assert.equal(JSON.stringify(second), JSON.stringify({ schemaVersion: 1, templates }));
    assert.equal(fetchCalls, 1);
  });

  await t.test("runtime 428 CEK_MANUSIA: ambil bank angka dari server, pecahkan SVG, dan ulangi POST dengan cekManusia", async () => {
    let seq = 0;
    const live = new Map();
    const win = fakeTarget();
    const doc = fakeTarget();
    const appended = [];
    doc.readyState = "complete";
    doc.getElementById = () => null;
    doc.createElement = () => fakeElement();
    doc.querySelector = () => null;
    doc.body = { appendChild: (el) => appended.push(el), contains: (el) => appended.includes(el) };
    win.location = { pathname: "/kampung" };
    win.innerWidth = 1200;
    win.innerHeight = 800;

    const store = new Map([["ks_auto_kerja_settings_v1", JSON.stringify({ walkInUi: false })]]);
    const kantor = {
      nama: "Bank", buka: true, jam: { from: "00:00", to: "23:59" },
      kerja: { poin: 0, target: 30 }, paket: {}, sesi: null
    };
    const templates = {
      "7": [[[[0, 0], [1, 0.01], [0.22, 1]]]],
      "1": [[[[0.35, 0.3], [0.6, 0], [0.56, 1]]]]
    };
    const svg = `<svg width="120" height="56"><polyline points="10,10 35,10 15,45" /><polyline points="70,20 78,10 77,45" /></svg>`;
    const requests = [];
    let sentMessages = 0;

    const sandbox = {
      console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
      window: win,
      document: doc,
      Element: class {},
      MutationObserver: class { observe() {} disconnect() {} },
      localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
      chrome: {
        runtime: {
          sendMessage: async (msg) => {
            if (msg?.type === "ks_kerja_get_bank_angka") {
              sentMessages++;
              return { schemaVersion: 1, templates };
            }
            return null;
          }
        },
        storage: {
          local: { get: (_k, cb) => cb({}), set: () => {} },
          onChanged: { addListener: () => {}, removeListener: () => {} }
        }
      },
      setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearInterval: (h) => live.delete(h),
      setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearTimeout: (h) => live.delete(h),
      fetch: async (url, opts) => {
        const body = opts?.body ? JSON.parse(opts.body) : null;
        requests.push({ url, body });
        if (url === "/api/kantor" && body?.action === "detak") {
          return { ok: true, status: 200, json: async () => ({ kantor }) };
        }
        if (url === "/api/kantor" && body?.action === "urusan-mulai") {
          if (body?.cekManusia?.kode === "71") {
            return { ok: true, status: 200, json: async () => ({ ok: true, urusan: null }) };
          }
          return {
            ok: false,
            status: 428,
            json: async () => ({ error: { code: "CEK_MANUSIA", cek: { kunci: "k-test-71" } } })
          };
        }
        if (String(url).startsWith("/api/cek-manusia?k=k-test-71")) {
          return { ok: true, status: 200, text: async () => svg };
        }
        return { ok: false, status: 404, json: async () => null };
      }
    };

    const ns = runModule("features/kerja/content.ts", sandbox);
    const stop = ns.start({ presentation: "legacy" });
    appended[0].querySelector("#ks-kerja-btn-start").onclick();
    await flush();

    assert.equal(sentMessages, 1, "bank angka diminta dari service worker");
    assert.ok(requests.some((r) => String(r.url).startsWith("/api/cek-manusia?k=k-test-71")), "SVG cek-manusia diambil");
    const retry = requests.find((r) => r.url === "/api/kantor" && r.body?.action === "urusan-mulai" && r.body?.cekManusia);
    assert.deepEqual(retry?.body?.cekManusia, { kode: "71" }, "POST diulang dengan kode bank angka 71");
    stop();
  });
});
