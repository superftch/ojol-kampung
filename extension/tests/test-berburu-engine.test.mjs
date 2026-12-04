import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { runModule } from "./helpers/bundle.mjs";
import { globalReferences } from "./helpers/analysis.mjs";
import * as berburu from "../src/features/berburu/engine.ts";
import { animalListHtml, hudMarkup, statsHtml } from "../src/features/berburu/hud.ts";
import { createInitialUiState } from "../src/features/berburu/content.ts";
import { buildObstacleGrid, buildWorldPathPositions, findForestPath } from "../src/features/berburu/nav.ts";
import { solveBallisticAim } from "../src/features/berburu/ballistics.ts";
import { isValidBerburuConfig } from "../src/core/messaging/contract.ts";
import { createWallhackState, matchesWallhackFilter, parseBerburuCmd } from "../src/features/berburu/page.ts";

test("Berburu Radar & Sniper Engine", async (t) => {
  await t.test("evaluateBagProfit computes 2 celeng + 3 babi net profit accurately", () => {
    const bag = ["celeng", "celeng", "babi-hutan", "babi-hutan", "babi-hutan"];
    const res = berburu.evaluateBagProfit(bag, 5, true);
    assert.equal(res.jumlah, 5);
    assert.equal(res.omzetKoin, 50);
    assert.equal(res.biayaIzin, 5);
    assert.equal(res.biayaPeluru, 0.5);
    assert.equal(res.netProfit, 44.5);
    assert.equal(res.totalPorsi, 19);
    assert.equal(res.counts.celeng, 2);
    assert.equal(res.counts["babi-hutan"], 3);
  });

  await t.test("evaluateBagProfit shows loss when hunting only hama (tupai/tikus) with izin", () => {
    const bag = ["tupai-kelapa", "tupai-kelapa", "tikus-sawah", "tikus-sawah", "tikus-sawah"];
    const res = berburu.evaluateBagProfit(bag, 5, true);
    assert.equal(res.omzetKoin, 3.4);
    assert.equal(res.netProfit, -2.1);
    assert.equal(res.totalPorsi, 0);
  });

  await t.test("selectBestTarget prioritizes charging boar, then clear LOS high-ROI target", () => {
    const animals = [
      { i: 1, jenis: "ayam-hutan", dist: 15, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.3, keadaan: "tenang" },
      { i: 2, jenis: "babi-hutan", dist: 35, hidup: true, los: true, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" },
      { i: 3, jenis: "babi-hutan", dist: 12, hidup: true, los: false, energiSampai: 0.95, energiKepala: 0.5, keadaan: "tenang" }
    ];
    const best = berburu.selectBestTarget(animals, "high-roi");
    assert.equal(best.i, 2);

    const withCharging = [
      ...animals,
      { i: 4, jenis: "babi-hutan", dist: 20, hidup: true, los: false, energiSampai: 0.8, energiKepala: 0.5, keadaan: "seruduk" }
    ];
    const urgent = berburu.selectBestTarget(withCharging, "high-roi");
    assert.equal(urgent.i, 4);

    const withCeleng = [
      ...animals,
      { i: 5, jenis: "celeng", dist: 33, hidup: true, los: true, energiSampai: 0.6, energiKepala: 0.55, keadaan: "tenang" }
    ];
    const bestCeleng = berburu.selectBestTarget(withCeleng, "high-roi");
    assert.equal(bestCeleng.i, 5);
    assert.equal(berburu.filterAnimals(withCeleng, "celeng").length, 1);
  });

  await t.test("canAutoShoot enforces safety, scope, cocking, ammo, LOS, and lethal energy", () => {
    const baseSnap = {
      ready: true,
      me: { v: 0 },
      state: { jatuh: false, kokang: null, peluru: 10, teropong: true, bidik: 0.99 }
    };
    const goodTarget = { i: 1, hidup: true, los: true, energiSampai: 0.75, energiKepala: 0.5 };
    assert.equal(berburu.canAutoShoot(baseSnap, goodTarget), true);

    assert.equal(berburu.canAutoShoot({ ...baseSnap, state: { ...baseSnap.state, kokang: 1 } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, state: { ...baseSnap.state, peluru: 0 } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, state: { ...baseSnap.state, teropong: false } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, state: { ...baseSnap.state, bidik: 0.93 } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, me: { v: 1.5 } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot(baseSnap, { ...goodTarget, los: false }), false);
    assert.equal(berburu.canAutoShoot(baseSnap, { ...goodTarget, energiSampai: 0.4 }), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, me: { v: 0, aimLockedId: 2 } }, goodTarget), false);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, me: { v: 0, aimLockedId: 1 } }, { ...goodTarget, aimErr: 0.004 }), true);
    assert.equal(berburu.canAutoShoot({ ...baseSnap, me: { v: 0, aimLockedId: 1 } }, { ...goodTarget, aimErr: 0.02 }), false);
    assert.equal(berburu.canAutoShoot(baseSnap, { ...goodTarget, laju: 4.0, dist: 20 }), false);
  });

  await t.test("computeRelativeDirection formats angles into readable English compass cues", () => {
    assert.equal(berburu.computeRelativeDirection(0), "Ahead");
    assert.equal(berburu.computeRelativeDirection(Math.PI), "Behind");
    assert.ok(berburu.computeRelativeDirection(Math.PI / 4).startsWith("Left"));
    assert.ok(berburu.computeRelativeDirection(-Math.PI / 4).startsWith("Right"));
  });

  await t.test("decideAutoHuntAction orchestrates dodge, ambil, corpse walk, aim_shoot, and approach", () => {
    const baseState = { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true };
    const snapWalk = {
      ready: true,
      state: baseState,
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 50, z: 60, dist: 70, hidup: true, los: false, energiSampai: 0.4, energiKepala: 0.5, keadaan: "tenang" }]
    };
    const d1 = berburu.decideAutoHuntAction(snapWalk, "high-roi");
    assert.equal(d1.type, "walk");
    assert.equal(d1.walkOpts.run, true);
    assert.equal(d1.walkOpts.crouch, false);

    const snapNoCrouch = {
      ready: true,
      me: { x: 0, z: 0 },
      state: baseState,
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 35, z: 35, dist: 42, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }]
    };
    const dApproach = berburu.decideAutoHuntAction(snapNoCrouch, "high-roi");
    assert.equal(dApproach.type, "walk");
    assert.equal(dApproach.walkOpts.crouch, false);
    assert.equal(dApproach.walkOpts.run, false);
    assert.equal(dApproach.walkOpts.stopRadius, 22);

    const snapFlank = {
      ready: true,
      me: { x: 0, z: 0 },
      hutan: { luas_m: 200 },
      state: baseState,
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 24, dist: 24, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }]
    };
    const dFlank = berburu.decideAutoHuntAction(snapFlank, "high-roi");
    assert.equal(dFlank.type, "walk");
    assert.equal(dFlank.walkOpts.crouch, true);
    assert.notEqual(dFlank.walkOpts.x, 0);

    const snapRetreat = {
      ready: true,
      me: { x: 50, z: 50 },
      hutan: { luas_m: 200 },
      state: baseState,
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 50, z: 60, dist: 10, hidup: true, los: false, energiSampai: 0.9, energiKepala: 0.5, keadaan: "waspada", seruduk: true }]
    };
    const dRetreat = berburu.decideAutoHuntAction(snapRetreat, "high-roi");
    assert.equal(dRetreat.type, "walk");
    assert.equal(dRetreat.intent, "danger");
    assert.equal(dRetreat.walkOpts.crouch, false);
    assert.equal(dRetreat.walkOpts.run, false, "babi yang baru waspada dijauhi tanpa lari (lari membuatnya kabur)");
    assert.ok(dRetreat.walkOpts.z < 50, "Should retreat away from alert boar");

    const snapNonTargetNear = {
      ready: true,
      state: baseState,
      animals: [
        { i: 1, jenis: "ayam-hutan", nama: "Ayam hutan", x: 10, z: 10, dist: 15, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.3, keadaan: "tenang" },
        { i: 2, jenis: "babi-hutan", nama: "Babi hutan", x: 50, z: 60, dist: 72, hidup: true, los: false, energiSampai: 0.4, energiKepala: 0.5, keadaan: "tenang" }
      ]
    };
    const dSprintIgnoreAyam = berburu.decideAutoHuntAction(snapNonTargetNear, "babi");
    assert.equal(dSprintIgnoreAyam.type, "walk");
    assert.equal(dSprintIgnoreAyam.walkOpts.run, true);
    assert.equal(dSprintIgnoreAyam.walkOpts.crouch, false);

    const snapShoot = {
      ready: true,
      state: baseState,
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 20, z: 20, dist: 28, hidup: true, los: true, energiSampai: 0.85, energiKepala: 0.5, keadaan: "tenang" }]
    };
    const d2 = berburu.decideAutoHuntAction(snapShoot, "high-roi");
    assert.equal(d2.type, "aim_shoot");

    const snapCorpseMulti = {
      ready: true,
      state: baseState,
      animals: [
        { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 20, z: 20, dist: 12, hidup: false, keadaan: "mati" },
        { i: 2, jenis: "celeng", nama: "Celeng", x: 15, z: 15, dist: 18, hidup: true, los: true, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }
      ]
    };
    // Living shootable target nearby should be shot first before sprinting to loot corpse
    const dMultiShoot = berburu.decideAutoHuntAction(snapCorpseMulti, "high-roi");
    assert.equal(dMultiShoot.type, "aim_shoot");
    assert.equal(dMultiShoot.target.i, 2);

    const snapCorpse = {
      ready: true,
      state: baseState,
      animals: [
        { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 20, z: 20, dist: 12, hidup: false, keadaan: "mati" },
        { i: 2, jenis: "celeng", nama: "Celeng", x: 45, z: 45, dist: 45, hidup: true, los: false, energiSampai: 0.5, energiKepala: 0.5, keadaan: "tenang" }
      ]
    };
    const d3 = berburu.decideAutoHuntAction(snapCorpse, "high-roi");
    assert.equal(d3.type, "walk");
    assert.equal(d3.walkOpts.stopRadius, 1.6);
    assert.equal(d3.walkOpts.run, true);
    assert.equal(d3.walkOpts.crouch, false);

    const snapAmbil = {
      ready: true,
      state: { ...baseState, ambil: { i: 1, nama: "Babi hutan" } },
      animals: []
    };
    const d4 = berburu.decideAutoHuntAction(snapAmbil, "high-roi");
    assert.equal(d4.type, "ambil");
  });

  await t.test("decideAutoHuntAction: babi menyeruduk ditembak bila masih sempat, dihindari bila terlalu dekat", () => {
    const st = { jatuh: false, ambil: null, peluru: 6, kokang: null, teropong: true };
    const boar = (dist) => ({ i: 4, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: dist, dist, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.5, keadaan: "seruduk", seruduk: true });
    const far = berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [boar(12)] });
    assert.equal(far.type, "aim_shoot");
    assert.equal(far.target.i, 4);
    assert.equal(berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [boar(5)] }).type, "dodge");
    assert.equal(berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: { ...st, peluru: 0 }, animals: [boar(12)] }).type, "dodge");
    assert.equal(berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [{ ...boar(12), los: false }] }).type, "dodge");
  });

  await t.test("decideAutoHuntAction: peluru habis dan jatah penuh menghentikan Auto-Buru", () => {
    const st = { jatuh: false, ambil: null, peluru: 0, kokang: null, teropong: false };
    const babi = { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 60, dist: 60, hidup: true, los: false, energiSampai: 0.4, energiKepala: 0.5, keadaan: "tenang" };
    const corpse = { i: 2, jenis: "ayam-hutan", nama: "Ayam hutan", x: 3, z: 4, dist: 5, hidup: false, keadaan: "mati" };
    const empty = berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [babi] });
    assert.equal(empty.type, "stop");
    assert.match(empty.reason, /Out of ammo/);
    // Bangkai yang tersisa tetap diambil walau peluru habis.
    const loot = berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [babi, corpse] });
    assert.equal(loot.type, "walk");
    assert.equal(loot.intent, "corpse");
    // Peluru tidak dilaporkan: tidak dianggap habis.
    const { peluru: _p, ...noAmmoInfo } = st;
    assert.equal(berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: noAmmoInfo, animals: [babi] }).type, "walk");

    const full = berburu.decideAutoHuntAction({ ready: true, state: { ...st, peluru: 5, ambil: { i: 2 } }, animals: [babi] }, "high-roi", null, { quota: { hariIni: 5, perHari: 5 } });
    assert.equal(full.type, "stop");
    assert.match(full.reason, /5\/5/);
    assert.equal(berburu.decideAutoHuntAction({ ready: true, state: { ...st, peluru: 5, ambil: { i: 2 } }, animals: [] }, "high-roi", null, { quota: { hariIni: 4, perHari: 5 } }).type, "ambil");

    assert.deepEqual(berburu.parseDailyQuota(" 3/5"), { hariIni: 3, perHari: 5 });
    assert.deepEqual(berburu.parseDailyQuota("🎯 5 / 5"), { hariIni: 5, perHari: 5 });
    assert.equal(berburu.parseDailyQuota("2"), null, "mode latihan hanya menampilkan jumlah mati");
    assert.equal(berburu.parseDailyQuota("0/0"), null);
    assert.equal(berburu.parseDailyQuota(undefined), null);
  });

  await t.test("decideAutoHuntAction: mendekati bangkai dan mundur tanpa membuat target kabur", () => {
    const st = { jatuh: false, ambil: null, peluru: 6, kokang: null, teropong: false };
    const corpse = { i: 2, jenis: "ayam-hutan", nama: "Ayam hutan", x: 3, z: 4, dist: 5, hidup: false, keadaan: "mati" };
    const calmNear = { i: 3, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 30, dist: 30, hidup: true, los: false, energiSampai: 0.9, energiKepala: 0.5, keadaan: "tenang" };
    const quiet = berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [corpse, calmNear] });
    assert.equal(quiet.intent, "corpse");
    assert.equal(quiet.walkOpts.run, false, "babi tenang dalam jangkauan dengar: jalan, bukan lari");

    const ayamTooClose = { i: 5, jenis: "ayam-hutan", nama: "Ayam hutan", x: 0, z: 8, dist: 8, hidup: true, los: true, energiSampai: 0.1, energiKepala: 0.3, keadaan: "tenang" };
    const back = berburu.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, hutan: { luas_m: 200 }, state: st, animals: [ayamTooClose] });
    assert.equal(back.intent, "retreat");
    assert.equal(back.walkOpts.run, false);
    assert.equal(back.walkOpts.crouch, true);
  });

  await t.test("decisionLocksTarget: kunci hanya untuk target buruan", () => {
    const a = { i: 1 };
    assert.equal(berburu.decisionLocksTarget({ type: "aim_shoot", target: a, reason: "" }), true);
    for (const intent of ["approach", "flank", "retreat"]) {
      assert.equal(berburu.decisionLocksTarget({ type: "walk", intent, target: a, walkOpts: {}, reason: "" }), true, intent);
    }
    for (const intent of ["corpse", "danger"]) {
      assert.equal(berburu.decisionLocksTarget({ type: "walk", intent, target: a, walkOpts: {}, reason: "" }), false, intent);
    }
    assert.equal(berburu.decisionLocksTarget({ type: "dodge", target: a, reason: "" }), false);
    assert.equal(berburu.decisionLocksTarget({ type: "ambil", target: a, reason: "" }), false);
  });

  await t.test("createCommandGate: perintah identik disaring per saluran, dikirim ulang setelah refresh", () => {
    const gate = berburu.createCommandGate(1000);
    assert.equal(gate.allow("move", "walk:1:2", 0), true);
    assert.equal(gate.allow("move", "walk:1:2", 500), false);
    assert.equal(gate.allow("aim", "stop", 500), true, "saluran lain tidak terpengaruh");
    assert.equal(gate.allow("move", "walk:1:2", 1000), true, "dikirim ulang setelah 1 dtk");
    assert.equal(gate.allow("move", "stop", 1100), true);
    assert.equal(gate.allow("move", "walk:1:2", 1150), true, "perintah berbeda dari terakhir");
    gate.reset("move");
    assert.equal(gate.allow("move", "walk:1:2", 1160), true);
    gate.reset();
    assert.equal(gate.allow("aim", "stop", 1170), true);
  });

  await t.test("createManualOverride: WASD menjeda, lanjut setelah dilepas", () => {
    const m = berburu.createManualOverride(1500);
    assert.equal(m.press("q"), false, "bukan tombol gerak");
    assert.equal(m.isPaused(0), false);
    assert.equal(m.press("W"), true, "tekanan pertama");
    assert.equal(m.press("a"), false);
    m.release("w", 100);
    assert.equal(m.isPaused(5000), true, "masih ada tombol ditahan");
    m.release("A", 200);
    assert.equal(m.isHeld(), false);
    assert.equal(m.isPaused(1600), true);
    assert.equal(m.isPaused(1700), false);
    m.press("ArrowUp");
    m.releaseAll(2000);
    assert.equal(m.isPaused(3499), true);
    assert.equal(m.isPaused(3500), false);
  });

  await t.test("applyBerburuConfig: override OTA dipilih per kunci, di-clamp, dan bisa direset", () => {
    try {
      berburu.applyBerburuConfig({
        tuning: { shootDistDefault: 40, chargeShootMinDist: 999, bukanKunci: 3 },
        economy: { izinKoin: 7, peluruIsi: 0 },
        jual: { celeng: 20, "tupai-kelapa": -4, naga: 100 }
      });
      const tn = berburu.berburuTuning();
      assert.equal(tn.shootDistDefault, 40);
      assert.equal(tn.chargeShootMinDist, 60, "di-clamp ke batas atas");
      assert.equal("bukanKunci" in tn, false);
      assert.equal(berburu.berburuEconomy().izinKoin, 7);
      assert.equal(berburu.berburuEconomy().peluruIsi, 1, "di-clamp ke batas bawah");
      assert.equal(berburu.satwaEconomy("celeng").jualKoin, 20);
      assert.equal(berburu.satwaEconomy("tupai-kelapa").jualKoin, 0);
      assert.equal(berburu.satwaEconomy("naga"), undefined);
      assert.equal(berburu.evaluateBagProfit(["celeng"], 0, true).netProfit, 13);
      // Ayam tak terlihat pada 30m dengan jarak tembak default 40 → ditembak.
      const ayam = { i: 9, jenis: "ayam-hutan", nama: "Ayam", x: 0, z: 30, dist: 30, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.3, keadaan: "tenang" };
      assert.equal(berburu.decideAutoHuntAction({ ready: true, state: { peluru: 3 }, animals: [ayam] }).type, "aim_shoot");
    } finally {
      berburu.resetBerburuConfig();
    }
    assert.equal(berburu.berburuTuning().shootDistDefault, berburu.DEFAULT_BERBURU_TUNING.shootDistDefault);
    assert.equal(berburu.satwaEconomy("celeng").jualKoin, 13);
    assert.equal(berburu.berburuEconomy().izinKoin, 5);
  });

  await t.test("isValidBerburuConfig: hanya tabel angka dengan kunci wajar", () => {
    assert.equal(isValidBerburuConfig({ schemaVersion: 1 }), true);
    assert.equal(isValidBerburuConfig({ schemaVersion: 1, tuning: { hearRange: 40 }, jual: { "babi-hutan": 9 } }), true);
    assert.equal(isValidBerburuConfig({ schemaVersion: 2 }), false);
    assert.equal(isValidBerburuConfig({ schemaVersion: 1, tuning: { hearRange: "40" } }), false);
    assert.equal(isValidBerburuConfig({ schemaVersion: 1, tuning: { hearRange: Infinity } }), false);
    assert.equal(isValidBerburuConfig({ schemaVersion: 1, tuning: [1, 2] }), false);
    assert.equal(isValidBerburuConfig({ schemaVersion: 1, economy: { "__proto__x": 1 } }), false);
    assert.equal(isValidBerburuConfig(null), false);
  });

  await t.test("wallhack ESP 2D and Chams 3D toggles default to OFF in HUD and injector", () => {
    const ui = createInitialUiState(berburu.parseSavedPlan(null));
    const hudSrc = hudMarkup(ui.planDraft, ui);
    assert.equal(ui.esp2d, false);
    assert.equal(ui.chams3d, false);
    assert.match(hudSrc, /id="ks-bb-esp2d"[^>]*aria-pressed="false">.*ESP 2D</);
    assert.match(hudSrc, /id="ks-bb-chams3d"[^>]*aria-pressed="false">.*Chams 3D</);
    assert.match(hudSrc, /id="ks-bb-autoaim"[^>]*aria-pressed="false">.*Auto-aim</);

    // Dunia halaman: ESP/Chams mulai OFF; setWallhack hanya menerima boolean/string yang valid.
    assert.deepEqual(createWallhackState(), { esp2d: false, chams3d: false, filter: "babi" });
    assert.deepEqual(parseBerburuCmd({ action: "setWallhack", esp2d: true, chams3d: "yes", filter: 3 }),
      { action: "setWallhack", esp2d: true });
  });

  await t.test("planHunting estimates profit, bullets, ROI, and recommended filter for max-cuan preset", () => {
    const plan = berburu.planHunting(berburu.HUNTING_PLAN_PRESETS["max-cuan"]);
    assert.equal(plan.totalTarget, 5);
    assert.equal(plan.estimasiPeluru, 5);
    assert.equal(plan.packPeluru, 1);
    assert.equal(plan.omzetKoin, 50);
    assert.equal(plan.biayaIzin, 5);
    assert.equal(plan.biayaPeluru, 0.5);
    assert.equal(plan.totalBiaya, 5.5);
    assert.equal(plan.netProfit, 44.5);
    assert.equal(plan.totalPorsi, 19);
    assert.equal(plan.recommendedFilter, "high-roi");
    assert.equal(plan.statusLabel, "UNTUNG");
    assert.equal(plan.warnings.length, 0);
  });

  await t.test("planHunting flags quota violations, loss plans, and selects targeted filters", () => {
    const celengOnly = berburu.planHunting({ celeng: 2, babi: 0, ayam: 0, tupai: 0, tikus: 0, pakaiIzin: true, peluruPerSatwa: 2 });
    assert.equal(celengOnly.recommendedFilter, "celeng");
    assert.equal(celengOnly.omzetKoin, 26);
    assert.equal(celengOnly.netProfit, 20.6);

    const babiOnly = berburu.planHunting({ babi: 3, ayam: 0, tupai: 0, tikus: 0, pakaiIzin: true, peluruPerSatwa: 2 });
    assert.equal(babiOnly.recommendedFilter, "babi");
    assert.equal(babiOnly.estimasiPeluru, 6);
    assert.equal(babiOnly.biayaPeluru, 0.6);
    assert.equal(babiOnly.netProfit, 18.4);

    const overQuota = berburu.planHunting({ celeng: 3, babi: 6, ayam: 1, pakaiIzin: true });
    assert.equal(overQuota.melebihiKuotaCeleng, true);
    assert.equal(overQuota.melebihiKuotaBabi, true);
    assert.equal(overQuota.melebihiKuotaHarian, true);
    assert.ok(overQuota.warnings.length >= 3);

    const hamaLoss = berburu.planHunting({ babi: 0, ayam: 0, tupai: 2, tikus: 3, pakaiIzin: true });
    assert.equal(hamaLoss.recommendedFilter, "hama");
    assert.equal(hamaLoss.statusLabel, "RUGI");
    assert.equal(hamaLoss.netProfit, -2.1);
    assert.ok(hamaLoss.warnings.some((w) => w.includes("Estimated loss")));

    const latihan = berburu.planHunting(berburu.HUNTING_PLAN_PRESETS.latihan);
    assert.equal(latihan.biayaIzin, 0);
    assert.equal(latihan.netProfit, 49.5);
  });

  await t.test("HUD includes pre-hunt planning and profit estimation controls", () => {
    const ui = createInitialUiState(berburu.parseSavedPlan(null));
    const hudSrc = hudMarkup(ui.planDraft, ui);
    assert.match(hudSrc, /id="ks-bb-plan-toggle"/);
    assert.match(hudSrc, /id="ks-bb-plan-summary"/);
    assert.doesNotMatch(hudSrc, /id="ks-bb-plan-apply"/, "planner applies immediately");
    assert.match(hudSrc, /data-mode="best" aria-pressed="true"/, "default planner is Best value");
    assert.match(hudSrc, /data-mode="custom" aria-pressed="false"/);
    assert.doesNotMatch(hudSrc, /data-flt="high-roi"/, "Best value is a planner, not an animal filter");
    assert.equal(ui.filter, "all");
    assert.match(hudSrc, /id="ks-bb-plan-celeng"/);
    assert.match(hudSrc, /id="ks-bb-plan-babi"/);
    assert.match(hudSrc, /data-flt="celeng"/);
  });

  await t.test("nav: obstacle grid + A* path around obstacles, and 3D walk-line vertices", () => {
    const solver = { buildObstacleGrid, findForestPath };

    // 40x40 map with an obstacle wall at x in [18, 22], z in [0, 30] (gap at z > 30)
    const isPassable = (x, z) => !(x >= 18 && x <= 22 && z <= 30);
    const nav = solver.buildObstacleGrid(40, 40, 2, isPassable);
    assert.equal(nav.cols, 20);
    assert.equal(nav.rows, 20);

    const res = solver.findForestPath(nav, 6, 10, 34, 10, isPassable);
    assert.equal(res.reachable, true);
    assert.ok(res.points.length >= 3, "Path should route around obstacle wall");
    assert.ok(res.points.some((p) => p.z > 30), "Path should go around the gap at z > 30");
    for (let i = 0; i < res.points.length - 1; i++) {
      const a = res.points[i];
      const b = res.points[i + 1];
      for (let t = 0; t <= 10; t++) {
        const x = a.x + (b.x - a.x) * (t / 10);
        const z = a.z + (b.z - a.z) * (t / 10);
        assert.ok(isPassable(x, z), `Path segment crosses obstacle at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }

    // Pita jalur: 6 vertex (2 segitiga) per segmen sampel + 6 vertex penanda tujuan, y di atas tanah.
    const positions = buildWorldPathPositions(res.points, () => 1);
    assert.ok(positions instanceof Float32Array);
    assert.equal(positions.length % 18, 0);
    assert.ok(positions.length >= 18 * 3);
    for (let i = 1; i < positions.length; i += 3) assert.ok(positions[i] >= 1.08 - 1e-6, "y = tanah + 0.08");
    assert.equal(buildWorldPathPositions([{ x: 1, z: 1 }], () => 0), null, "jalur 1 titik tidak digambar");
  });

  await t.test("selectBestTarget keeps locked target unless a new target is much closer and more efficient", () => {
    const animals = [
      { i: 1, jenis: "babi-hutan", nama: "Babi hutan", dist: 28, hidup: true, los: true, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" },
      { i: 2, jenis: "babi-hutan", nama: "Babi hutan", dist: 24, hidup: true, los: true, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }
    ];
    // Slightly closer (24m vs 28m) -> stay locked on #1
    assert.equal(berburu.selectBestTarget(animals, "high-roi", 1)?.i, 1);

    // Much closer and >= same ROI (12m vs 28m, diff 16m >= 12m and 12 <= 28*0.55) -> switch to #2
    const muchCloser = [
      animals[0],
      { i: 2, jenis: "celeng", nama: "Celeng", dist: 12, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.5, keadaan: "tenang" }
    ];
    assert.equal(berburu.selectBestTarget(muchCloser, "high-roi", 1)?.i, 2);

    // Locked target fleeing but still shootable (within flee range) -> keep shooting it
    const lockedFleeingClose = [
      { i: 1, jenis: "babi-hutan", nama: "Babi hutan", dist: 18, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "kabur" },
      { i: 2, jenis: "babi-hutan", nama: "Babi hutan", dist: 26, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" }
    ];
    assert.equal(berburu.selectBestTarget(lockedFleeingClose, "high-roi", 1)?.i, 1);
    // Locked target fleeing beyond flee range -> switch to calm LOS target
    const lockedFleeingFar = [
      { i: 1, jenis: "babi-hutan", nama: "Babi hutan", dist: 30, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "kabur" },
      { i: 2, jenis: "babi-hutan", nama: "Babi hutan", dist: 26, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" }
    ];
    assert.equal(berburu.selectBestTarget(lockedFleeingFar, "high-roi", 1)?.i, 2);
    // Locked target loses LOS -> immediately flick to shootable target
    const lockedBlocked = [
      { i: 1, jenis: "babi-hutan", nama: "Babi hutan", dist: 20, hidup: true, los: false, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" },
      { i: 2, jenis: "babi-hutan", nama: "Babi hutan", dist: 24, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" }
    ];
    assert.equal(berburu.selectBestTarget(lockedBlocked, "high-roi", 1)?.i, 2);

    // Multi-target flick: shoots all shootable targets in range before looting corpse
    const multiFlickSnap = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true },
      animals: [
        { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 10, dist: 10, hidup: false, keadaan: "mati" },
        { i: 2, jenis: "celeng", nama: "Celeng", x: 10, z: 20, dist: 22, hidup: true, los: true, energiSampai: 0.85, energiKepala: 0.5, keadaan: "tenang" },
        { i: 3, jenis: "babi-hutan", nama: "Babi hutan", x: -10, z: 22, dist: 24, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" }
      ]
    };
    const dFlick1 = berburu.decideAutoHuntAction(multiFlickSnap, "high-roi", null);
    assert.equal(dFlick1.type, "aim_shoot");
    assert.equal(dFlick1.target.i, 2);
    assert.ok(dFlick1.reason.includes("Flick (2 targets)"));
  });

  await t.test("sound level & animal status monitoring drives valid stealth crouch", () => {
    assert.equal(berburu.getSoundLevel(0), "Senyap");
    assert.equal(berburu.getSoundLevel(5), "Pelan");
    assert.equal(berburu.getSoundLevel(16), "Terdengar");
    assert.equal(berburu.getSoundLevel(40), "Berisik");

    const summary = berburu.summarizeAnimalStatuses([
      { hidup: true, keadaan: "tenang" },
      { hidup: true, keadaan: "waspada" },
      { hidup: true, keadaan: "kabur" },
      { hidup: true, keadaan: "seruduk" },
      { hidup: false, keadaan: "mati" }
    ]);
    assert.deepEqual(summary, { tenang: 1, waspada: 1, kabur: 1, seruduk: 1, mati: 1 });

    // Calm target in open field at 42m with quiet state -> no crouch needed
    const openCalmSnap = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true, suara: 0, diSemak: false, diAir: false },
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 42, dist: 42, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }]
    };
    const dOpen = berburu.decideAutoHuntAction(openCalmSnap, "high-roi");
    assert.equal(dOpen.type, "walk");
    assert.equal(dOpen.walkOpts.crouch, false);

    // Target is waspada nearby -> validly crouch so it doesn't spook into kabur
    const waspadaSnap = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true, suara: 16, diSemak: false, diAir: false },
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 26, dist: 26, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "waspada", waspada: 0.4 }]
    };
    const dWaspada = berburu.decideAutoHuntAction(waspadaSnap, "high-roi");
    assert.equal(dWaspada.type, "walk");
    assert.equal(dWaspada.walkOpts.crouch, true);
    assert.equal(dWaspada.walkOpts.run, false);

    // Moving through bush near target -> validly crouch
    const bushSnap = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true, suara: 23.2, diSemak: true, diAir: false },
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 36, dist: 36, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }]
    };
    assert.equal(berburu.shouldCrouchForStealth(bushSnap, bushSnap.animals[0], "high-roi"), true);
    const dBush = berburu.decideAutoHuntAction(bushSnap, "high-roi");
    assert.equal(dBush.walkOpts.crouch, true);

    // Regression: crouching drops suara to 5m; must stay crouched at <= 28m (no stand/crouch spam)
    const alreadyCrouchedNear = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true, suara: 5, sikap: "jongkok", diSemak: false, diAir: false },
      animals: [{ i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 25, dist: 25, hidup: true, los: false, energiSampai: 0.7, energiKepala: 0.5, keadaan: "tenang" }]
    };
    assert.equal(berburu.shouldCrouchForStealth(alreadyCrouchedNear, alreadyCrouchedNear.animals[0], "high-roi"), true);
    assert.equal(berburu.decideAutoHuntAction(alreadyCrouchedNear, "high-roi").walkOpts.crouch, true);

    // Mortally wounded (sekarat) animal should not be shot again
    const sekaratSnap = {
      ready: true,
      me: { x: 0, z: 0 },
      state: { jatuh: false, ambil: null, peluru: 10, kokang: null, teropong: true },
      animals: [
        { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 22, dist: 22, hidup: true, sekarat: true, los: true, energiSampai: 0.85, energiKepala: 0.5, keadaan: "kabur" },
        { i: 2, jenis: "celeng", nama: "Celeng", x: 10, z: 22, dist: 24, hidup: true, sekarat: false, los: true, energiSampai: 0.85, energiKepala: 0.5, keadaan: "tenang" }
      ]
    };
    const dSekarat = berburu.decideAutoHuntAction(sekaratSnap, "high-roi", 1);
    assert.equal(dSekarat.type, "aim_shoot");
    assert.equal(dSekarat.target.i, 2);
  });

});

// --- Validasi data tak tepercaya ---

test("parseBerburuSnapshot: detail ks_berburu_state divalidasi per field", () => {
  assert.equal(berburu.parseBerburuSnapshot(null), null);
  assert.equal(berburu.parseBerburuSnapshot("x"), null);
  const snap = berburu.parseBerburuSnapshot({
    ready: 1,
    state: { jatuh: 0, kokang: false, peluru: "9", teropong: 1, bidik: 0.97, suara: 5, sikap: "<b>", ambil: true },
    me: { x: 1, z: 2, v: "fast", aimLockedId: "7" },
    hutan: { luas_m: { w: 360, h: 360 } },
    wind: { laju: Infinity },
    animals: [null, 3, { i: 4, jenis: "celeng", nama: 5, dist: "10", hidup: "yes", los: true, keadaan: "tenang", __proto__: { evil: 1 } }]
  });
  assert.equal(snap.ready, true);
  assert.deepEqual(snap.state, { jatuh: false, teropong: true, diSemak: false, diAir: false, kokang: 1, ambil: {}, bidik: 0.97, suara: 5, sikap: "<b>" });
  assert.deepEqual(snap.me, { x: 1, z: 2, aimLockedId: null }, "aimLockedId bukan angka tetap memblokir auto-tembak");
  assert.deepEqual(snap.hutan, {}, "luas_m bukan angka -> tanpa clamp peta (bukan NaN)");
  assert.deepEqual(snap.wind, {});
  assert.deepEqual(snap.animals, [{ i: 4, jenis: "celeng", los: true, keadaan: "tenang" }]);
  assert.deepEqual(berburu.parseBerburuSnapshot({ ready: true, state: {}, animals: "x" }).animals, []);
  // Snapshot parsial tidak membuat engine melempar.
  assert.equal(berburu.decideAutoHuntAction(snap, "high-roi").type, "ambil", "ambil: true tetap dianggap prompt aktif");
  assert.equal(berburu.canAutoShoot(snap, snap.animals[0]), false);
});

test("parseSavedPlan: rencana tersimpan rusak/parsial dinormalisasi", () => {
  const def = berburu.parseSavedPlan(null);
  assert.deepEqual(def, { mode: "best", celeng: 2, babi: 3, ayam: 0, tupai: 0, tikus: 0, pakaiIzin: true, peluruPerSatwa: 1, beliSenapan: false });
  assert.deepEqual(berburu.parseSavedPlan("{rusak"), def);
  assert.deepEqual(berburu.parseSavedPlan(JSON.stringify({ babi: "4", celeng: -1, peluruPerSatwa: "x", pakaiIzin: false })),
    { mode: "best", celeng: 0, babi: 4, ayam: 0, tupai: 0, tikus: 0, pakaiIzin: false, peluruPerSatwa: 1, beliSenapan: false });
  assert.equal(berburu.planPreset("constructor"), null);
  assert.equal(berburu.planPreset("latihan")?.pakaiIzin, false);
  assert.equal(berburu.evaluateBagProfit(["constructor", "celeng"], 0, false).omzetKoin, 13, "kunci prototipe bukan satwa");
});

test("parseBerburuCmd: perintah dunia halaman divalidasi", () => {
  assert.equal(parseBerburuCmd(null), null);
  assert.equal(parseBerburuCmd({ action: "teleport" }), null);
  assert.equal(parseBerburuCmd({ action: "walk", x: "1", z: 2 }), null, "koordinat wajib angka");
  assert.equal(parseBerburuCmd({ action: "walk", x: NaN, z: 2 }), null);
  assert.deepEqual(parseBerburuCmd({ action: "walk", x: 1, z: 2, crouch: 1 }),
    { action: "walk", x: 1, z: 2, stopRadius: 2, crouch: true, run: false });
  assert.deepEqual(parseBerburuCmd({ action: "aim", satwaId: "3", zona: "kaki", scope: false }),
    { action: "aim", satwaId: null, zona: "kepala", scope: false, breath: true });
  assert.deepEqual(parseBerburuCmd({ action: "dodge", dir: 0, durationMs: "lama", targetX: 1 }),
    { action: "dodge", dir: 1, durationMs: 900, targetX: 1 });
  assert.deepEqual(parseBerburuCmd({ action: "scope", value: "on" }), { action: "scope", value: true });
  assert.equal(matchesWallhackFilter({ keadaan: "mati", jenis: "tikus-sawah" }, "babi"), true, "bangkai selalu tampil");
  assert.equal(matchesWallhackFilter({ keadaan: "sembunyi", jenis: "babi-hutan" }, "all"), false);
  assert.equal(matchesWallhackFilter({ keadaan: "tenang", jenis: "ayam-hutan" }, "babi"), false);
});

test("HUD: teks dari dunia halaman di-escape sebelum innerHTML", () => {
  const html = animalListHtml([{ i: 1, jenis: "celeng", nama: "<img src=x onerror=alert(1)>", dist: 12, hidup: true, x: 1, z: 2 }]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x/);
  assert.match(html, /data-id="1"/);
  assert.match(animalListHtml([]), /No animals match this filter/);
  assert.match(statsHtml({ ready: true, state: { sikap: "<script>" }, animals: [] }), /&lt;script&gt;/);
});

test("modul murni berburu tanpa chrome.* maupun DOM (AST)", () => {
  const DOM = /^(document|window|localStorage|sessionStorage|XMLHttpRequest|DOMParser|requestAnimationFrame|alert|HTMLElement|Image|chrome)$/;
  for (const file of ["features/berburu/engine.ts", "features/berburu/ballistics.ts", "features/berburu/nav.ts", "features/berburu/terrain.ts", "features/berburu/hud.ts"]) {
    for (const ref of globalReferences(file)) assert.doesNotMatch(ref.name, DOM, `${file}:${ref.line}: ${ref.path}`);
  }
});

// --- Boot runtime di vm ---

function fakeTarget(extra = {}) {
  const listeners = new Map();
  return Object.assign({
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  }, extra);
}

function fakeTimers() {
  let seq = 0;
  const live = new Map();
  return {
    live,
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => { live.delete(h); },
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => { live.delete(h); },
    requestAnimationFrame: (fn) => { live.set(++seq, { fn, kind: "raf" }); return seq; },
    cancelAnimationFrame: (h) => { live.delete(h); },
    find(kind, ms) { return [...live.entries()].find(([, t]) => t.kind === kind && (ms === undefined || t.ms === ms)); },
    fire(kind, ms) {
      const entry = this.find(kind, ms);
      assert.ok(entry, `timer ${kind} ${ms ?? ""} tidak ada`);
      if (kind !== "interval") live.delete(entry[0]);
      entry[1].fn();
    }
  };
}

const quietConsole = { log() {}, warn() {}, info() {}, debug() {}, error() {} };
class FakeCustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }

test("content berburu: boot di /berburu, validasi snapshot, anti-seruduk, stop() bersih", () => {
  const timers = fakeTimers();
  const win = fakeTarget({ location: { pathname: "/berburu" }, innerWidth: 1280, innerHeight: 720 });
  const doc = fakeTarget({ readyState: "loading", getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] });
  const cmds = [];
  win.addEventListener("ks_berburu_cmd", (e) => cmds.push(e.detail));
  const ctx = {
    console: quietConsole, window: win, document: doc, CustomEvent: FakeCustomEvent,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout
  };
  const stop = runModule("features/berburu/content.ts", ctx).start({ presentation: "legacy" });
  // "popstate" = langganan konteks game bersama (R6.0; cadangan di vm tanpa Navigation API).
  assert.deepEqual([...win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort(), ["blur", "keydown", "keyup", "ks_berburu_cmd", "ks_berburu_state", "popstate"]);

  // WASD saat jalan manual: stopWalk sekali per tekanan pertama; ketikan biasa diabaikan.
  win.dispatchEvent({ type: "keydown", key: "w" });
  win.dispatchEvent({ type: "keydown", key: "a" });
  win.dispatchEvent({ type: "keydown", key: "x" });
  assert.deepEqual(cmds.map((c) => ({ ...c })), [{ action: "stopWalk" }]);
  win.dispatchEvent({ type: "keyup", key: "w" });
  win.dispatchEvent({ type: "keyup", key: "a" });
  cmds.length = 0;
  assert.equal(doc.count(), 1, "HUD dibuat saat DOMContentLoaded");

  // Detail palsu/rusak: tidak melempar dan tidak memicu perintah.
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_state", { detail: "x" }));
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_state", { detail: { ready: true, state: {}, animals: [{ keadaan: "seruduk", dist: "5", hidup: true }] } }));
  assert.deepEqual(cmds, []);

  // Babi menyeruduk dekat: anti-seruduk (bawaan ON) mengirim dodge.
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_state", {
    detail: { ready: true, state: { peluru: 5 }, me: { x: 0, z: 0 }, animals: [{ i: 1, jenis: "babi-hutan", keadaan: "seruduk", hidup: true, dist: 10, x: 1, z: 2 }] }
  }));
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].action, "dodge");
  assert.deepEqual({ ...cmds[0], dir: Math.abs(cmds[0].dir) }, { action: "dodge", dir: 1, durationMs: 900, targetX: 1, targetZ: 2 });

  stop();
  assert.equal(win.listeners.get("ks_berburu_state").size, 0);
  assert.equal(doc.count(), 0);
  assert.equal(timers.live.size, 0);
  stop();

  // Di luar /berburu (saat halaman dimuat) runtime belum aktif: hanya langganan konteks game (R6.0, BRB-X09:
  // masuk /berburu lewat SPA membangunkannya, lihat test-r6-context). stop() melepas langganan itu juga.
  const win2 = fakeTarget({ location: { pathname: "/kota" } });
  const stop2 = runModule("features/berburu/content.ts", { ...ctx, window: win2 }).start({ presentation: "legacy" });
  assert.deepEqual([...win2.listeners].filter(([, s]) => s.size).map(([t]) => t), ["popstate"]);
  stop2();
  assert.equal(win2.count(), 0);
});

function makeBerburuWorld(F32) {
  class Vec {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    clone() { return new Vec(this.x, this.y, this.z); }
  }
  class Attr { constructor(array, size) { this.array = array; this.itemSize = size; } }
  class Geo {
    constructor() { this.type = "BufferGeometry"; this.attributes = { position: new Attr(new F32(3), 3) }; }
    setAttribute(name, attr) { this.attributes[name] = attr; }
    dispose() { this.disposed = true; }
  }
  class Mat { constructor() { this.type = "MeshBasicMaterial"; this.depthTest = true; } clone() { return new Mat(); } }
  class Mesh { constructor(geo = new Geo(), mat = new Mat()) { this.isMesh = true; this.geometry = geo; this.material = mat; } }
  const scene = {
    children: [new Mesh()],
    traverse(cb) { for (const c of [...this.children]) cb(c); },
    add(o) { this.children.push(o); o.parent = this; },
    remove(o) { this.children = this.children.filter((c) => c !== o); o.parent = null; }
  };
  const calls = [];
  let bebasCalls = 0;
  const inst = {
    satwa: [
      { i: 7, jenis: "babi-hutan", x: 6, y: 0, z: 30, keadaan: "tenang", laju: 1.5, hadap: 0, a: { nama: "Babi hutan", tinggi: 0.6, seruduk: true, energi_kepala: 0.5 } },
      null,
      { i: 8, jenis: "celeng", x: "rusak", z: 1 }
    ],
    tembak() {},
    keadaan: () => ({ peluru: 5, kokang: null, teropong: false, jatuh: false }),
    me: { x: 6, y: 0, z: 10, mata: 1.6, v: 0 },
    cam: { position: new Vec(6, 1.6, 10) },
    yaw: 0,
    pitch: 0,
    input: { sx: 0, sy: 0 },
    H: { id: "buru-curug", nama: "Curug", luas_m: { w: 40, h: 40 } },
    bebas(x, z) { bebasCalls++; return !(x >= 18 && x <= 22 && z <= 30); },
    setLari(v) { calls.push(["lari", v]); },
    setJongkok(v) { calls.push(["jongkok", v]); },
    setBidik(v) { calls.push(["bidik", v]); },
    setTahan(v) { calls.push(["tahan", v]); },
    scene
  };
  return { inst, scene, calls, get bebasCalls() { return bebasCalls; } };
}

test("page berburu: snapshot telemetri, jalan A* + garis 3D, stop() melepas semuanya", () => {
  const timers = fakeTimers();
  const win = fakeTarget({ location: { pathname: "/berburu" } });
  const states = [];
  win.addEventListener("ks_berburu_state", (e) => states.push(e.detail));
  const doc = { getElementById: () => null, querySelector: () => null };
  const ctx = vm.createContext({
    console: quietConsole, window: win, document: doc, CustomEvent: FakeCustomEvent,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    requestAnimationFrame: timers.requestAnimationFrame, cancelAnimationFrame: timers.cancelAnimationFrame
  });
  const world = makeBerburuWorld(vm.runInContext("Float32Array", ctx));
  const stop = runModule("features/berburu/page.ts", ctx).start();
  assert.equal(win.listeners.get("ks_berburu_cmd").size, 1);
  assert.ok(timers.find("interval", 100), "siaran snapshot 10Hz");
  assert.ok(timers.find("raf"), "loop per-frame");
  assert.equal(typeof win.__KS_BERBURU_SOLVER?.findForestPath, "function");

  // Tanpa instance game: snapshot belum siap.
  timers.fire("interval", 100);
  assert.deepEqual({ ...states.at(-1) }, { ready: false });

  win.__KS_BERBURU_INSTANCE = world.inst;
  timers.fire("interval", 100);
  const snap = states.at(-1);
  assert.equal(snap.ready, true);
  assert.equal(snap.animals.length, 1, "entri satwa null/koordinat rusak dilewati");
  const [babi] = snap.animals;
  assert.equal(babi.i, 7);
  assert.equal(babi.dist, 20);
  assert.equal(babi.laju, 1.5);
  assert.equal(babi.seruduk, true);
  assert.equal(typeof babi.aimErr, "number");
  assert.ok(babi.energiSampai > 0.5 && babi.energiSampai <= 1);
  assert.equal(snap.me.aimLockedId, null);
  assert.ok(world.bebasCalls > 0, "grid rintangan dibangun dari inst.bebas");
  // Snapshot asli lolos validasi content script.
  assert.equal(berburu.parseBerburuSnapshot(snap).animals[0].aimErr, babi.aimErr);

  // Bidik: arah hasil solver balistik, aimLockedId dilaporkan di snapshot berikutnya.
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_cmd", { detail: { action: "aim", satwaId: 7 } }));
  const sol = solveBallisticAim({ x: 6, y: 1.6, z: 10 }, { x: 6, y: 0.6, z: 30 + 1.5 * (20 / 270) }, { x: 0, z: 0 });
  assert.ok(Math.abs(world.inst.yaw - sol.yaw) < 1e-9);
  assert.deepEqual(world.calls.slice(-1), [["bidik", true]]);
  timers.fire("interval", 100);
  assert.equal(states.at(-1).me.aimLockedId, 7);

  // Jalan: perintah rusak diabaikan; perintah valid memutari dinding lewat A*.
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_cmd", { detail: { action: "walk", x: "34", z: 10 } }));
  assert.equal(timers.find("interval", 50), undefined);
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_cmd", { detail: { action: "walk", x: 34, z: 10, run: true } }));
  assert.ok(timers.find("interval", 50), "loop jalan 50ms");
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);
  assert.ok(world.inst.yaw > 0 && world.inst.yaw < Math.PI / 2, "mengarah ke waypoint memutari dinding (+z, +x)");

  // Frame berikutnya memasang garis jalan 3D di scene game.
  timers.fire("raf");
  const pathMesh = world.scene.children.find((c) => c.name === "__ks_berburu_world_path__");
  assert.ok(pathMesh, "mesh jalur ditambahkan ke scene");
  assert.equal(pathMesh.visible, true);
  assert.ok(pathMesh.geometry.attributes.position.array.length >= 18);
  assert.ok(timers.find("raf"), "loop dijadwalkan ulang");

  // Dodge: timeout pemulihan lewat lifecycle.
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_cmd", { detail: { action: "dodge", dir: -1, durationMs: 300 } }));
  assert.equal(world.inst.input.sx, -1);
  assert.ok(timers.find("timeout", 300));

  stop();
  assert.equal(win.listeners.get("ks_berburu_cmd").size, 0);
  assert.equal(timers.live.size, 0, "loop jalan, siaran, rAF, dan timeout dilepas");
  assert.deepEqual({ ...world.inst.input }, { sx: 0, sy: 0 }, "jalan dihentikan, input dilepas");
  assert.equal(world.scene.children.includes(pathMesh), false, "mesh jalur dicabut");
  assert.equal(win.__KS_BERBURU_SOLVER, undefined);
  stop();
});

test("page berburu: jalan macet memicu hitung ulang jalur dan langkah menyamping", () => {
  const timers = fakeTimers();
  const win = fakeTarget({ location: { pathname: "/berburu" } });
  let clock = 1_000_000;
  const ctx = vm.createContext({
    console: quietConsole, window: win, document: { getElementById: () => null, querySelector: () => null },
    CustomEvent: FakeCustomEvent, Date: { now: () => clock },
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    requestAnimationFrame: timers.requestAnimationFrame, cancelAnimationFrame: timers.cancelAnimationFrame
  });
  const world = makeBerburuWorld(vm.runInContext("Float32Array", ctx));
  const stop = runModule("features/berburu/page.ts", ctx).start();
  win.__KS_BERBURU_INSTANCE = world.inst;
  timers.fire("interval", 100);
  win.dispatchEvent(new FakeCustomEvent("ks_berburu_cmd", { detail: { action: "walk", x: 6, z: 36 } }));

  // Posisi tidak berubah (tersangkut): selama 1,5 dtk tetap maju.
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);
  clock += 1400;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);
  assert.equal(world.inst.input.sx, 0);

  // Lewat 1,5 dtk tanpa bergeser: menyamping sebentar.
  clock += 200;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 0);
  const firstDir = world.inst.input.sx;
  assert.equal(Math.abs(firstDir), 1);

  // Setelah 0,6 dtk kembali maju; macet lagi → menyamping ke arah sebaliknya.
  clock += 700;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);
  clock += 1600;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sx, -firstDir);

  // Bergerak lagi: tidak dianggap macet.
  clock += 700;
  world.inst.me.z += 2;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);
  clock += 1000;
  world.inst.me.z += 2;
  timers.fire("interval", 50);
  assert.equal(world.inst.input.sy, 1);

  stop();
  assert.deepEqual({ ...world.inst.input }, { sx: 0, sy: 0 });
});

test("page berburu: di luar /berburu loop menganggur tanpa snapshot", () => {
  // R6.0: di luar /berburu tidak ada interval snapshot maupun cek ulang 500 ms; loop menunggu event
  // konteks game (Navigation API) lalu menyala lagi saat kembali. Di /berburu laju tetap 100 ms + rAF.
  const timers = fakeTimers();
  const win = fakeTarget({ location: { pathname: "/kota" } });
  const navigation = fakeTarget();
  const states = [];
  win.addEventListener("ks_berburu_state", (e) => states.push(e.detail));
  const ctx = vm.createContext({
    console: quietConsole, window: win, navigation, document: { getElementById: () => null, querySelector: () => null },
    CustomEvent: FakeCustomEvent,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    requestAnimationFrame: timers.requestAnimationFrame, cancelAnimationFrame: timers.cancelAnimationFrame
  });
  const stop = runModule("features/berburu/page.ts", ctx).start();
  assert.equal(timers.find("interval", 100), undefined, "di luar rute: tidak ada interval snapshot");
  timers.fire("raf");
  assert.deepEqual(states, []);
  assert.equal(timers.find("timeout", 500), undefined, "tanpa cek ulang rute berkala");
  assert.equal(timers.find("raf"), undefined);
  assert.equal([...timers.live.values()].filter((t) => t.kind !== "interval" || t.ms !== 50).length, 0, "diam total di luar rute");

  win.location.pathname = "/berburu";
  navigation.dispatchEvent({ type: "currententrychange" });
  assert.ok(timers.find("raf"), "kembali ke /berburu: loop per-frame menyala");
  timers.fire("interval", 100);
  assert.equal(states.length, 1, "snapshot 10 Hz di /berburu");

  win.location.pathname = "/kota";
  navigation.dispatchEvent({ type: "currententrychange" });
  assert.equal(timers.find("interval", 100), undefined, "keluar: interval snapshot dilepas");
  timers.fire("raf");
  assert.equal(timers.find("raf"), undefined, "frame terakhir membersihkan lalu berhenti");
  stop();
  assert.equal(timers.live.size, 0);
  assert.equal(navigation.count(), 0);
});
