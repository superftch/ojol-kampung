import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { runModule } from "./helpers/bundle.mjs";
const berburu = (await import(path.resolve(__dirname, "../src/features/berburu/content.js"))).default;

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

  await t.test("computeRelativeDirection formats angles into readable Indonesian compass cues", () => {
    assert.equal(berburu.computeRelativeDirection(0), "⬆ Depan");
    assert.equal(berburu.computeRelativeDirection(Math.PI), "⬇ Belakang");
    assert.ok(berburu.computeRelativeDirection(Math.PI / 4).startsWith("⬅ Kiri"));
    assert.ok(berburu.computeRelativeDirection(-Math.PI / 4).startsWith("➡ Kanan"));
  });

  await t.test("clampHudPos keeps HUD inside viewport boundaries", () => {
    const clamped = berburu.clampHudPos(-50, 900, 320, 400, 1280, 720);
    assert.equal(clamped.x, 8);
    assert.equal(clamped.y, 312);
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
    assert.equal(dRetreat.walkOpts.crouch, false);
    assert.equal(dRetreat.walkOpts.run, true);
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

  await t.test("wallhack ESP 2D and Chams 3D toggles default to OFF in HUD and injector", () => {
    const hudSrc = fs.readFileSync(path.resolve(__dirname, "../src/features/berburu/content.js"), "utf8");
    const injSrc = fs.readFileSync(path.resolve(__dirname, "../src/features/berburu/page.js"), "utf8");

    assert.match(hudSrc, /esp2d:\s*false/);
    assert.match(hudSrc, /chams3d:\s*false/);
    assert.match(hudSrc, /id="ks-bb-esp2d"[^>]*>👁️ ESP 2D: OFF</);
    assert.match(hudSrc, /id="ks-bb-chams3d"[^>]*>🩻 Chams 3D: OFF</);

    assert.match(injSrc, /esp2d:\s*false/);
    assert.match(injSrc, /chams3d:\s*false/);
    assert.match(injSrc, /cmd\.action === "setWallhack"/);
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
    assert.ok(hamaLoss.warnings.some((w) => w.includes("rugi")));

    const latihan = berburu.planHunting(berburu.HUNTING_PLAN_PRESETS.latihan);
    assert.equal(latihan.biayaIzin, 0);
    assert.equal(latihan.netProfit, 49.5);
  });

  await t.test("HUD includes pre-hunt planning and profit estimation controls", () => {
    const hudSrc = fs.readFileSync(path.resolve(__dirname, "../src/features/berburu/content.js"), "utf8");
    assert.match(hudSrc, /id="ks-bb-plan-toggle"/);
    assert.match(hudSrc, /id="ks-bb-plan-summary"/);
    assert.match(hudSrc, /id="ks-bb-plan-apply"/);
    assert.match(hudSrc, /id="ks-bb-plan-celeng"/);
    assert.match(hudSrc, /id="ks-bb-plan-babi"/);
    assert.match(hudSrc, /data-flt="celeng"/);
  });

  await t.test("berburu-inject precomputes obstacle grid, finds A* path around obstacles, and renders 3D walk line", async () => {
    const vm = await import("node:vm");
    const injSrc = fs.readFileSync(path.resolve(__dirname, "../src/features/berburu/page.js"), "utf8");
    const ctx = {
      window: {
        location: { pathname: "/berburu" },
        addEventListener() {},
        dispatchEvent() {}
      },
      document: {
        getElementById() { return null; },
        querySelector() { return null; }
      },
      requestAnimationFrame() {},
      setInterval() {},
      clearInterval() {},
      setTimeout,
      clearTimeout,
      Math,
      Number,
      Array,
      Map,
      Set,
      WeakMap,
      Uint8Array,
      Float32Array,
      Int32Array,
      Date,
      CustomEvent: class CustomEvent {}
    };
    runModule("features/berburu/page.js", ctx, { start: true });
    const solver = ctx.window.__KS_BERBURU_SOLVER;
    assert.ok(solver?.buildObstacleGrid, "buildObstacleGrid should be exported");
    assert.ok(solver?.findForestPath, "findForestPath should be exported");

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

    assert.match(injSrc, /function syncWorldWalkPath3D\(/);
    assert.match(injSrc, /function renderWalkPath3D\(/);
    assert.match(injSrc, /ensureObstacleGrid\(inst\)/);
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

    // Locked target fleeing -> switch to calm LOS target
    const lockedFleeing = [
      { i: 1, jenis: "babi-hutan", nama: "Babi hutan", dist: 18, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "kabur" },
      { i: 2, jenis: "babi-hutan", nama: "Babi hutan", dist: 26, hidup: true, los: true, energiSampai: 0.8, energiKepala: 0.5, keadaan: "tenang" }
    ];
    assert.equal(berburu.selectBestTarget(lockedFleeing, "high-roi", 1)?.i, 2);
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
    assert.ok(dFlick1.reason.includes("Flick (2 target)"));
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

  await t.test("berburu-inject exposes aimErr, laju, and aimLockedId telemetry", () => {
    const injSrc = fs.readFileSync(path.resolve(__dirname, "../src/features/berburu/page.js"), "utf8");
    assert.match(injSrc, /aimErr:/);
    assert.match(injSrc, /aimLockedId:/);
    assert.match(injSrc, /laju:/);
  });
});
