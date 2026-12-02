import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

globalThis.__KS_TEST_MODE__ = true;
await import(path.join(extDir, "kerja.js"));
const kerja = globalThis.__KS_KERJA_ENGINE__ || {};
const source = fs.readFileSync(path.join(extDir, "kerja.js"), "utf-8");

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
    assert.ok(!source.includes("/api/cek"), "kerja.js must never call /api/cek to solve captchas");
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

    // Verify inject.js emits ks_kantor_api_event
    const injectSrc = fs.readFileSync(path.join(extDir, "inject.js"), "utf-8");
    assert.match(injectSrc, /ks_kantor_api_event/);
    assert.match(source, /ks_kantor_api_event/);
    assert.match(source, /id="ks-kerja-opt-walk"/);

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

test("Auto-Kerja wiring - manifest, CRX, popup", async (t) => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(extDir, "manifest.json"), "utf-8"));

  await t.test("manifest loads kerja.js and keeps name <= 75 chars", () => {
    assert.ok(manifest.content_scripts[0].js.includes("kerja.js"));
    assert.ok(manifest.name.length <= 75, `manifest name too long (${manifest.name.length})`);
  });

  await t.test("extension_crx.py EXTENSION_FILES includes kerja.js", () => {
    const crx = fs.readFileSync(path.resolve(extDir, "../../app/web/extension_crx.py"), "utf-8");
    const block = crx.slice(crx.indexOf("EXTENSION_FILES = ("), crx.indexOf(")", crx.indexOf("EXTENSION_FILES = (")));
    assert.ok(block.includes('"kerja.js"'));
  });

  await t.test("popup includes Auto-Kerja HUD toggle matching storage key", () => {
    const html = fs.readFileSync(path.resolve(extDir, "popup.html"), "utf-8");
    const js = fs.readFileSync(path.resolve(extDir, "popup.js"), "utf-8");
    assert.ok(html.includes('id="btn-toggle-kerja-hud"'));
    assert.ok(js.includes("ks_kerja_hud_visible"));
    assert.ok(source.includes('"ks_kerja_hud_visible"'));
  });
});
