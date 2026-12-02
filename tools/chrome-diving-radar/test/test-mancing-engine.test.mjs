import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

function humanJitter(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

// Long-hold hysteresis reel tension controller (30% <-> 80% with per-cycle jitter & zero-loss guard)
class MockMancingReelController {
  constructor(modeNatural = true, zeroLossGuard = true) {
    this.modeNatural = modeNatural;
    this.zeroLossGuard = zeroLossGuard;
    this.isPulling = false;
    this.reelCoolingDown = false;
    this.strikeTriggered = false;
    this.baseMaxTension = 80;
    this.baseMinTension = 30;
    this.reelTargetMax = this.rollReelMax();
    this.reelTargetMin = this.rollReelMin();
  }

  rollReelMax() {
    if (!this.zeroLossGuard) return 84;
    return this.baseMaxTension + (this.modeNatural ? humanJitter(-2, 2) : 0);
  }

  rollReelMin() {
    return this.baseMinTension + (this.modeNatural ? humanJitter(-2, 2) : 0);
  }

  resetReelCycle() {
    this.reelCoolingDown = false;
    this.reelTargetMax = this.rollReelMax();
    this.reelTargetMin = this.rollReelMin();
  }

  evaluateTension(tensionPct, isDanger, isHoldingDom = this.isPulling) {
    const hitCeiling = (this.zeroLossGuard && isDanger) || tensionPct >= this.reelTargetMax;
    if (hitCeiling) {
      if (!this.reelCoolingDown) {
        this.reelCoolingDown = true;
        this.reelTargetMin = this.rollReelMin();
      }
      this.isPulling = false;
      return "RELEASE";
    }
    if (this.reelCoolingDown) {
      const safeToHold = !(this.zeroLossGuard && isDanger);
      if (safeToHold && tensionPct <= this.reelTargetMin) {
        this.reelCoolingDown = false;
        this.reelTargetMax = this.rollReelMax();
        this.isPulling = true;
        return "PULL";
      }
      this.isPulling = false;
      return "COOLDOWN_RELEASE";
    }
    if (!this.isPulling || !isHoldingDom) {
      this.isPulling = true;
      return "PULL";
    }
    return "MAINTAIN";
  }

  evaluateStrike(fase, hasStrikeButton) {
    if (fase === "sambar" || hasStrikeButton) {
      this.strikeTriggered = true;
      return true;
    }
    return false;
  }

  evaluateLootDecision(fishName, fishClass, isBagFull) {
    const isTrash = fishName.toLowerCase().includes("sandal") || fishClass.includes("sampah");
    if (isTrash) return "JUAL_SAMPAH";
    if (isBagFull) return "JUAL_TAS_PENUH";
    return "SIMPAN";
  }
}

test("Auto-Mancing Engine & Smart Tension Controller", async (t) => {
  await t.test("Long-hold hysteresis releases at ceiling/danger and stays released until ~30%", () => {
    const ctrl = new MockMancingReelController(false, true);
    assert.equal(ctrl.reelTargetMax, 80);
    assert.equal(ctrl.reelTargetMin, 30);

    // Starts pulling smoothly from 30% -> 80%
    assert.equal(ctrl.evaluateTension(40, false, false), "PULL");
    assert.equal(ctrl.isPulling, true);
    assert.equal(ctrl.evaluateTension(70, false, true), "MAINTAIN");

    // Hits ceiling (80%) -> enters cooldown and releases
    assert.equal(ctrl.evaluateTension(80, false, true), "RELEASE");
    assert.equal(ctrl.isPulling, false);
    assert.equal(ctrl.reelCoolingDown, true);

    // Must NOT immediately re-grab at 79% or 55% during cooldown (fixes 40ms press/release spam)
    assert.equal(ctrl.evaluateTension(79, false, false), "COOLDOWN_RELEASE");
    assert.equal(ctrl.evaluateTension(55, false, false), "COOLDOWN_RELEASE");
    assert.equal(ctrl.isPulling, false);

    // Drops to <= 30% -> exits cooldown and begins next long hold
    assert.equal(ctrl.evaluateTension(30, false, false), "PULL");
    assert.equal(ctrl.isPulling, true);
    assert.equal(ctrl.reelCoolingDown, false);

    // Danger flag (data-merah) at 65% immediately triggers release & cooldown
    assert.equal(ctrl.evaluateTension(65, true, true), "RELEASE");
    assert.equal(ctrl.isPulling, false);
    assert.equal(ctrl.reelCoolingDown, true);

    // Reset clears cooldown for next fish
    ctrl.resetReelCycle();
    assert.equal(ctrl.reelCoolingDown, false);
  });

  await t.test("Long-hold hysteresis randomizes pull (29-45%) & release (70-85%) in Natural mode with red-zone anti-snap guard", () => {
    const minSamples = [];
    const maxSamples = [];
    for (let i = 0; i < 120; i++) {
      const rMin = humanJitter(29, 45);
      const rMax = humanJitter(70, 85);
      assert.ok(rMin >= 29 && rMin <= 45, `pull target ${rMin} out of [29, 45]`);
      assert.ok(rMax >= 70 && rMax <= 85, `release target ${rMax} out of [70, 85]`);
      minSamples.push(rMin);
      maxSamples.push(rMax);
    }
    assert.ok(new Set(minSamples).size >= 7, "pull targets must vary naturally");
    assert.ok(new Set(maxSamples).size >= 7, "release targets must vary naturally");

    // Red-zone anti-snap guard: releases if red persists >= 160ms (well below 600ms snap) or >= 85%
    function shouldRelease({ tension, reelTargetMax, isRed, redElapsedMs }) {
      const redGuard = isRed && (tension >= 85 || redElapsedMs >= 160);
      return tension >= reelTargetMax || redGuard;
    }
    assert.equal(shouldRelease({ tension: 81, reelTargetMax: 84, isRed: true, redElapsedMs: 40 }), false);
    assert.equal(shouldRelease({ tension: 83, reelTargetMax: 84, isRed: true, redElapsedMs: 160 }), true);
    assert.equal(shouldRelease({ tension: 85, reelTargetMax: 85, isRed: true, redElapsedMs: 0 }), true);
    assert.equal(shouldRelease({ tension: 72, reelTargetMax: 72, isRed: false, redElapsedMs: 0 }), true);
  });

  await t.test("Strike initiates upon sambar phase with human jitter range", () => {
    const ctrl = new MockMancingReelController(true);
    assert.equal(ctrl.evaluateStrike("tunggu", false), false);
    assert.equal(ctrl.evaluateStrike("sambar", false), true);
    assert.equal(ctrl.strikeTriggered, true);

    // Test natural jitter distribution (220ms - 380ms)
    for (let i = 0; i < 50; i++) {
      const delay = humanJitter(220, 380);
      assert.ok(delay >= 220 && delay <= 380, `Delay ${delay} out of human range`);
    }
  });

  await t.test("Zero-loss profit decision handles full bag and trash catches", () => {
    const ctrl = new MockMancingReelController(true);

    // Valuable fish with room in bag -> Simpan
    assert.equal(ctrl.evaluateLootDecision("Ikan Kakap Merah", "sedang", false), "SIMPAN");

    // Valuable fish when bag is FULL -> Auto Jual (Zero-Loss profit conversion!)
    assert.equal(ctrl.evaluateLootDecision("Ikan Tenggiri", "besar", true), "JUAL_TAS_PENUH");

    // Trash catch (Sandal jepit) -> Auto Jual sampah
    assert.equal(ctrl.evaluateLootDecision("Sandal Jepit", "sampah", false), "JUAL_SAMPAH");
  });

  await t.test("Auto-Umpan decision selects high-ROI bait and fallback", () => {
    function pickBestUmpan(cumiEnabled, udangEnabled) {
      if (cumiEnabled) return "umpan-cumi";
      if (udangEnabled) return "umpan-udang";
      return null;
    }

    assert.equal(pickBestUmpan(true, true), "umpan-cumi");
    assert.equal(pickBestUmpan(false, true), "umpan-udang");
    assert.equal(pickBestUmpan(false, false), null);
  });

  await t.test("Auto-Upgrade prioritizes highest ROI rod available", () => {
    function pickBestRodUpgrade(available) {
      if (available.includes("joran-samudra")) return "joran-samudra";
      if (available.includes("joran-tonda")) return "joran-tonda";
      if (available.includes("joran-karang")) return "joran-karang";
      return null;
    }

    assert.equal(pickBestRodUpgrade(["joran-karang", "joran-tonda"]), "joran-tonda");
    assert.equal(pickBestRodUpgrade(["joran-karang", "joran-tonda", "joran-samudra"]), "joran-samudra");
    assert.equal(pickBestRodUpgrade(["joran-karang"]), "joran-karang");
    assert.equal(pickBestRodUpgrade([]), null);
  });

  await t.test("Prevents cast when bait is 0, shop is open, or pending purchase", () => {
    function canCast({ isSheetOpen, stokUmpan, isUmpanHabisText, autoUmpanPending }) {
      if (isSheetOpen) return false;
      if (autoUmpanPending) return false;
      if (stokUmpan === 0 || isUmpanHabisText) return false;
      return true;
    }

    // Normal safe condition: shop closed, bait > 0
    assert.equal(canCast({ isSheetOpen: false, stokUmpan: 10, isUmpanHabisText: false, autoUmpanPending: false }), true);

    // Bait 0 even if button is enabled: MUST NOT CAST!
    assert.equal(canCast({ isSheetOpen: false, stokUmpan: 0, isUmpanHabisText: false, autoUmpanPending: false }), false);

    // Shop sheet open: MUST NOT CAST!
    assert.equal(canCast({ isSheetOpen: true, stokUmpan: 0, isUmpanHabisText: false, autoUmpanPending: false }), false);

    // Toast "habis. Beli dulu" active: MUST NOT CAST!
    assert.equal(canCast({ isSheetOpen: false, stokUmpan: 5, isUmpanHabisText: true, autoUmpanPending: false }), false);

    // Purchase in progress: MUST NOT CAST!
    assert.equal(canCast({ isSheetOpen: false, stokUmpan: 10, isUmpanHabisText: false, autoUmpanPending: true }), false);
  });

  await t.test("Action delay retains human jitter without rigid 1-second delay", () => {
    function getActionDelay(baseMs = 0, modeNatural = true) {
      if (modeNatural) {
        return baseMs + humanJitter(140, 280);
      }
      return baseMs || 30;
    }

    // When modeNatural is true: must be snappy (140ms - 280ms) with natural human variance
    const samples = [];
    for (let i = 0; i < 50; i++) {
      const delay = getActionDelay(0, true);
      assert.ok(delay >= 140 && delay <= 280, `Delay ${delay} should be in [140, 280]`);
      samples.push(delay);
    }
    const uniqueDelays = new Set(samples);
    assert.ok(uniqueDelays.size > 10, "Human jitter must provide diverse natural delay intervals");

    // When modeNatural is false: returns fast base delay
    assert.equal(getActionDelay(0, false), 30);
  });

  await t.test("Smart tension hysteresis handles slack recovery without 40ms spam", () => {
    function evaluateHysteresisTick({ isRed, tension, reelTargetMax, reelTargetMin, reelCoolingDown, isHoldingDom }) {
      if (isRed || tension >= reelTargetMax) {
        return { action: "RELEASE", reelCoolingDown: true };
      }
      if (reelCoolingDown) {
        if (!isRed && tension <= reelTargetMin) {
          return { action: "HOLD", reelCoolingDown: false };
        }
        return { action: "RELEASE", reelCoolingDown: true };
      }
      if (!isHoldingDom) {
        return { action: "HOLD", reelCoolingDown: false };
      }
      return { action: "MAINTAIN", reelCoolingDown: false };
    }

    assert.deepEqual(
      evaluateHysteresisTick({ isRed: true, tension: 70, reelTargetMax: 80, reelTargetMin: 30, reelCoolingDown: false, isHoldingDom: true }),
      { action: "RELEASE", reelCoolingDown: true }
    );
    assert.deepEqual(
      evaluateHysteresisTick({ isRed: false, tension: 78, reelTargetMax: 80, reelTargetMin: 30, reelCoolingDown: true, isHoldingDom: false }),
      { action: "RELEASE", reelCoolingDown: true }
    );
    assert.deepEqual(
      evaluateHysteresisTick({ isRed: false, tension: 28, reelTargetMax: 80, reelTargetMin: 30, reelCoolingDown: true, isHoldingDom: false }),
      { action: "HOLD", reelCoolingDown: false }
    );
    assert.deepEqual(
      evaluateHysteresisTick({ isRed: false, tension: 50, reelTargetMax: 80, reelTargetMin: 30, reelCoolingDown: false, isHoldingDom: false }),
      { action: "HOLD", reelCoolingDown: false }
    );
    assert.deepEqual(
      evaluateHysteresisTick({ isRed: false, tension: 65, reelTargetMax: 80, reelTargetMin: 30, reelCoolingDown: false, isHoldingDom: true }),
      { action: "MAINTAIN", reelCoolingDown: false }
    );
  });

  await t.test("Hotspot finder selects most crowded spot and computes steering", () => {
    function calcDepth(x, z) {
      let n = Math.min(1, Math.max(0, (-z - 10) / 630));
      return Math.max(1.5, 2 + n * n * 18 + 20 * n + Math.sin(0.021 * x + 1.3) * Math.cos(0.017 * z) * 3 * n);
    }

    function findBestCrowdedSpot(spots, shipX, shipZ) {
      const scored = spots.map(s => {
        const d = calcDepth(s.x, s.z);
        const dist = Math.hypot(s.x - shipX, s.z - shipZ);
        const depthBonus = d >= 28 ? 160 : d >= 24 ? 100 : d >= 18 ? 40 : 0;
        const score = (s.kaya * 300) + depthBonus - (dist * 0.05);
        return { ...s, depth: d, dist, score };
      });
      scored.sort((a, b) => b.score - a.score);
      return scored[0];
    }

    const testSpots = [
      { x: 0, z: -100, r: 30, kaya: 0.3 },   // Shallow (depth ~8m)
      { x: -50, z: -350, r: 40, kaya: 0.4 }, // Mid (depth ~22m)
      { x: 40, z: -520, r: 50, kaya: 0.6 }   // Deep & most crowded (depth ~34m, kaya 0.6)
    ];

    const best = findBestCrowdedSpot(testSpots, 0, -46);
    assert.equal(best.z, -520);
    assert.ok(best.depth >= 25, "Best spot must be in deep sea");
    assert.equal(best.kaya, 0.6, "Best spot must have highest kaya");

    // Steering calculation towards target (40, -520) from dock (0, -46) facing North (PI)
    const dx = best.x - 0;
    const dz = best.z - (-46);
    const targetHeading = Math.atan2(dx, dz);
    let diff = (targetHeading - Math.PI + Math.PI) % (2 * Math.PI);
    if (diff < 0) diff += 2 * Math.PI;
    diff -= Math.PI;

    // Heading diff should be close to 0 (heading north towards z=-520 with small eastward x=40)
    assert.ok(Math.abs(diff) < 0.3, "Steering diff should guide boat north-east");
  });

  await t.test("Autopilot navigates boat to worth-it depth based on equipment & bait", () => {
    function getTargetDepth({ preferredUmpan, upgrades }) {
      const isCumi = preferredUmpan === "umpan-cumi";
      const isUdang = preferredUmpan === "umpan-udang";
      const hasSamudra = upgrades.some(j => j.toLowerCase().includes("samudra"));
      const hasTonda = upgrades.some(j => j.toLowerCase().includes("tonda"));
      const hasKarang = upgrades.some(j => j.toLowerCase().includes("karang"));

      if (isCumi || hasSamudra) {
        return { minDepth: 30, optimalDepth: 32, allowCrowdStopAt: 30, targetFish: "Kuwe GT (≥30m) & Barakuda (≥24m)" };
      }
      if (hasTonda) {
        return { minDepth: 20, optimalDepth: 24, allowCrowdStopAt: 19, targetFish: "Tenggiri & Cakalang" };
      }
      if (isUdang || hasKarang) {
        return { minDepth: 15, optimalDepth: 18, allowCrowdStopAt: 14, targetFish: "Tongkol & Kerapu" };
      }
      return { minDepth: 8, optimalDepth: 12, allowCrowdStopAt: 7, targetFish: "Kakap & Bawal" };
    }

    function evaluateNavigation(sonarDepth, sonarCrowd, target) {
      if (sonarDepth < target.minDepth) {
        if (sonarDepth >= target.allowCrowdStopAt && sonarCrowd === "Ramai") {
          return "STOP_AT_CROWD";
        }
        return "NAVIGATE_DEEPER";
      }
      if (sonarDepth >= target.optimalDepth) {
        return "STOP_AT_OPTIMAL";
      }
      if (sonarDepth >= target.allowCrowdStopAt && sonarCrowd === "Ramai") {
        return "STOP_AT_CROWD";
      }
      return "READY_TO_CAST";
    }

    // 1. High-ROI Bait (Umpan Cumi) -> Target 30-32m (Kuwe GT & Barakuda)
    const targetCumi = getTargetDepth({ preferredUmpan: "umpan-cumi", upgrades: [] });
    assert.equal(targetCumi.minDepth, 30);
    assert.equal(targetCumi.optimalDepth, 32);

    // Shallow dock (3m) -> MUST NAVIGATE DEEPER
    assert.equal(evaluateNavigation(3, "Sepi", targetCumi), "NAVIGATE_DEEPER");

    // 25m with Lumayan (Kuwe GT still locked) -> MUST NAVIGATE DEEPER to most worth-it spot!
    assert.equal(evaluateNavigation(25, "Lumayan", targetCumi), "NAVIGATE_DEEPER");

    // 28m: Kuwe GT belum terbuka (syarat >= 30m) -> Tetap lanjut berlayar ke kedalaman 30m!
    assert.equal(evaluateNavigation(28, "Ramai", targetCumi), "NAVIGATE_DEEPER");

    // 30m dan Ramai -> Kuwe GT resmi terbuka, bisa berhenti dan lempar kail!
    assert.equal(evaluateNavigation(30, "Ramai", targetCumi), "STOP_AT_CROWD");

    // Deep sea (32m) -> Reached optimal depth for Kuwe GT!
    assert.equal(evaluateNavigation(32, "Sepi", targetCumi), "STOP_AT_OPTIMAL");

    // 2. Joran Tonda -> Target 20-24m
    const targetTonda = getTargetDepth({ preferredUmpan: "cacing", upgrades: ["Joran Tonda"] });
    assert.equal(targetTonda.minDepth, 20);
    assert.equal(targetTonda.optimalDepth, 24);
    assert.equal(evaluateNavigation(10, "Sepi", targetTonda), "NAVIGATE_DEEPER");
    assert.equal(evaluateNavigation(21, "Lumayan", targetTonda), "READY_TO_CAST");

    // 3. Joran Karang / Udang -> Target 15-18m
    const targetUdang = getTargetDepth({ preferredUmpan: "umpan-udang", upgrades: [] });
    assert.equal(targetUdang.minDepth, 15);
    assert.equal(evaluateNavigation(4, "Sepi", targetUdang), "NAVIGATE_DEEPER");
    assert.equal(evaluateNavigation(16, "Lumayan", targetUdang), "READY_TO_CAST");
  });

  await t.test("Proportional steering, turning-only stuck guard, smart braking, and polarity self-correction", () => {
    function createSteerState() {
      return {
        lastRecordedShipH: null,
        shipHStuckCount: 0,
        lastCommandedBelok: 0,
        lastAbsHeadingDiff: null,
        wrongTurnStreak: 0,
        navTurnSign: 1
      };
    }

    function stepSteering(state, { targetHeading, shipH, dist, synced = true }) {
      let diff = (targetHeading - shipH + Math.PI) % (2 * Math.PI);
      if (diff < 0) diff += 2 * Math.PI;
      diff -= Math.PI;
      const absDiff = Math.abs(diff);

      if (absDiff > 0.04 && (Math.abs(state.lastCommandedBelok) > 0.15 || state.shipHStuckCount > 25)) {
        if (state.lastRecordedShipH !== null && Math.abs(shipH - state.lastRecordedShipH) < 0.0008) {
          state.shipHStuckCount++;
        } else {
          state.shipHStuckCount = 0;
          state.lastRecordedShipH = shipH;
        }
        if (Math.abs(state.lastCommandedBelok) > 0.15 && state.lastAbsHeadingDiff !== null && absDiff > 0.35 && absDiff < 2.6) {
          if (absDiff > state.lastAbsHeadingDiff + 0.005) {
            state.wrongTurnStreak++;
            if (state.wrongTurnStreak >= 8) {
              state.navTurnSign *= -1;
              state.wrongTurnStreak = 0;
            }
          } else if (absDiff < state.lastAbsHeadingDiff - 0.003) {
            state.wrongTurnStreak = 0;
          }
        }
      } else {
        state.shipHStuckCount = 0;
        state.wrongTurnStreak = 0;
        state.lastRecordedShipH = shipH;
      }
      state.lastAbsHeadingDiff = absDiff;

      let belok = 0;
      if (synced && state.shipHStuckCount <= 25 && absDiff > 0.04) {
        const rawTurn = Math.max(-1, Math.min(1, diff / 0.45));
        belok = rawTurn * state.navTurnSign;
      }

      let gas = 1.0;
      if (absDiff > 1.05) gas = 0.15;
      else if (absDiff > 0.45) gas = 0.55;
      else if (dist < 25) gas = Math.max(0.25, Math.min(1, dist / 25));

      state.lastCommandedBelok = belok;
      return { gas, belok };
    }

    // 1. Sailing straight for 50 ticks with constant shipH must NEVER trip stuck guard!
    const straightState = createSteerState();
    for (let i = 0; i < 50; i++) {
      const out = stepSteering(straightState, { targetHeading: Math.PI, shipH: Math.PI, dist: 100 });
      assert.equal(out.belok, 0);
      assert.equal(out.gas, 1.0);
    }
    assert.equal(straightState.shipHStuckCount, 0);
    // Subsequent turn still responds immediately
    const afterStraight = stepSteering(straightState, { targetHeading: Math.PI - 0.3, shipH: Math.PI, dist: 100 });
    assert.ok(afterStraight.belok < -0.5, "Must steer normally after sailing straight");

    // 2. Sharp turn (> 1.05 rad) slows gas to 0.15 to avoid orbiting; close approach (< 25m) decelerates
    const turnState = createSteerState();
    const sharp = stepSteering(turnState, { targetHeading: 0, shipH: 1.5, dist: 80 });
    assert.equal(sharp.gas, 0.15);
    const close = stepSteering(createSteerState(), { targetHeading: 0, shipH: 0.01, dist: 10 });
    assert.equal(close.belok, 0);
    assert.equal(close.gas, 0.4);

    // 3. Polarity auto-correction flips navTurnSign after 8 diverging ticks while actively turning
    const wrongState = createSteerState();
    wrongState.lastCommandedBelok = 1;
    let h = 1.0;
    for (let i = 0; i < 10; i++) {
      stepSteering(wrongState, { targetHeading: 1.8, shipH: h, dist: 100 });
      h -= 0.05; // heading drifting away from 1.8 despite turn command
    }
    assert.equal(wrongState.navTurnSign, -1);

    // 4. Stuck guard triggers only when actively turning and heading stays frozen (> 25 ticks)
    const frozenState = createSteerState();
    let lastOut = { belok: 1, gas: 1 };
    for (let i = 0; i < 28; i++) {
      lastOut = stepSteering(frozenState, { targetHeading: 2.5, shipH: 1.5, dist: 100 });
    }
    assert.equal(lastOut.belok, 0, "Frozen heading during active turn eventually zeroes belok");
  });

  await t.test("Auto-Umpan selectors match KampungSebelah real shop testids (cumi, udang, cacing)", () => {
    // Simulasi DOM Toko Umpan KampungSebelah
    const mockTokoDOM = {
      elements: {
        "pancing-beli-cumi": { disabled: false, id: "cumi", name: "Potongan cumi" },
        "pancing-beli-udang": { disabled: false, id: "udang", name: "Udang hidup" },
        "pancing-beli-cacing": { disabled: false, id: "cacing", name: "Cacing laut" },
        "pancing-pilih-cumi": { id: "cumi" },
        "pancing-pilih-udang": { id: "udang" },
        "pancing-pilih-cacing": { id: "cacing" }
      },
      querySelector(selector) {
        for (const [key, val] of Object.entries(this.elements)) {
          if (selector.includes(`"${key}"`) || selector.includes(`pancing-beli-${val.id}`) || selector.includes(`pancing-pilih-${val.id}`)) {
            return val;
          }
        }
        return null;
      }
    };

    function resolveBaitTarget(sheet, preferred) {
      const btnBeliCumi = sheet.querySelector('[data-testid="pancing-beli-cumi"], [data-testid="pancing-beli-umpan-cumi"]');
      const btnBeliUdang = sheet.querySelector('[data-testid="pancing-beli-udang"], [data-testid="pancing-beli-umpan-udang"]');

      let targetBeli = null;
      let targetPilihId = "cumi";

      if (preferred === "umpan-cumi" && btnBeliCumi && !btnBeliCumi.disabled) {
        targetBeli = btnBeliCumi;
        targetPilihId = "cumi";
      } else if (btnBeliUdang && !btnBeliUdang.disabled) {
        targetBeli = btnBeliUdang;
        targetPilihId = "udang";
      }
      const btnPilih = sheet.querySelector(`[data-testid="pancing-pilih-${targetPilihId}"]`);
      return { targetBeli, targetPilihId, btnPilih };
    }

    const resCumi = resolveBaitTarget(mockTokoDOM, "umpan-cumi");
    assert.ok(resCumi.targetBeli, "Tombol beli cumi harus ditemukan");
    assert.equal(resCumi.targetPilihId, "cumi");
    assert.ok(resCumi.btnPilih, "Tombol pilih cumi harus ditemukan");

    const resUdang = resolveBaitTarget(mockTokoDOM, "umpan-udang");
    assert.ok(resUdang.targetBeli, "Tombol beli udang harus ditemukan");
    assert.equal(resUdang.targetPilihId, "udang");
    assert.ok(resUdang.btnPilih, "Tombol pilih udang harus ditemukan");
  });

  await t.test("Fish price & profit calculation for Kakap 870g with Umpan Cumi", () => {
    function calcFishPrice(fishName, fishClass, fishWeight) {
      let gram = 0;
      const gMatch = fishWeight.match(/([\d,\.]+)\s*g/i);
      if (gMatch) gram = parseFloat(gMatch[1].replace(",", "."));

      const nameLower = fishName.toLowerCase();
      const classLower = fishClass.toLowerCase();

      let baseMilli = 400;
      let minGram = 100, maxGram = 300;

      if (classLower.includes("sedang") || nameLower.includes("kakap")) {
        baseMilli = 800;
        minGram = 300;
        maxGram = 2200;
      }

      let bonusRatio = 0;
      if (gram > minGram && maxGram > minGram) {
        const progress = Math.min(1, Math.max(0, (gram - minGram) / (maxGram - minGram)));
        bonusRatio = progress * 0.15;
      }
      return Math.round(baseMilli * (1 + bonusRatio)) / 1000;
    }

    // Kakap 870g
    const sellPrice = calcFishPrice("Kakap merah", "sedang", "870 g");
    assert.equal(sellPrice, 0.836 || Math.round(800 * (1 + ((870-300)/(2200-300))*0.15))/1000);
    assert.ok(sellPrice >= 0.82 && sellPrice <= 0.85, `Harga jual ${sellPrice} sesuai rentang kelas sedang`);

    // Umpan cumi (0.50 koin)
    const baitCostCumi = 0.50;
    const profitCumi = sellPrice - baitCostCumi;
    assert.ok(profitCumi >= 0.32 && profitCumi <= 0.35, `Profit cumi ${profitCumi} harus positif`);

    // Umpan udang (0.30 koin)
    const baitCostUdang = 0.30;
    const profitUdang = sellPrice - baitCostUdang;
    assert.ok(profitUdang >= 0.52 && profitUdang <= 0.55, `Profit udang ${profitUdang} harus lebih besar dari cumi`);
  });

  await t.test("Daily fishing profile sync & quota automation decisions", () => {
    const mockApiResponse = {
      hariIni: { lempar: 18, dapat: 14 },
      jual: { hariIni: 16, maks: 20 },
      tas: { ikan: 7, maks: 20 },
      saldoMilli: 42500,
      titik: [{ x: 50, z: -180, r: 40, kaya: 0.8 }]
    };

    function parseProfile(data) {
      return {
        lempar: data.hariIni?.lempar ?? 0,
        dapat: data.hariIni?.dapat ?? 0,
        jualHariIni: data.jual?.hariIni ?? 0,
        jualMaks: data.jual?.maks ?? 20,
        sisaJual: Math.max(0, (data.jual?.maks ?? 20) - (data.jual?.hariIni ?? 0)),
        tasIkan: data.tas?.ikan ?? 0,
        tasMaks: data.tas?.maks ?? 20,
        sisaTas: Math.max(0, (data.tas?.maks ?? 20) - (data.tas?.ikan ?? 0)),
        saldoKoin: (data.saldoMilli ?? 0) / 1000
      };
    }

    const p = parseProfile(mockApiResponse);
    assert.equal(p.lempar, 18);
    assert.equal(p.dapat, 14);
    assert.equal(p.jualHariIni, 16);
    assert.equal(p.sisaJual, 4);
    assert.equal(p.tasIkan, 7);
    assert.equal(p.sisaTas, 13);
    assert.equal(p.saldoKoin, 42.5);

    function decideLootAction({ sisaJual, sisaTas, autoSimpan, autoJual, autoJualTasPenuh }) {
      if (autoJual && sisaJual > 0) return "JUAL_BUMDES";
      if (autoSimpan && sisaTas > 0) return "SIMPAN_TAS";
      if (autoJualTasPenuh && sisaJual > 0) return "JUAL_BUMDES_KARENA_TAS_PENUH";
      if (sisaJual === 0 && sisaTas === 0) return "MAKAN_IKAN";
      return "SIMPAN_TAS";
    }

    assert.equal(decideLootAction({ sisaJual: 4, sisaTas: 13, autoSimpan: true, autoJual: false, autoJualTasPenuh: true }), "SIMPAN_TAS");
    assert.equal(decideLootAction({ sisaJual: 4, sisaTas: 0, autoSimpan: true, autoJual: false, autoJualTasPenuh: true }), "JUAL_BUMDES_KARENA_TAS_PENUH");
    assert.equal(decideLootAction({ sisaJual: 0, sisaTas: 0, autoSimpan: true, autoJual: false, autoJualTasPenuh: true }), "MAKAN_IKAN");
  });

  await t.test("Celup mode button resolution, readiness check, and lootPending guard", () => {
    function findCelupButton(buttons) {
      const byTestId = buttons.find((b) => b.testId === "pancing-celup");
      if (byTestId) return byTestId;
      return buttons.find((b) => !b.inHud && /\bcelup\b/i.test(b.text || "")) || null;
    }

    function isCelupButtonReady(btn) {
      return !!(btn && !btn.disabled && !btn.ariaBusy);
    }

    // Never pick Lempar even if Celup has no testid yet
    const fallbackButtons = [
      { testId: "pancing-lempar", text: "Lempar", disabled: false, ariaBusy: null, inHud: false },
      { testId: null, text: "Celup", disabled: false, ariaBusy: null, inHud: false },
      { testId: null, text: "Auto Celup", disabled: false, ariaBusy: null, inHud: true }
    ];
    const picked = findCelupButton(fallbackButtons);
    assert.equal(picked.text, "Celup");
    assert.equal(picked.inHud, false);
    assert.equal(isCelupButtonReady(picked), true);

    // Reject busy or disabled Celup button
    assert.equal(isCelupButtonReady({ disabled: true, ariaBusy: null }), false);
    assert.equal(isCelupButtonReady({ disabled: false, ariaBusy: "celup" }), false);
    assert.equal(isCelupButtonReady({ disabled: false, ariaBusy: "true" }), false);

    // Must block Celup while lootPending is active
    function canProceedToCelup({ isSheetOpen, lootPending, autoUmpanPending, autoUpgradePending }) {
      return !(isSheetOpen || lootPending || autoUmpanPending || autoUpgradePending);
    }
    assert.equal(canProceedToCelup({ isSheetOpen: false, lootPending: true, autoUmpanPending: false, autoUpgradePending: false }), false);
    assert.equal(canProceedToCelup({ isSheetOpen: false, lootPending: false, autoUmpanPending: false, autoUpgradePending: false }), true);
  });

  await t.test("Celup deep-sea arrival stops immediately on 5/5 sonar bars or inner core (not outer 3-4 bar rim)", () => {
    function shouldStopAtSpot({ dist, radius, sonarDepth, sonarCrowd, sonarBars, minDepth = 30, maxDepth = null, optimalDepth = 32, spotIsRamai = true }) {
      const inDepthRange = sonarDepth >= minDepth && (maxDepth == null || sonarDepth <= maxDepth);
      const coreRadius = Math.min(8, Math.max(5, (radius || 30) * 0.25));
      const reachedFiveBars = typeof sonarBars === "number" && sonarBars >= 5 && inDepthRange;
      const reachedSpotCore = dist <= coreRadius && inDepthRange;
      const reachedLumayanFallback = !spotIsRamai && sonarCrowd === "Lumayan" && inDepthRange;
      const reachedOptimalDepth = !spotIsRamai && sonarDepth >= optimalDepth && inDepthRange && sonarCrowd !== "Sepi";
      return reachedFiveBars || reachedSpotCore || reachedLumayanFallback || reachedOptimalDepth;
    }

    // Outer rim of Ramai spot (dist=20m, only 3 bars) -> keep sailing toward core/5-bar zone!
    assert.equal(shouldStopAtSpot({ dist: 20, radius: 30, sonarDepth: 33, sonarCrowd: "Ramai", sonarBars: 3 }), false);

    // Hits 5/5 sonar bars even at 18m from dead center -> stop immediately!
    assert.equal(shouldStopAtSpot({ dist: 18, radius: 30, sonarDepth: 33, sonarCrowd: "Ramai", sonarBars: 5 }), true);

    // 5/5 bars in too-shallow water (12m < 30m) -> do NOT stop
    assert.equal(shouldStopAtSpot({ dist: 10, radius: 30, sonarDepth: 12, sonarCrowd: "Ramai", sonarBars: 5 }), false);

    // Spot caps at 4 bars -> stops once inside inner core (<= 7.5m for r=30)
    assert.equal(shouldStopAtSpot({ dist: 7, radius: 30, sonarDepth: 32, sonarCrowd: "Ramai", sonarBars: 4 }), true);

    // Shallow ternak-ikan target (minDepth=2, maxDepth=10): rejects 32m deep water even with 5/5 bars
    assert.equal(
      shouldStopAtSpot({ dist: 5, radius: 30, sonarDepth: 32, sonarCrowd: "Ramai", sonarBars: 5, minDepth: 2, maxDepth: 10 }),
      false
    );
    assert.equal(
      shouldStopAtSpot({ dist: 12, radius: 30, sonarDepth: 6, sonarCrowd: "Ramai", sonarBars: 5, minDepth: 2, maxDepth: 10 }),
      true
    );
  });

  await t.test("Trash catch ('SAMPAH LAUT' / 'Buang ke tempat sampah') and 40-slot Smart Profit strategy (20 sell + 20 bag)", () => {
    function detectTrash({ fishName, fishClass, cardText, buttons }) {
      const hasBuang = buttons.some((b) => /\bbuang\b/i.test(b.text || "") || b.testId === "pancing-buang");
      return (
        fishName.toLowerCase().includes("sandal") ||
        fishClass.toLowerCase().includes("sampah") ||
        cardText.toLowerCase().includes("sampah laut") ||
        hasBuang
      );
    }

    assert.equal(
      detectTrash({
        fishName: "Sandal jepit",
        fishClass: "",
        cardText: "SAMPAH LAUT Sandal jepit 172 g Buang ke tempat sampah",
        buttons: [{ text: "Pamer di obrolan" }, { text: "Buang ke tempat sampah" }]
      }),
      true
    );

    function decideSmartLoot({ isTrash, sellPrice, sisaJual, sisaTas, smartProfit = true, autoSimpan = true, autoJualTasPenuh = true }) {
      if (isTrash) return "BUANG";
      const isHighValue = sellPrice >= 1.40;
      if (smartProfit) {
        if (isHighValue && sisaJual > 0) return "JUAL";
        if (autoSimpan && sisaTas > 0) return "SIMPAN";
        if (autoJualTasPenuh && sisaJual > 0) return "JUAL_TAS_PENUH";
        return "MAKAN";
      }
      return autoSimpan && sisaTas > 0 ? "SIMPAN" : "JUAL";
    }

    // 1. Trash -> BUANG
    assert.equal(decideSmartLoot({ isTrash: true, sellPrice: 0, sisaJual: 20, sisaTas: 20 }), "BUANG");

    // 2. High-value fish (>= 1.40) while sell quota available -> JUAL immediately
    assert.equal(decideSmartLoot({ isTrash: false, sellPrice: 2.50, sisaJual: 20, sisaTas: 20 }), "JUAL");

    // 3. Cheap/medium fish (< 1.40) while bag has room -> SIMPAN to preserve 20 sell quota for big fish
    assert.equal(decideSmartLoot({ isTrash: false, sellPrice: 0.80, sisaJual: 20, sisaTas: 20 }), "SIMPAN");

    // 4. Cheap/medium fish when bag is full (sisaTas=0) and sell quota remains -> JUAL_TAS_PENUH (Zero-Loss)
    assert.equal(decideSmartLoot({ isTrash: false, sellPrice: 0.80, sisaJual: 5, sisaTas: 0 }), "JUAL_TAS_PENUH");

    // 5. High-value fish after 20/20 daily sells used (sisaJual=0), bag still has room -> SIMPAN for tomorrow
    assert.equal(decideSmartLoot({ isTrash: false, sellPrice: 3.40, sisaJual: 0, sisaTas: 12 }), "SIMPAN");

    // 6. Stop guard before next Celup when all 40 slots (20 sell + 20 bag) are full
    function shouldStopForFullQuota(sisaJual, sisaTas, smartProfit) {
      return smartProfit && sisaJual === 0 && sisaTas === 0;
    }
    assert.equal(shouldStopForFullQuota(0, 0, true), true);
    assert.equal(shouldStopForFullQuota(0, 1, true), false);
    assert.equal(shouldStopForFullQuota(1, 0, true), false);
  });

  await t.test("Max Cuan selective release, night lamp window, and bait-saving guards", () => {
    function decideSmartLootAction({
      isTrash,
      sellPrice,
      baitCost,
      sisaJual,
      sisaTas,
      saldoKoin,
      stokUmpan,
      config,
      availableButtons
    }) {
      if (isTrash && config.autoJualSampah) {
        if (availableButtons.buang) return "BUANG";
        if (availableButtons.jual) return "JUAL_SAMPAH";
      }

      const isHighValue = sellPrice >= 1.00;
      const isLowValue = sellPrice < 1.00;
      const sisaTotal = sisaJual + sisaTas;
      const hasSafeReserve = saldoKoin >= 5.0 || stokUmpan >= 5;

      if (config.smartProfit) {
        if (config.selectiveRelease && isLowValue && hasSafeReserve && sisaTotal > 2 && availableButtons.lepas) {
          return "LEPAS";
        }
        if ((config.autoJual || isHighValue) && sisaJual > 0 && availableButtons.jual) {
          return "JUAL";
        }
        if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) {
          return "SIMPAN";
        }
        if (config.autoJualTasPenuh && sisaJual > 0 && availableButtons.jual) {
          if (config.selectiveRelease && sellPrice < baitCost && hasSafeReserve && sisaJual > 2 && availableButtons.lepas) {
            return "LEPAS";
          }
          return "JUAL_TAS_PENUH";
        }
      }
      return availableButtons.makan ? "MAKAN" : "NONE";
    }

    const baseConfig = {
      smartProfit: true,
      selectiveRelease: true,
      autoJualSampah: true,
      autoJual: false,
      autoSimpan: true,
      autoJualTasPenuh: true
    };
    const allBtns = { buang: true, jual: true, simpan: true, makan: true, lepas: true };

    // 1. Ikan kecil (0.40 koin) with safe coins -> LEPAS to save slot for >=1.40 fish
    assert.equal(
      decideSmartLootAction({
        isTrash: false, sellPrice: 0.40, baitCost: 0.50, sisaJual: 20, sisaTas: 20,
        saldoKoin: 25, stokUmpan: 10, config: baseConfig, availableButtons: allBtns
      }),
      "LEPAS"
    );

    // 2. Ikan sedang (0.85 koin) with low coins & low bait -> SIMPAN (safe fallback, no risk of running dry)
    assert.equal(
      decideSmartLootAction({
        isTrash: false, sellPrice: 0.85, baitCost: 0.50, sisaJual: 20, sisaTas: 20,
        saldoKoin: 1.5, stokUmpan: 2, config: baseConfig, availableButtons: allBtns
      }),
      "SIMPAN"
    );

    // 3. Ikan besar/raksasa (1.23 koin Lemadang or 2.65 koin Kuwe) with sell quota -> JUAL immediately (never wait for bag full!)
    assert.equal(
      decideSmartLootAction({
        isTrash: false, sellPrice: 1.23, baitCost: 0.50, sisaJual: 20, sisaTas: 20,
        saldoKoin: 25, stokUmpan: 10, config: baseConfig, availableButtons: allBtns
      }),
      "JUAL"
    );
    assert.equal(
      decideSmartLootAction({
        isTrash: false, sellPrice: 2.65, baitCost: 0.50, sisaJual: 12, sisaTas: 20,
        saldoKoin: 25, stokUmpan: 10, config: baseConfig, availableButtons: allBtns
      }),
      "JUAL"
    );

    // 4. Last 2 slots of the day -> keep/sell instead of releasing
    assert.equal(
      decideSmartLootAction({
        isTrash: false, sellPrice: 0.85, baitCost: 0.50, sisaJual: 1, sisaTas: 1,
        saldoKoin: 25, stokUmpan: 10, config: baseConfig, availableButtons: allBtns
      }),
      "SIMPAN"
    );

    // 5. Night hour detection for lamp (18.30 - 04.30)
    function isNightHour(text) {
      const lower = text.toLowerCase();
      if (lower.includes("malam")) return true;
      const m = lower.match(/(\d{1,2})\.(\d{2})/);
      if (!m) return false;
      const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      return mins >= 1110 || mins < 270;
    }

    assert.equal(isNightHour("Malam 21.15"), true);
    assert.equal(isNightHour("Subuh 04.10"), true);
    assert.equal(isNightHour("Sore 18.45"), true);
    assert.equal(isNightHour("Siang 13.00"), false);
  });

  await t.test("Pre-fetch gate locks features until /api/pancing status is loaded", () => {
    function getHudControlState({ loaded, loading, loadError, autoMancing }) {
      const checkboxesDisabled = !loaded;
      if (!loaded) {
        if (loading) return { checkboxesDisabled, startDisabled: true, action: "WAIT" };
        if (loadError) return { checkboxesDisabled, startDisabled: false, action: "RETRY_FETCH" };
        return { checkboxesDisabled, startDisabled: true, action: "WAIT" };
      }
      return { checkboxesDisabled: false, startDisabled: false, action: autoMancing ? "STOP" : "START" };
    }

    assert.deepEqual(getHudControlState({ loaded: false, loading: true, loadError: null, autoMancing: false }), {
      checkboxesDisabled: true,
      startDisabled: true,
      action: "WAIT"
    });
    assert.deepEqual(getHudControlState({ loaded: false, loading: false, loadError: "HTTP 500", autoMancing: false }), {
      checkboxesDisabled: true,
      startDisabled: false,
      action: "RETRY_FETCH"
    });
    assert.deepEqual(getHudControlState({ loaded: true, loading: false, loadError: null, autoMancing: false }), {
      checkboxesDisabled: false,
      startDisabled: false,
      action: "START"
    });
  });

  await t.test("Boat lepasM range filter and rod/boat capability parsing", () => {
    function parseCapabilities(data) {
      const aktifKapal = Array.isArray(data.kapal?.daftar)
        ? data.kapal.daftar.find(k => k.dipakai)
        : null;
      const joranDipakai = data.joranDipakai || data.joran?.find(j => j.dipakai)?.id || "joran-bambu";
      return {
        kapalNama: aktifKapal?.nama || "Perahu jukung",
        lepasM: typeof data.kapal?.lepasM === "number" ? data.kapal.lepasM : (aktifKapal?.lepasM ?? 0),
        hasJaring: !!data.jaring,
        hasLampu: !!(data.kapal?.lampu ?? aktifKapal?.lampu),
        joranId: joranDipakai
      };
    }

    const starterCap = parseCapabilities({
      kapal: { lepasM: 0, lampu: false, daftar: [{ nama: "Perahu jukung", dipakai: true, lepasM: 0 }] },
      jaring: null,
      joran: [{ id: "joran-bambu", dipakai: true }]
    });
    assert.equal(starterCap.kapalNama, "Perahu jukung");
    assert.equal(starterCap.lepasM, 0);
    assert.equal(starterCap.hasJaring, false);
    assert.equal(starterCap.hasLampu, false);
    assert.equal(starterCap.joranId, "joran-bambu");

    // Starter boat (lepasM=0) must filter out offshore spot beyond bay boundary (z < -640)
    const spots = [
      { x: 0, z: -560, kaya: 0.5 },
      { x: 0, z: -900, kaya: 0.9 }
    ];
    const minReachableZ = -640 - starterCap.lepasM;
    const reachable = spots.filter(s => s.z >= minReachableZ);
    assert.equal(reachable.length, 1);
    assert.equal(reachable[0].z, -560);
  });

  await t.test("Small fish converts to umpan-ikan (2.3x big fish) when autoUmpanIkan is enabled", () => {
    function decideSmallFishAction({ autoUmpanIkan, isSmallFish, hasUmpanIkanBtn, hasLepasBtn }) {
      if (autoUmpanIkan && isSmallFish && hasUmpanIkanBtn) return "JADIKAN_UMPAN";
      if (isSmallFish && hasLepasBtn) return "LEPAS";
      return "SIMPAN";
    }

    assert.equal(
      decideSmallFishAction({ autoUmpanIkan: true, isSmallFish: true, hasUmpanIkanBtn: true, hasLepasBtn: true }),
      "JADIKAN_UMPAN"
    );
    assert.equal(
      decideSmallFishAction({ autoUmpanIkan: false, isSmallFish: true, hasUmpanIkanBtn: true, hasLepasBtn: true }),
      "LEPAS"
    );
    assert.equal(
      decideSmallFishAction({ autoUmpanIkan: true, isSmallFish: true, hasUmpanIkanBtn: false, hasLepasBtn: true }),
      "LEPAS"
    );
  });

  await t.test("Bait strategy switch toggles Cumi (deep Celup) vs Ternak Umpan Ikan (Cacing shallow Lempar)", () => {
    function resolveStrategyMode(strategiUmpan, equippedUmpan) {
      const targetPref = strategiUmpan === "ternak-ikan" ? "umpan-cacing" : "umpan-cumi";
      const useLempar = strategiUmpan === "ternak-ikan" && equippedUmpan === "umpan-cacing";
      const minDepth = useLempar ? 2 : 30;
      return { targetPref, useLempar, minDepth };
    }

    assert.deepEqual(resolveStrategyMode("cumi", "umpan-cumi"), {
      targetPref: "umpan-cumi",
      useLempar: false,
      minDepth: 30
    });
    assert.deepEqual(resolveStrategyMode("ternak-ikan", "umpan-cacing"), {
      targetPref: "umpan-cacing",
      useLempar: true,
      minDepth: 2
    });
    assert.deepEqual(resolveStrategyMode("ternak-ikan", "umpan-ikan"), {
      targetPref: "umpan-cacing",
      useLempar: false,
      minDepth: 30
    });

    function canStartWithStrategy({ loaded, strategiUmpan }) {
      if (!loaded) return { startDisabled: true, reason: "LOADING" };
      if (!strategiUmpan) return { startDisabled: true, reason: "PICK_STRATEGY" };
      return { startDisabled: false, reason: "READY" };
    }
    assert.deepEqual(canStartWithStrategy({ loaded: true, strategiUmpan: "" }), {
      startDisabled: true,
      reason: "PICK_STRATEGY"
    });
    assert.deepEqual(canStartWithStrategy({ loaded: true, strategiUmpan: "ternak-ikan" }), {
      startDisabled: false,
      reason: "READY"
    });

    // Skip buying bait if active bait or any existing bait stock > 0
    function decideShopOrSail({ activeStok, umpanList, targetPref }) {
      if (activeStok > 0) return { action: "SAIL_NO_BUY", equip: null };
      const ikan = umpanList.find(u => u.id === "umpan-ikan");
      if (ikan && ikan.stok > 0) return { action: "EQUIP_EXISTING", equip: "umpan-ikan" };
      const pref = umpanList.find(u => u.id === targetPref);
      if (pref && pref.stok > 0) return { action: "EQUIP_EXISTING", equip: targetPref };
      const any = umpanList.find(u => u.stok > 0);
      if (any) return { action: "EQUIP_EXISTING", equip: any.id };
      return { action: "BUY_NEW", equip: targetPref };
    }

    assert.equal(
      decideShopOrSail({ activeStok: 5, umpanList: [{ id: "umpan-cumi", stok: 5 }], targetPref: "umpan-cumi" }).action,
      "SAIL_NO_BUY"
    );
    assert.deepEqual(
      decideShopOrSail({ activeStok: 0, umpanList: [{ id: "umpan-cacing", stok: 4 }, { id: "umpan-cumi", stok: 0 }], targetPref: "umpan-cumi" }),
      { action: "EQUIP_EXISTING", equip: "umpan-cacing" }
    );
    assert.deepEqual(
      decideShopOrSail({ activeStok: 0, umpanList: [{ id: "umpan-cumi", stok: 0 }], targetPref: "umpan-cumi" }),
      { action: "BUY_NEW", equip: "umpan-cumi" }
    );

    // Batching: collect min(5, sisaSlot) umpan-ikan before switching and sailing to >=30m
    function shouldSwitchToUmpanIkan({ strategiUmpan, equipped, umpanIkanStok, sisaSlot }) {
      if (strategiUmpan !== "ternak-ikan" || equipped !== "umpan-cacing") return false;
      const batchTarget = Math.min(5, Math.max(1, sisaSlot));
      return umpanIkanStok >= batchTarget;
    }

    assert.equal(shouldSwitchToUmpanIkan({ strategiUmpan: "ternak-ikan", equipped: "umpan-cacing", umpanIkanStok: 2, sisaSlot: 20 }), false);
    assert.equal(shouldSwitchToUmpanIkan({ strategiUmpan: "ternak-ikan", equipped: "umpan-cacing", umpanIkanStok: 5, sisaSlot: 20 }), true);
    assert.equal(shouldSwitchToUmpanIkan({ strategiUmpan: "ternak-ikan", equipped: "umpan-cacing", umpanIkanStok: 3, sisaSlot: 3 }), true);

    // Area ranking: Tier 4 (5-bar >= 0.78 + meetsDepth) beats Tier 3 (Ramai >= 0.45 + meetsDepth)
    const RAMAI_MIN_KAYA = 0.45;
    const FIVE_BAR_MIN_KAYA = 0.78;
    function rankAreas(spots, minDepth, maxDepth = null) {
      return spots
        .map(s => {
          const meetsDepth = s.depth >= minDepth && (maxDepth === null || s.depth <= maxDepth);
          const isRamai = s.kaya >= RAMAI_MIN_KAYA;
          const isFiveBar = s.kaya >= FIVE_BAR_MIN_KAYA;
          const tier = (meetsDepth && isFiveBar) ? 4 : (meetsDepth && isRamai) ? 3 : meetsDepth ? 2 : isRamai ? 1 : 0;
          const score = (tier * 1000) + (s.kaya * 600) + (s.depth >= 30 ? 120 : s.depth) - (s.dist * 0.08);
          return { ...s, tier, score };
        })
        .sort((a, b) => b.score - a.score);
    }

    const ranked = rankAreas([
      { id: "shallow_5bar", depth: 10, kaya: 0.90, dist: 50 },
      { id: "deep_lumayan", depth: 33, kaya: 0.35, dist: 200 },
      { id: "deep_ramai", depth: 32, kaya: 0.55, dist: 150 },
      { id: "deep_5bar", depth: 34, kaya: 0.85, dist: 450 }
    ], 30);
    assert.equal(ranked[0].id, "deep_5bar");
    assert.equal(ranked[0].tier, 4);
    assert.equal(ranked[1].id, "deep_ramai");
    assert.equal(ranked[1].tier, 3);

    // Default selectiveRelease OFF: medium fish (< 1.00 koin) is saved instead of released; opt-in ON releases it
    function decideTernakLoot({ isSmallFish, sellPrice, sisaTas, hasUmpanIkanBtn, selectiveRelease = false, hasSafeReserve = true }) {
      if (isSmallFish && hasUmpanIkanBtn) return "JADIKAN_UMPAN";
      if (sellPrice >= 1.00) return "JUAL";
      if (selectiveRelease && sellPrice < 1.00 && hasSafeReserve) return "LEPAS";
      if (sisaTas > 0) return "SIMPAN";
      return "JUAL_TAS_PENUH";
    }
    assert.equal(decideTernakLoot({ isSmallFish: false, sellPrice: 0.83, sisaTas: 15, hasUmpanIkanBtn: false, selectiveRelease: false }), "SIMPAN");
    assert.equal(decideTernakLoot({ isSmallFish: false, sellPrice: 0.83, sisaTas: 15, hasUmpanIkanBtn: false, selectiveRelease: true }), "LEPAS");
    assert.equal(decideTernakLoot({ isSmallFish: true, sellPrice: 0.42, sisaTas: 15, hasUmpanIkanBtn: true }), "JADIKAN_UMPAN");
  });

  await t.test("Bait-loss accounting normalizes cacing/udang/cumi/ikan costs, deduplicates, and corrects makan profit", () => {
    const roundCoin = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const normalizeUmpan = (raw) => {
      const s = String(raw || "").toLowerCase().trim();
      if (s.includes("ikan")) return "umpan-ikan";
      if (s.includes("cacing")) return "umpan-cacing";
      if (s.includes("udang")) return "umpan-udang";
      if (s.includes("cumi")) return "umpan-cumi";
      return "";
    };
    const costOf = (t) => {
      const norm = normalizeUmpan(t);
      return norm === "umpan-ikan" ? 0 : norm === "umpan-cumi" ? 0.5 : norm === "umpan-udang" ? 0.3 : norm === "umpan-cacing" ? 0.2 : 0.5;
    };

    // Short API bait names & labels map to exact coin costs (not hardcoded 0.50 Cumi!)
    assert.equal(costOf("cacing"), 0.2);
    assert.equal(costOf("Cacing laut"), 0.2);
    assert.equal(costOf("umpan-cacing"), 0.2);
    assert.equal(costOf("udang"), 0.3);
    assert.equal(costOf("cumi"), 0.5);
    assert.equal(costOf("ikan"), 0.0);

    const stats = { catches: 0, losses: 0, totalLoss: 0, totalProfit: 0, history: [] };
    let lastLossKey = null;
    let lastLossTime = 0;

    function recordLoss({ id = "", reason = "dimakan", umpan = "umpan-cumi" }, now) {
      const dedupKey = id ? `${id}:${reason}` : `${reason}:${Math.floor(now / 2500)}`;
      if (dedupKey === lastLossKey || now - lastLossTime < 2200) return false;
      lastLossKey = dedupKey;
      lastLossTime = now;
      const cost = costOf(umpan);
      stats.losses++;
      stats.totalLoss = roundCoin(stats.totalLoss + cost);
      stats.totalProfit = roundCoin(stats.totalProfit - cost);
      stats.history.unshift({ reason, profit: -cost, isLoss: true });
      return true;
    }

    // Cacing laut dimakan deducts -0.20 (not -0.50); fallback 450ms later deduplicated
    assert.equal(recordLoss({ id: "c1", reason: "dimakan", umpan: "cacing" }, 10000), true);
    assert.equal(recordLoss({ id: "", reason: "dimakan", umpan: "cacing" }, 10450), false);
    assert.equal(stats.losses, 1);
    assert.equal(stats.totalProfit, -0.2);

    // Consecutive identical trash catches both deduct baitCost once lastCatchId resets after loot click
    let lastCatchId = null;
    for (let i = 0; i < 2; i++) {
      const key = "Sandal jepit-172 g";
      assert.notEqual(lastCatchId, key);
      lastCatchId = key;
      stats.losses++;
      stats.totalLoss = roundCoin(stats.totalLoss + 0.5);
      stats.totalProfit = roundCoin(stats.totalProfit - 0.5);
      lastCatchId = null; // reset on click
    }
    assert.equal(stats.losses, 3);
    assert.equal(stats.totalLoss, 1.2);
    assert.equal(stats.totalProfit, -1.2);

    // Eating a caught fish ("makan") corrects initial +sellPrice - baitCost down to -baitCost
    const sellPrice = 0.85;
    const baitCost = 0.50;
    stats.totalProfit = roundCoin(stats.totalProfit + (sellPrice - baitCost)); // +0.35 tentative
    stats.totalProfit = roundCoin(stats.totalProfit - sellPrice); // makan correction -> -0.50 net
    assert.equal(stats.totalProfit, -1.7);
  });

  await t.test("Last-bait (1 -> 0) grace window waits before stopping or switching owned bait", () => {
    function handleZeroBait({ now, lastCelupTime, strategiUmpan, autoUmpanIkan, autoUmpan, owned }) {
      if (lastCelupTime > 0 && now - lastCelupTime < 3000) {
        return { action: "WAIT_LAST_CAST" };
      }
      if (strategiUmpan === "ternak-ikan") {
        if (owned["umpan-ikan"] > 0) return { action: "SWITCH_OWNED", bait: "umpan-ikan" };
        if (owned["umpan-cacing"] > 0) return { action: "SWITCH_OWNED", bait: "umpan-cacing" };
      } else if (autoUmpanIkan && owned["umpan-ikan"] > 0) {
        return { action: "SWITCH_OWNED", bait: "umpan-ikan" };
      }
      if (autoUmpan) return { action: "AUTO_BUY" };
      return { action: "STOP_NO_BAIT" };
    }

    // 900ms after casting last bait -> wait so cast finishes!
    assert.deepEqual(
      handleZeroBait({ now: 5900, lastCelupTime: 5000, strategiUmpan: "cumi", autoUmpanIkan: true, autoUmpan: false, owned: {} }),
      { action: "WAIT_LAST_CAST" }
    );
    // After 3s grace window with owned umpan-ikan -> free switch even when autoUmpan is OFF
    assert.deepEqual(
      handleZeroBait({ now: 9000, lastCelupTime: 5000, strategiUmpan: "cumi", autoUmpanIkan: true, autoUmpan: false, owned: { "umpan-ikan": 3 } }),
      { action: "SWITCH_OWNED", bait: "umpan-ikan" }
    );
    // After 3s grace window with no owned bait & autoUmpan OFF -> stop safely
    assert.deepEqual(
      handleZeroBait({ now: 9000, lastCelupTime: 5000, strategiUmpan: "cumi", autoUmpanIkan: true, autoUmpan: false, owned: {} }),
      { action: "STOP_NO_BAIT" }
    );
    // After 3s grace window with no owned bait & opt-in autoUmpan ON -> buy
    assert.deepEqual(
      handleZeroBait({ now: 9000, lastCelupTime: 5000, strategiUmpan: "cumi", autoUmpanIkan: true, autoUmpan: true, owned: {} }),
      { action: "AUTO_BUY" }
    );
  });

  await t.test("Laut Lepas endgame profile requires Kapal nelayan + Joran samudra and targets marlin depth", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const pick = (startToken, endToken) => {
      const a = src.indexOf(startToken);
      const b = src.indexOf(endToken, a);
      assert.ok(a > 0 && b > a, `${startToken} must exist`);
      return src.slice(a, b);
    };
    const tplStart = src.indexOf('"laut-lepas": {');
    assert.ok(tplStart > 0, "laut-lepas template must exist");
    const tplBlock = src.slice(tplStart, src.indexOf("}", tplStart));
    assert.match(tplBlock, /preferredUmpan:\s*"umpan-ikan"/);
    assert.match(tplBlock, /autoCelup:\s*true/);
    assert.match(tplBlock, /autoUmpan:\s*false/);
    assert.match(tplBlock, /autoUpgrade:\s*false/);

    const sandbox = {
      Math,
      String,
      pancingProfile: { lepasM: 0, joranId: "joran-bambu" },
      stock: {}
    };
    sandbox.getOwnedBaitStock = (id) => sandbox.stock[id] || 0;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(
      pick("const LAUT_LEPAS_MIN_LEPAS_M", "function getActiveSelectedBait") +
        pick("const LAUT_BOUNDS = {", "// Kolisi dermaga") +
        pick("function getBoatSafeBounds(", "function clampPointToSafeBounds(") +
        pick("function calcDepth(", "function findSafeWaypointForDepth(") +
        "this.api = { getLautLepasReadiness, getLautLepasBait, getBoatSafeBounds, calcDepth, LAUT_LEPAS_TARGET_DEPTH };",
      ctx
    );
    const api = ctx.api;

    assert.equal(api.getLautLepasReadiness({ lepasM: 450, joranId: "joran-samudra" }).ready, true);
    assert.equal(api.getLautLepasReadiness({ lepasM: 600, joranId: "joran-samudra" }).ready, true, "Kapal besar also qualifies");
    assert.deepEqual(
      { ...api.getLautLepasReadiness({ lepasM: 300, joranId: "joran-samudra" }) },
      { kapalOk: false, joranOk: true, ready: false, isNumpang: false, lepasM: 300, kapalNama: "" }
    );
    assert.equal(api.getLautLepasReadiness({ lepasM: 450, joranId: "joran-tonda" }).joranOk, false);
    // Penumpang di lobby (isNumpang=true) bisa memakai mode endgame tanpa perlu punya Kapal nelayan/besar sendiri
    assert.equal(api.getLautLepasReadiness({ kapalId: "jukung", lepasM: 0, joranId: "joran-bambu" }, true).ready, true);
    assert.equal(api.getLautLepasReadiness({ kapalId: "jukung", lepasM: 0, joranId: "joran-samudra" }, true).kapalOk, true);
    // Kapal nelayan & Kapal besar sama-sama lolos, dikenali dari id kapal walau lepasM belum terbaca
    assert.equal(api.getLautLepasReadiness({ kapalId: "kapal-nelayan", lepasM: 0, joranId: "joran-samudra" }).ready, true);
    assert.equal(api.getLautLepasReadiness({ kapalId: "kapal-besar", lepasM: 0, joranId: "joran-samudra" }).ready, true);
    assert.equal(api.getLautLepasReadiness({ kapalId: "kapal-pancing", lepasM: 300, joranId: "joran-samudra" }).kapalOk, false);

    sandbox.stock = { "umpan-ikan": 3, "umpan-cumi": 10 };
    assert.equal(api.getLautLepasBait(), "umpan-ikan");
    sandbox.stock = { "umpan-ikan": 0, "umpan-cumi": 10 };
    assert.equal(api.getLautLepasBait(), "umpan-cumi");

    // Kapal nelayan bisa menjangkau zona marlin (>= 55m) di dalam batas aman laut lepas
    const b = api.getBoatSafeBounds(450);
    assert.ok(api.calcDepth(0, b.safeZ0) >= api.LAUT_LEPAS_TARGET_DEPTH + 5);
    // Jukung (tanpa laut lepas) tidak pernah mencapai 50m
    const bj = api.getBoatSafeBounds(0);
    assert.ok(api.calcDepth(0, bj.safeZ0) < api.LAUT_LEPAS_TARGET_DEPTH);

    // Jumlah joran: auto selalu 1 joran (hemat umpan di semua profil termasuk Laut Lepas); pilihan manual 2/3 tetap dihormati
    const rodCtx = vm.createContext({ Math, Number, mancingConfig: { strategiUmpan: "laut-lepas" }, pancingProfile: { joranMaks: 3 } });
    vm.runInContext(
      pick("function getDesiredRodCount(", "function getActiveSelectedBait") +
        "this.api = { getDesiredRodCount, getCastRodCount };",
      rodCtx
    );
    // Semua profil di mode auto memakai 1 joran (termasuk Laut Lepas dengan umpan-ikan agar tidak boros 3x umpan)
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 3, 0), 1);
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 2, 0), 1);
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 5, 0), 1);
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 3, 0.5), 1, "cumi berbayar: 3 joran = -1,5/ikan, pakai 1 joran");
    assert.equal(rodCtx.api.getDesiredRodCount("cumi", 3, 0), 1);
    assert.equal(rodCtx.api.getDesiredRodCount("ternak-ikan", 3, 0), 1);
    assert.equal(rodCtx.api.getDesiredRodCount("cumi", 3, 0.5, "3"), 3, "explicit rodCountMode=3 overrides default 1 when boat supports 3");
    assert.equal(rodCtx.api.getDesiredRodCount("cumi", 2, 0.5, "3"), 2, "explicit rodCountMode=3 caps at boat max 2");
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 3, 0, "1"), 1, "explicit rodCountMode=1 forces 1 rod");
    assert.equal(rodCtx.api.getDesiredRodCount("laut-lepas", 3, 0, "3"), 3, "explicit rodCountMode=3 allows 3 rods if user opts in");
    assert.equal(rodCtx.api.getDesiredRodCount("numpang", 3, 0, "3"), 1, "numpang is always capped at 1 rod");

    // Harga umpan per butir dibaca live dari /api/pancing umpan[].hargaMilli, fallback config (cumi 0,5)
    const ca = src.indexOf("function normalizeUmpanType(");
    const cb = src.indexOf("function getUmpanShortName(", ca);
    const ia = src.indexOf("// Harga umpan PER BUTIR");
    assert.ok(ca > 0 && cb > ca && ia > 0);
    const priceCtx = vm.createContext({ String, Number, Math, Array, pancingProfile: { umpanList: [] } });
    vm.runInContext(src.slice(ca, src.indexOf("function getEquippedUmpanType(", ca)) + src.slice(ia, cb) + "this.cost = getUmpanCostByType;", priceCtx);
    assert.equal(priceCtx.cost("umpan-cumi"), 0.5);
    assert.equal(priceCtx.cost("umpan-ikan"), 0);
    priceCtx.pancingProfile.umpanList = [{ id: "umpan-cumi", hargaMilli: 1500, stok: 4 }];
    assert.equal(priceCtx.cost("Potongan cumi"), 1.5, "live price wins over fallback");
    assert.equal(rodCtx.api.getCastRodCount({ kail: 3 }), 3);
    assert.equal(rodCtx.api.getCastRodCount(null), 1);
    assert.equal(rodCtx.api.getCastRodCount({ kail: "x" }), 1);
    // Guard joran mengikuti target profil (bukan selalu turun ke 1) & biaya umpan dikali jumlah joran
    assert.match(src, /activeRods !== desiredRods/);
    assert.match(src, /getUmpanCostByType\(activeBaitType\) \* castRods/);

    // Start gate & target depth branch wired in
    assert.match(src, /Syarat Laut Lepas Belum Lengkap/);
    assert.match(src, /mancingConfig\.strategiUmpan === "laut-lepas" && hasOffshoreAccess/);
  });

  await t.test("rankFishingAreas honors deep profile minDepth (Laut Lepas >=50m beats nearer 5/5 spot at ~37m)", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const pick = (startToken, endToken) => {
      const a = src.indexOf(startToken);
      const b = src.indexOf(endToken, a);
      assert.ok(a > 0 && b > a, `${startToken} must exist`);
      return src.slice(a, b);
    };
    const ctx = vm.createContext({ Math, pancingProfile: { lepasM: 450 } });
    vm.runInContext(
      pick("const LAUT_BOUNDS = {", "// Kolisi dermaga") +
        pick("function getBoatSafeBounds(", "function clampPointToSafeBounds(") +
        pick("function calcDepth(", "function findSafeWaypointForDepth(") +
        pick("function calcSpotRameAt(", "function getNearestOtherBoatDist(") +
        pick("const RAMAI_MIN_KAYA", "function findBestCrowdedSpot(") +
        "this.api = { rankFishingAreas, calcDepth };",
      ctx
    );
    const { rankFishingAreas, calcDepth } = ctx.api;
    const near = { id: "near", x: 0, z: -600, r: 40, kaya: 0.9 };
    const far = { id: "far", x: 0, z: -1000, r: 40, kaya: 0.9 };
    assert.ok(calcDepth(near.x, near.z) < 50 && calcDepth(near.x, near.z) >= 30);
    assert.ok(calcDepth(far.x, far.z) >= 50);

    const lautLepasTarget = { minDepth: 50, optimalDepth: 55, allowCrowdStopAt: 50 };
    const ranked = rankFishingAreas([near, far], 0, -400, lautLepasTarget);
    assert.equal(ranked[0].id, "far", "Laut Lepas must sail to the 5/5 spot that meets >=50m");
    assert.equal(ranked[0].meetsDepth, true);

    // Profil Cumi (minDepth 25): selalu pilih spot 5/5 terdalam/terjauh (bukan berhenti di 30m terdekat)
    const cumiRanked = rankFishingAreas([near, far], 0, -400, { minDepth: 25, optimalDepth: 28 });
    assert.equal(cumiRanked[0].tier, 6);
    assert.equal(cumiRanked[0].id, "far", "deep autopilot must pick the furthest/deepest 5/5 spot");

    // Screenshot case (lepasM=0): 39m·5/5 must strictly beat nearer & higher-kaya 30m·5/5, 28m·5/5, 25m·5/5
    ctx.pancingProfile.lepasM = 0;
    const spot39 = { id: "s39", x: 0, z: -638, r: 40, kaya: 0.50 }; // ~39.4m, rame >= 0.95 (5/5)
    const spot30 = { id: "s30", x: 0, z: -560, r: 40, kaya: 0.95 }; // ~30.8m, nearer & higher kaya (5/5)
    const spot28 = { id: "s28", x: 0, z: -520, r: 40, kaya: 0.90 }; // ~28.1m (5/5)
    const spot25 = { id: "s25", x: 0, z: -450, r: 40, kaya: 0.90 }; // ~25.1m (5/5)
    assert.ok(calcDepth(spot39.x, spot39.z) >= 39 && calcDepth(spot30.x, spot30.z) >= 30);
    const bayRanked = rankFishingAreas([spot25, spot28, spot30, spot39], 0, -100, { minDepth: 25, optimalDepth: 28 });
    assert.equal(bayRanked[0].id, "s39", "must target 39m 5/5 over nearer 30m 5/5");
    assert.equal(bayRanked[1].id, "s30");

    // If no >=30m spot exists, still picks the deepest/furthest 5/5 spot (28m over 25m)
    const midRanked = rankFishingAreas([spot25, spot28], 0, -100, { minDepth: 25, optimalDepth: 28 });
    assert.equal(midRanked[0].id, "s28");

    assert.match(src, /const reqMinDepth = wantsDeep30 \? Math\.max\(30, target\?\.minDepth \|\| 0\)/);
  });

  await t.test("Mode Kapal: Pilot ajak teman & Numpang auto-terima ajakan dengan profil numpang", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const a = src.indexOf("function summarizeCrew(");
    const b = src.indexOf("const crewState", a);
    assert.ok(a > 0 && b > a, "summarizeCrew must exist");
    const ctx = vm.createContext({ Math, Number, String, Set });
    vm.runInContext(src.slice(a, b) + "this.api = { summarizeCrew };", ctx);
    const { summarizeCrew } = ctx.api;

    const kru = {
      namaKapal: "Kapal nelayan",
      kursi: 3,
      penumpang: [{ id: "p1", nama: "Ani" }],
      terkirim: [{ id: "t1", nama: "Budi" }]
    };
    const teman = [
      { id: "f1", nama: "Ani", online: true, diLaut: true },
      { id: "f2", nama: "Budi", online: true },
      { id: "f3", nama: "Cici", online: false },
      { id: "f4", nama: "Dodi", online: true, diLaut: true },
      { id: "f5", nama: "Eka", online: true }
    ];
    const sum = summarizeCrew(kru, teman);
    assert.equal(sum.kursi, 3);
    assert.equal(sum.used, 2);
    assert.equal(sum.full, false);
    assert.deepEqual(sum.friends.map(f => f.nama), ["Dodi", "Eka", "Cici"], "excludes aboard/invited, sorts sedang mancing > online > offline");
    assert.equal(sum.friends[0].statusLabel, "Sedang mancing");
    assert.equal(summarizeCrew({ kursi: 1, penumpang: [{ id: "p", nama: "X" }] }, []).full, true);
    assert.equal(summarizeCrew({ kursi: 0 }, teman).full, true, "no seats -> cannot invite");

    // Kontrak API dari bundle (inventaris docs/http-endpoints.md)
    assert.match(src, /\{ aksi: "ajak", teman: id \}/);
    assert.match(src, /\{ aksi: "turun", id \}/);
    assert.match(src, /fetch\("\/api\/pancing\/kru\?teman=1"/);
    // Mode Numpang mengunci profil numpang; Pilot tidak boleh memakai profil numpang
    assert.match(src, /if \(mancingConfig\.crewMode === "numpang"\) \{\s*mancingConfig\.strategiUmpan = "numpang";/);
    assert.match(src, /applyTemplatePreset\("numpang"\)/);
    // Auto-terima ajakan juga berjalan sebelum Start
    assert.match(src, /mancingConfig\.crewMode === "numpang" && !mancingConfig\.autoMancing && \(fase === "jalan" \|\| fase === "diam"\)\) \{\s*const numpang = readNumpangState\(\);\s*if \(!numpang\.aboard\) \{[\s\S]{0,600}?const naikOtomatis = autoAcceptAjakan\(\);/);
    assert.match(src, /VALID_CREW_MODES = new Set\(\["pilot", "numpang"\]\)/);

    const docs = fs.readFileSync(path.resolve(extDir, "../../docs/http-endpoints.md"), "utf-8");
    assert.match(docs, /POST `\/api\/pancing\/kru`/);
  });

  await t.test("Numpang menunggu kapal stabil & Pilot mengajak ulang kru yang di-pin", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const a = src.indexOf("const CREW_VISIBLE_M");
    const b = src.indexOf("const crewState", a);
    assert.ok(a > 0 && b > a);
    const ctx = vm.createContext({ Math, Number, String, Set, Map, Array, Infinity });
    vm.runInContext(src.slice(a, b) + "this.api = { normalizePinnedCrew, pickPinnedReinvite, evaluateBoatStability, PIN_REINVITE_COOLDOWN_MS, getVisibleBoatNames, getMissingPinnedCrew, CREW_VISIBLE_M };", ctx);
    const { normalizePinnedCrew, pickPinnedReinvite, evaluateBoatStability, PIN_REINVITE_COOLDOWN_MS } = ctx.api;

    // --- Stabilitas kapal saat numpang
    const moving = [];
    for (let t = 0; t <= 6000; t += 200) moving.push({ t, x: t / 100, z: 0, h: 0 }); // 2 m/s
    assert.equal(evaluateBoatStability(moving, 6000).stable, false, "captain still sailing");

    const stopped = [];
    for (let t = 0; t <= 2000; t += 200) stopped.push({ t, x: t / 100, z: 0, h: 0 });
    for (let t = 2200; t <= 7000; t += 200) stopped.push({ t, x: 20 + Math.sin(t) * 0.2, z: 0, h: 0 });
    const st = evaluateBoatStability(stopped, 7000);
    assert.equal(st.stable, true, "still >= 4s with small bobbing");

    const justStopped = stopped.filter(s => s.t <= 4400);
    assert.equal(evaluateBoatStability(justStopped, 4400).stable, false, "needs 4s of stillness first");

    const turning = [];
    for (let t = 0; t <= 6000; t += 200) turning.push({ t, x: 0, z: 0, h: t / 2000 });
    assert.equal(evaluateBoatStability(turning, 6000).stable, false, "rotating in place is not stable");
    assert.equal(evaluateBoatStability(stopped, 20000).reason, "no-data", "stale telemetry is not stable");
    assert.equal(evaluateBoatStability([], 1000).stable, false);

    // --- Pin kru
    assert.deepEqual(
      JSON.parse(JSON.stringify(normalizePinnedCrew([{ id: "a", nama: "Ani" }, { id: "a", nama: "dup" }, { id: "", nama: "x" }, null]))),
      [{ id: "a", nama: "Ani" }]
    );
    const teman = [
      { id: "a", nama: "Ani", online: true },
      { id: "b", nama: "Budi", online: false },
      { id: "c", nama: "Cici", online: true, diLaut: true }
    ];
    const pinned = [{ id: "a", nama: "Ani" }, { id: "b", nama: "Budi" }, { id: "c", nama: "Cici" }];
    const kru = { kursi: 3, penumpang: [{ id: "k1", nama: "Cici" }], terkirim: [] };
    const T0 = 100000;
    // Absen baru terlihat -> belum boleh diajak (grace 15 dtk mencegah ajak ke penumpang yang masih duduk)
    const absent = {};
    ctx.api2 = null;
    vm.runInContext("this.api2 = { updatePinnedAbsence, isPinnedAboard, PIN_ABSENT_GRACE_MS };", ctx);
    const { updatePinnedAbsence, isPinnedAboard, PIN_ABSENT_GRACE_MS } = ctx.api2;
    updatePinnedAbsence(kru, teman, pinned, absent, T0);
    assert.equal(absent.c, undefined, "Cici aboard -> not absent");
    assert.equal(absent.a, T0);
    assert.equal(pickPinnedReinvite(kru, teman, pinned, {}, T0, absent), null, "no instant re-invite");
    assert.equal(pickPinnedReinvite(kru, teman, pinned, {}, T0 + PIN_ABSENT_GRACE_MS, absent).id, "a", "Ani absent >=15s -> re-invite");
    assert.equal(pickPinnedReinvite(kru, teman, pinned, {}, T0 + PIN_ABSENT_GRACE_MS), null, "absence tracking required");
    assert.equal(pickPinnedReinvite(kru, teman, pinned, { a: T0 + PIN_ABSENT_GRACE_MS - 1000 }, T0 + PIN_ABSENT_GRACE_MS, absent), null, "cooldown; Budi offline; Cici aboard");
    assert.equal(pickPinnedReinvite(kru, teman, pinned, { a: T0 + PIN_ABSENT_GRACE_MS - PIN_REINVITE_COOLDOWN_MS }, T0 + PIN_ABSENT_GRACE_MS, absent).id, "a");
    // Kembali di kapal -> catatan absen dihapus
    const kruBack = { ...kru, penumpang: [...kru.penumpang, { id: "k2", nama: "Ani" }] };
    updatePinnedAbsence(kruBack, teman, pinned, absent, T0 + 20000);
    assert.equal(absent.a, undefined);
    assert.equal(pickPinnedReinvite(kruBack, teman, pinned, {}, T0 + 60000, { a: 1 }), null, "never re-invite someone aboard");
    // Cocokkan juga ID & nama tanpa beda kapital/spasi
    assert.equal(isPinnedAboard({ id: "a", nama: "Ani" }, { penumpang: [{ id: "a", nama: "Ani Kirana" }] }, null), true);
    assert.equal(isPinnedAboard({ id: "a", nama: "Ani" }, { penumpang: [{ id: "x", nama: " ani " }] }, null), true);
    assert.equal(pickPinnedReinvite({ ...kru, terkirim: [{ id: "t", nama: "Ani" }] }, teman, pinned, {}, T0 + 60000, { a: 1 }), null, "already invited");
    assert.equal(pickPinnedReinvite({ kursi: 1, penumpang: [{ id: "k", nama: "Cici" }] }, teman, pinned, {}, T0 + 60000, { a: 1 }), null, "boat full");
    assert.equal(pickPinnedReinvite({ ...kru, kapten: { nama: "X" } }, teman, pinned, {}, T0 + 60000, { a: 1 }), null, "not a pilot while numpang");

    // Realtime hanya mengirim perahu dekat: ajak/terima hanya bila kapal terlihat (log 30 Nov: kapten jauh -> auto turun 12 dtk)
    const { getVisibleBoatNames, getMissingPinnedCrew, CREW_VISIBLE_M } = ctx.api;
    const vis = getVisibleBoatNames([
      { nama: "Ani", x: 10, z: 0 }, { nama: "Budi", x: CREW_VISIBLE_M + 50, z: 0 }, { x: 1, z: 1 }
    ], 0, 0);
    assert.deepEqual([...vis], ["ani"]);
    assert.equal(pickPinnedReinvite(kru, teman, pinned, {}, T0 + 60000, { a: 1 }, new Set()), null, "Ani far away -> do not invite");
    assert.equal(pickPinnedReinvite(kru, teman, pinned, {}, T0 + 60000, { a: 1 }, new Set(["ani"])).id, "a", "Ani visible -> invite");
    assert.deepEqual(getMissingPinnedCrew(kru, teman, pinned).map(t => t.id), ["a"], "Budi offline, Cici aboard");
    // Flag online server bisa berkedip false: perahu terlihat / baru online <= 5 menit tetap dijemput & diajak
    vm.runInContext("this.api3 = { notePinnedPresence, PIN_ONLINE_GRACE_MS };", ctx);
    const { notePinnedPresence, PIN_ONLINE_GRACE_MS } = ctx.api3;
    const kru2 = { kursi: 3, penumpang: [], terkirim: [] };
    const temanOff = [{ id: "b", nama: "Budi", online: false }];
    const pinB = [{ id: "b", nama: "Budi" }];
    assert.equal(pickPinnedReinvite(kru2, temanOff, pinB, {}, T0 + 60000, { b: 1 }, new Set(["budi"])).id, "b", "visible boat overrides offline flag");
    assert.deepEqual(getMissingPinnedCrew(kru2, temanOff, pinB, new Set(["budi"])).map(t => t.id), ["b"]);
    const seen = {};
    notePinnedPresence([{ id: "b", nama: "Budi", online: true }], pinB, seen, null, T0);
    assert.equal(seen.b, T0);
    assert.deepEqual(getMissingPinnedCrew(kru2, temanOff, pinB, new Set(), seen, T0 + 60000).map(t => t.id), ["b"], "recently online -> still pick up");
    assert.deepEqual(getMissingPinnedCrew(kru2, temanOff, pinB, new Set(), seen, T0 + PIN_ONLINE_GRACE_MS + 1).map(t => t.id), [], "offline long enough -> skip");
    assert.equal(pickPinnedReinvite(kru2, temanOff, pinB, {}, T0 + 60000, { b: 1 }, new Set(), seen), null, "still must be visible to invite");
    const presenceSrc = fs.readFileSync(path.join(extDir, "presence.js"), "utf-8");
    assert.match(presenceSrc, /fetch\("\/api\/chat\?toa=0"/, "presence.js keeps account online for all features");
    assert.match(presenceSrc, /\[STORAGE_ENABLED\] !== false/, "presence polling is on by default");
    const manifestJs = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf-8")).content_scripts[0].js;
    assert.equal(manifestJs[0], "presence.js", "presence.js loads on every KampungSebelah page");
    assert.match(src, /if \(!visible\.has\(String\(st\.pengajak \|\| ""\)\.trim\(\)\.toLowerCase\(\)\)\) return false;/, "numpang accepts only visible captain");
    assert.match(src, /if \(pilotPickupStep\(\)\) return;/);
    assert.match(src, /const res = sailToPickup\(/);

    // Anti-dempet kapten tidak menghitung penumpang Naik bareng sebagai perahu lain
    const injectSrc = fs.readFileSync(path.join(extDir, "inject.js"), "utf-8");
    const ia = injectSrc.indexOf("function extractOtherMancingBoats(");
    const ib = injectSrc.indexOf("// 0b. Proteksi anti-macet", ia);
    const ictx = vm.createContext({ Map, Array, Object, Number });
    vm.runInContext(injectSrc.slice(ia, ib) + "this.fn = extractOtherMancingBoats;", ictx);
    const others = ictx.fn({ teman: new Map([
      ["p1", { x: 10, z: -500, ikut: { kode: "abcd1234", kursi: 1 } }],
      ["w1", { x: 40, z: -520 }]
    ]) });
    assert.deepEqual(JSON.parse(JSON.stringify(others)), [{ x: 40, z: -520, id: "w1", nama: "" }]);

    // Penumpang yang tampil sebagai perahu biasa (tanpa ikut): disaring via nama kru & deteksi "ikut terbawa"
    const ca = src.indexOf("const COMPANION_NEAR_M");
    const cb = src.indexOf("function getForeignOtherBoats(", ca);
    assert.ok(ca > 0 && cb > ca);
    const cctx = vm.createContext({ Math, Map, Set, String, Array });
    vm.runInContext(src.slice(ca, cb) + "this.api = { updateCompanionTrack, filterCrewFromOthers, companionTrack };", cctx);
    const { updateCompanionTrack, filterCrewFromOthers } = cctx.api;
    const boats = [
      { id: "g", nama: "Gregory", x: 5, z: 0 },
      { id: "e", nama: "Eskobar", x: 3, z: 0 },
      { id: "w", nama: "Warga Lain", x: 6, z: 0 }
    ];
    const byName = filterCrewFromOthers(boats, ["Gregory", " eskobar "], new Map(), 0);
    assert.deepEqual(byName.map(b => b.id), ["w"], "crew names are not foreign boats");

    // Nama tak cocok: perahu yang tetap <12 m saat kapal kita melaju 30 m dianggap penumpang
    const track = new Map();
    for (let i = 0; i <= 30; i += 2) {
      updateCompanionTrack([{ id: "x", x: i + 4, z: -100 }, { id: "far", x: 200, z: -100 }], i, -100, i * 100, track);
    }
    const filtered = filterCrewFromOthers([{ id: "x", nama: "??", x: 34, z: -100 }, { id: "far", x: 200, z: -100 }], [], track, 3000);
    assert.deepEqual(filtered.map(b => b.id), ["far"], "riding-along boat ignored");
    // Perahu warga yang sekadar dekat saat kita diam tetap dihitung
    const idleTrack = new Map();
    for (let t = 0; t <= 10000; t += 500) updateCompanionTrack([{ id: "y", x: 4, z: 0 }], 0, 0, t, idleTrack);
    assert.equal(filterCrewFromOthers([{ id: "y", x: 4, z: 0 }], [], idleTrack, 10000).length, 1);
    assert.match(src, /const foreignBoats = getForeignOtherBoats\(\);/);

    // Wiring
    // Penumpang: tunggu Host lobby mulai mancing (status "mancing"), lalu tetap cek kapal stabil sebelum melempar
    assert.match(src, /if \(numpang\.aboard\) \{\s*stopAutopilot\(\);[^\n]*\n\s*pickupArrived = false;[\s\S]{0,1600}?lob\.status !== "mancing"[\s\S]{0,600}?const stab = evaluateBoatStability\(shipMotionSamples, performance\.now\(\)\);\s*if \(!stab\.stable\)/);
    assert.match(src, /maybeReinvitePinnedCrew\(\);\n  \}/);
    assert.match(src, /unpinCrewByName\(btn\.dataset\.crewNama/);
    assert.match(src, /pinnedCrew: mancingConfig\.pinnedCrew/);
  });

  await t.test("Teman sekapal: auto tambah & terima pertemanan hanya dengan orang di kapal yang sama", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const a = src.indexOf("const FRIEND_RETRY_MS");
    const b = src.indexOf("// Ringkasan kru untuk panel Pilot", a);
    assert.ok(a > 0 && b > a);
    const ctx = vm.createContext({ Math, Number, String, Set, Array, Date });
    vm.runInContext(src.slice(a, b) + "this.api = { getBoatmateNames, planBoatFriendAction, pickFriendSearchAction, FRIEND_RETRY_MS };", ctx);
    const { getBoatmateNames, planBoatFriendAction, pickFriendSearchAction, FRIEND_RETRY_MS } = ctx.api;

    // Numpang: kapten + penumpang lain; Pilot: penumpang kapalmu
    assert.deepEqual([...getBoatmateNames({ kapten: { nama: "Kapten Budi", teman: ["Ani", "ani ", "Cici"] } })], ["Kapten Budi", "Ani", "Cici"]);
    assert.deepEqual([...getBoatmateNames({ penumpang: [{ id: "p", nama: "Dodi" }], terkirim: [{ id: "t", nama: "Eka" }] })], ["Dodi"], "pending invites are not boatmates");
    assert.deepEqual([...getBoatmateNames(null)], []);

    const mates = ["Kapten Budi", "Ani", "Cici"];
    const data = {
      allowed: true,
      friends: [{ id: "f1", nickname: "Kapten Budi" }],
      outgoing: [{ id: "o1", nickname: "Cici" }],
      incoming: [{ id: "i9", nickname: "Orang Asing" }, { id: "i1", nickname: "ani" }]
    };
    assert.deepEqual({ ...planBoatFriendAction(mates, data, {}, 1000) }, { type: "accept", id: "i1", nickname: "ani" }, "accept only boatmates");
    const noIncoming = { ...data, incoming: [{ id: "i9", nickname: "Orang Asing" }] };
    assert.deepEqual({ ...planBoatFriendAction(mates, noIncoming, {}, 1000) }, { type: "search", nickname: "Ani" }, "stranger request ignored; add missing boatmate");
    assert.equal(planBoatFriendAction(mates, noIncoming, { ani: 1000 }, 1000 + FRIEND_RETRY_MS - 1), null, "retry cooldown; Budi friend; Cici already requested");
    assert.equal(planBoatFriendAction(mates, { ...noIncoming, allowed: false }, {}, 1000), null, "no house -> cannot befriend");
    assert.equal(planBoatFriendAction([], data, {}, 1000), null);

    // Hasil cari: hanya nama yang persis & unik
    assert.deepEqual({ ...pickFriendSearchAction([{ plotId: 7, nickname: "Ani", state: "none" }, { plotId: 8, nickname: "Ani Kirana", state: "none" }], "ani") }, { type: "add", plotId: 7, nickname: "Ani" });
    assert.equal(pickFriendSearchAction([{ plotId: 7, nickname: "Ani", state: "none" }, { plotId: 9, nickname: "ANI", state: "none" }], "Ani"), null, "ambiguous -> skip");
    assert.deepEqual({ ...pickFriendSearchAction([{ plotId: 7, id: "r1", nickname: "Ani", state: "received" }], "Ani") }, { type: "accept", id: "r1", nickname: "Ani" });
    assert.equal(pickFriendSearchAction([{ plotId: 7, nickname: "Ani", state: "sent" }], "Ani"), null);
    assert.equal(pickFriendSearchAction([{ plotId: 7, nickname: "Ani B", state: "none" }], "Ani"), null);

    // Kontrak endpoint (docs/http-gameplay-catalog.md & http-endpoints.md)
    assert.match(src, /friendApi\(`\/api\/teman\/\$\{encodeURIComponent\(action\.id\)\}`, \{ action: "terima" \}\)/);
    assert.match(src, /friendApi\("\/api\/teman", \{ plotId: action\.plotId \}\)/);
    assert.match(src, /friendApi\(`\/api\/teman\/cari\?q=\$\{encodeURIComponent\(action\.nickname\)\}`\)/);
    assert.doesNotMatch(src, /action: "tolak"|action: "hapus"/, "never rejects or removes friends automatically");
  });

  await t.test("Numpang: perbaiki kode kapal kapten (cegah auto-turun 12 dtk) & log diagnostik kru", () => {
    const injectSrc = fs.readFileSync(path.join(extDir, "inject.js"), "utf-8");
    const a = injectSrc.indexOf("function normKruName(");
    const b = injectSrc.indexOf("function watchNumpangCaptain(", a);
    assert.ok(a > 0 && b > a);
    const ctx = vm.createContext({ Map, Array, String });
    vm.runInContext(injectSrc.slice(a, b) + "this.fn = repairNumpangCaptainCode;", ctx);
    const repair = ctx.fn;

    const mk = (entries) => ({ numpang: { kode: "abcd1234", kursi: 1 }, teman: new Map(entries) });
    // Entri kapten ada (terlihat) tapi kode kosong -> diisi
    const m1 = mk([["c", { nama: "baelz", x: 0, z: 0 }], ["w", { nama: "Warga", kode: "ffff0000" }]]);
    assert.ok(repair(m1, "Baelz "));
    assert.equal(m1.teman.get("c").kode, "abcd1234");
    // Sudah benar -> tidak diubah
    assert.equal(repair(m1, "baelz"), null);
    // Tidak ada entri kapten -> tidak memalsukan kehadiran
    const m2 = mk([["w", { nama: "Warga" }]]);
    assert.equal(repair(m2, "baelz"), null);
    // Nama ganda -> ambigu, lewati
    assert.equal(repair(mk([["c1", { nama: "baelz" }], ["c2", { nama: "Baelz" }]]), "baelz"), null);
    // Kode lain (perahu orang lain bernama sama) -> jangan timpa
    const m3 = mk([["c", { nama: "baelz", kode: "99999999" }]]);
    assert.equal(repair(m3, "baelz"), null);
    assert.equal(m3.teman.get("c").kode, "99999999");
    // Penumpang lain (ikut) bukan kandidat
    assert.equal(repair(mk([["p", { nama: "baelz", ikut: { kode: "abcd1234", kursi: 2 } }]]), "baelz"), null);
    // Tidak numpang / tanpa nama kapten -> no-op
    assert.equal(repair({ numpang: null, teman: new Map() }, "baelz"), null);
    assert.equal(repair(mk([["c", { nama: "baelz" }]]), ""), null);

    // Wiring: log aksi kru halaman game & extension, nama kapten dikirim ke inject, tombol salin log
    assert.match(injectSrc, /kruLog\("game-post", \{/);
    assert.match(injectSrc, /watchNumpangCaptain\(mInst\);/);
    assert.match(injectSrc, /window\.addEventListener\("ks_kru_log_dump"/);
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    assert.match(src, /new CustomEvent\("ks_kru_kapten", \{ detail: \{ nama: nextKapten \|\| "" \} \}\)/);
    assert.match(src, /extKruLogPush\("ext-post"/);
    assert.match(src, /id="ks-crew-log-copy"/);
  });

  await t.test("Numpang profile only fishes aboard a friend's boat, auto-accepts invites, and never steers", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const tplStart = src.indexOf("    numpang: {");
    assert.ok(tplStart > 0, "numpang template must exist");
    const tplBlock = src.slice(tplStart, src.indexOf("}", tplStart));
    assert.match(tplBlock, /strategiUmpan:\s*"numpang"/);
    assert.match(tplBlock, /autoNavigasi:\s*false/, "captain steers; autopilot must be off");
    assert.match(tplBlock, /autoUmpan:\s*false/);

    const a = src.indexOf("function usesIkanCumiBait(");
    const b = src.indexOf("// Syarat profil Laut Lepas", a);
    assert.ok(a > 0 && b > a);
    const ctx = vm.createContext({ String, Boolean, mancingConfig: { strategiUmpan: "numpang" } });
    vm.runInContext(src.slice(a, b) + "this.api = { usesIkanCumiBait, readNumpangState };", ctx);
    const { usesIkanCumiBait, readNumpangState } = ctx.api;
    assert.equal(usesIkanCumiBait(), true);
    assert.equal(usesIkanCumiBait("laut-lepas"), true);
    assert.equal(usesIkanCumiBait("cumi"), false);

    const el = (text, children = {}) => ({ textContent: text, querySelector: (sel) => children[sel] || null });
    const makeRoot = (map) => ({ querySelector: (sel) => map[sel] || null });

    const idle = readNumpangState(makeRoot({}));
    assert.equal(idle.aboard, false);
    assert.equal(idle.hasAjakan, false);
    assert.equal(idle.btnNaik, null);

    const btnNaik = { disabled: false };
    const invited = readNumpangState(makeRoot({
      '[data-testid="pancing-ajakan"]': el("x", {
        p: el(" Budi mengajakmu naik kapalnya"),
        '[data-testid="pancing-ajakan-naik"]': btnNaik
      })
    }));
    assert.equal(invited.hasAjakan, true);
    assert.equal(invited.pengajak, "Budi");
    assert.equal(invited.btnNaik, btnNaik);

    const aboard = readNumpangState(makeRoot({ '[data-testid="pancing-ikut"]': el(" Ikut kapal Budi") }));
    assert.equal(aboard.aboard, true);
    assert.equal(aboard.kaptenNama, "Budi");

    // Gate: tidak melempar dari perahu sendiri & autopilot dilewati saat Numpang
    assert.match(src, /4b-4\. Profil Numpang[\s\S]*?if \(!numpang\.aboard\) \{[\s\S]{0,1200}?if \(autoAcceptAjakan\(\)\) return;[\s\S]*?return;/);
    assert.match(src, /mancingConfig\.autoNavigasi && mancingConfig\.crewMode !== "numpang" && mancingConfig\.strategiUmpan !== "numpang"/);
    assert.match(src, /function autoAcceptAjakan\(\) \{\s*if \(mancingConfig\.crewMode !== "numpang"\) return false;[\s\S]*?naturalClick\(st\.btnNaik\)/);
  });

  await t.test("mancing.js uses compact 3-tab HUD, full Jual Semua (except Ternak), Just Go bait/cast options, and always-on Zero-Loss in Auto Gulung", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    assert.match(src, /selectiveRelease:\s*false\b/, "selectiveRelease must default to false");
    assert.match(src, /autoUmpan:\s*false\b/, "autoUmpan must default to false");
    assert.match(src, /autoUpgrade:\s*false\b/, "autoUpgrade must default to false");
    assert.match(src, /lootMode:\s*"jual-semua"/, "lootMode must always be jual-semua");
    assert.match(src, /zeroLossGuard:\s*true\b/, "zeroLossGuard must always be true internally");
    assert.match(src, /stopRule:\s*"all-full"/, "stopRule must default to all-full (40/40)");
    assert.match(src, /baseMinTension:\s*35\b/, "baseMinTension must default to 35 for long-hold hysteresis");
    assert.match(src, /reelMinRange:\s*\[29,\s*45\]/, "reelMinRange must be [29, 45]");
    assert.match(src, /reelMaxRange:\s*\[70,\s*85\]/, "reelMaxRange must be [70, 85]");
    assert.match(src, /SETTINGS_KEY\s*=\s*"ks_mancing_settings_v1"/, "HUD settings persistence key must exist");

    // Spending checkboxes must exist in HUD without `checked` attribute
    assert.match(src, /<input type="checkbox" id="ks-opt-auto-umpan"(?![^>]*\bchecked\b)/);
    assert.match(src, /<input type="checkbox" id="ks-opt-auto-upgrade"(?![^>]*\bchecked\b)/);

    // Hasil dropdowns and Zero-Loss checkbox must be removed from UI
    assert.doesNotMatch(src, /id="ks-opt-loot-mode"/, "Hasil dropdown must be removed");
    assert.doesNotMatch(src, /id="ks-opt-sell-threshold"/, "sellThreshold dropdown must be removed");
    assert.doesNotMatch(src, /id="ks-opt-zeroloss"/, "Zero-Loss checkbox must be removed (always active internally)");

    // Template section buttons + Just Go inline bait & Celup/Lempar options + 3-tab HUD switcher
    assert.match(src, /id="ks-tpl-just-go"/);
    assert.match(src, /id="ks-tpl-cumi"/);
    assert.match(src, /id="ks-tpl-ternak"/);
    assert.match(src, /id="ks-just-go-opts"/);
    assert.match(src, /id="ks-justgo-umpan"/);
    assert.match(src, /id="ks-justgo-mode-celup"/);
    assert.match(src, /id="ks-justgo-mode-lempar"/);
    assert.match(src, /VALID_STRATEGIES\s*=\s*new Set\(\["",\s*"just-go",\s*"cumi",\s*"ternak-ikan",\s*"laut-lepas",\s*"numpang"\]\)/);
    assert.doesNotMatch(src, /id="ks-tpl-numpang"/, "Numpang is chosen via Mode Kapal, not the template grid");
    // Tombol Pilot/Numpang lama diganti panel Lobby (lihat test-mancing-lobby.test.mjs)
    assert.doesNotMatch(src, /id="ks-crew-pilot"/);
    assert.match(src, /id="ks-crew-lobby-box"/);
    assert.match(src, /Plan Numpang \(Naik Bareng\)/);
    assert.match(src, /id="ks-tpl-laut-lepas"/);
    assert.match(src, /Plan Laut Lepas \(Endgame · \$\{getDesiredRodCount\(\)\} joran\)/);
    assert.match(src, /VALID_TABS\s*=\s*new Set\(\["main",\s*"lobby",\s*"ikan",\s*"history",\s*"settings"\]\)/);
    assert.match(src, /Plan Gas Aja/);
    assert.match(src, />Ringkasan<\/button>/);
    assert.match(src, />Gas Aja<\/button>/);
    assert.match(src, /2\. Ke &gt;30m \(5\/5\)/);
    assert.match(src, /#2dd4bf/, "HUD must use Slate Carbon + Seafoam Mint colorway");
    assert.match(src, /id="ks-tab-main"/);
    assert.match(src, /id="ks-tab-ikan"/);
    assert.match(src, /id="ks-tab-history"/);
    assert.match(src, /id="ks-tab-settings"/);
    assert.match(src, /id="ks-mancing-reel-bars"/);
    assert.match(src, /id="ks-mancing-ramai-spots"/, "Sonar card must show live Ramai spots depth list");
    assert.doesNotMatch(src, /id="ks-mancing-target-info"/, "Redundant Target Joran line must be removed from Sonar card");
    assert.match(src, /function getReachableRamaiSpots\(/);
    assert.match(src, /function renderSonarRamaiSpots\(/);
    assert.match(src, /<select id="ks-opt-stop-rule"/);
    assert.match(src, /<option value="all-full" selected>/);

    // Exact 7 core checkboxes kept + Zero-Loss combined into Auto Gulung description
    const keptCoreIds = [
      'id="ks-opt-natural"',
      'id="ks-opt-simpan"',
      'id="ks-opt-celup"',
      'id="ks-opt-auto-navigasi"',
      'id="ks-opt-sentak"',
      'id="ks-opt-jual-penuh"',
      'id="ks-opt-gulung"'
    ];
    for (const idToken of keptCoreIds) {
      assert.ok(src.includes(idToken), `Core checkbox ${idToken} must exist in Settings`);
    }
    assert.match(src, /Zero-Loss aktif permanen[\s\S]*?id="ks-opt-gulung"/, "Zero-Loss description must be combined into Auto Gulung");

    // Always save to umpan if option is available, otherwise sell (and default max sell is 30 -> 50 total)
    assert.match(src, /jualMaks:\s*30\b/, "default jualMaks must be 30");
    assert.match(src, /Jual \+ Tas Penuh \(50\/50\)/, "all-full default label must reflect 30 sell + 20 bag = 50/50");
    assert.match(src, /Jatah Jual Habis \(30\/30\)/, "sell-full default label must reflect 30/30");
    assert.match(src, /if \(config\.autoUmpanIkan !== false && !isTrash && availableButtons\.umpanIkan\) \{\s*return "JADIKAN_UMPAN";\s*\}/);
    assert.match(src, /id="ks-opt-sell-method"/);
    assert.match(src, /id="ks-opt-sell-min-price"/);
    assert.match(src, /Metode Jual/);

    // 1-Joran Hemat is always ON internally and hidden from HUD
    assert.match(src, /singleRodProfit:\s*true\b/);
    assert.doesNotMatch(src, /id="ks-opt-single-rod"/, "1-Joran Hemat checkbox should be hidden since it is always ON");

    // Full daily history without 8-item cap
    assert.doesNotMatch(src, /history\.slice\(0,\s*8\)/, "daily history must not be capped to 8 items");
    assert.doesNotMatch(src, /history\.length\s*>\s*8/, "daily history must keep all of today's entries");

    // Compact tabbed HUD layout order: Pinned Hero (Status + Start) -> 3 Tabs -> Main (Dashboard/Count -> Templates -> Sonar) -> Riwayat -> Settings
    const statusIdx = src.indexOf('id="ks-mancing-status"');
    const startIdx = src.indexOf('id="ks-mancing-start-btn"');
    const tabsIdx = src.indexOf('id="ks-tab-main"');
    const countIdx = src.indexOf('id="ks-mancing-count"');
    const tplIdx = src.indexOf('id="ks-tpl-cumi"');
    const sonarIdx = src.indexOf('id="ks-mancing-sonar-info"');
    const histPanelIdx = src.indexOf('id="ks-panel-history"');
    const settingsPanelIdx = src.indexOf('id="ks-panel-settings"');
    assert.ok(
      statusIdx > 0 &&
        startIdx > statusIdx &&
        tabsIdx > startIdx &&
        countIdx > tabsIdx &&
        tplIdx > countIdx &&
        sonarIdx > tplIdx &&
        histPanelIdx > sonarIdx &&
        settingsPanelIdx > histPanelIdx,
      "HUD order must be Pinned Hero (Status -> Start) -> Tabs -> Main Panel (Dashboard -> Templates -> Sonar) -> History Panel -> Settings Panel"
    );

    // Hari Ini catch counter shows clean catch count without "-X rugi" suffix
    assert.doesNotMatch(src, /mancingStats\.losses\} rugi/, "Hari Ini counter must not display rugi suffix");

    // Live-bug regression checks:
    assert.match(src, /hasilCard\.dataset\?\.ksHandled === "1"/, "handleCatch must guard against re-handling same DOM card");
    assert.match(src, /releaseLootLockWhenCardCloses/, "lootPending must wait for hasilCard dismissal");
    assert.match(src, /lastLootClosedTime\s*=\s*performance\.now\(\)/, "loot dismissal must arm post-loot cast cooldown");
    assert.match(src, /liveShipData\.hasIkanAnim/, "scheduleNaturalCelup must respect ongoing fish-exit animation");
    assert.match(src, /ks_mancing_recover_cast/, "stuck cast button watchdog must auto-recover without F5");
    assert.match(src, /lastApiCastBait\s*=\s*\{\s*baitType:\s*norm/, "cast_started must record lastApiCastBait without phantom Dimakan");
    assert.match(src, /endedCast\.seenInWater/, "phase-transition fallback must require seenInWater");
    assert.match(src, /curFase === "tunggu"/, "450ms fallback must abort if DOM is currently in active cast phase");
  });

  await t.test("Phase 2 2-option Hasil modes (Hybrid & Jual Semua) with bait-fish priority and configurable sellThreshold", () => {
    function decideLoot({
      isTrash = false,
      isSmallFish = false,
      hasUmpanIkanBtn = true,
      isBigClass = false,
      sellPrice,
      baitCost,
      sisaJual = 20,
      sisaTas = 20,
      lootMode = "hybrid",
      sellThreshold = 1.00
    }) {
      if (isTrash) return "BUANG";
      if (isSmallFish && hasUmpanIkanBtn) return "JADIKAN_UMPAN";

      const isHighValue = sellPrice >= sellThreshold || (sellThreshold <= 1.00 && isBigClass);
      if (lootMode === "jual-semua") {
        if (sellPrice > baitCost && sisaJual > 0) return "JUAL";
        if (sisaTas > 0) return "SIMPAN";
        if (sisaJual > 0) return "JUAL_TAS_PENUH";
      } else {
        if (isHighValue && sisaJual > 0) return "JUAL";
        if (sisaTas > 0) return "SIMPAN";
        if (sisaJual > 0) return "JUAL_TAS_PENUH";
      }
      return "MAKAN";
    }

    // 1. Jual Semua: sells any fish worth > baitCost, EXCEPT small fish that can be used as bait!
    assert.equal(decideLoot({ lootMode: "jual-semua", isSmallFish: true, hasUmpanIkanBtn: true, sellPrice: 0.43, baitCost: 0.20 }), "JADIKAN_UMPAN");
    assert.equal(decideLoot({ lootMode: "jual-semua", sellPrice: 0.81, baitCost: 0.50 }), "JUAL");
    assert.equal(decideLoot({ lootMode: "jual-semua", sellPrice: 0.45, baitCost: 0.50 }), "SIMPAN");
    assert.equal(decideLoot({ lootMode: "jual-semua", sellPrice: 0.81, baitCost: 0.50, sisaJual: 0, sisaTas: 10 }), "SIMPAN");

    // 2. Hybrid (default): sells >= sellThreshold, saves < sellThreshold, never releases
    assert.equal(decideLoot({ lootMode: "hybrid", sellThreshold: 1.00, sellPrice: 0.85, baitCost: 0.50 }), "SIMPAN");
    assert.equal(decideLoot({ lootMode: "hybrid", sellThreshold: 1.40, sellPrice: 1.25, isBigClass: true, baitCost: 0.50 }), "SIMPAN");
    assert.equal(decideLoot({ lootMode: "hybrid", sellThreshold: 1.40, sellPrice: 1.45, isBigClass: true, baitCost: 0.50 }), "JUAL");
    assert.equal(decideLoot({ lootMode: "hybrid", sellThreshold: 1.00, sellPrice: 0.85, baitCost: 0.50, sisaTas: 0, sisaJual: 5 }), "JUAL_TAS_PENUH");
  });

  await t.test("Phase 2 configurable Stop Rules (all-full, sell-full, bait-empty) and legacy settings migration", () => {
    function evaluateStopRule(stopRule, profile) {
      if (!profile || !profile.loaded) return null;
      const sisaJual = Math.max(0, profile.jualMaks - profile.jualHariIni);
      const sisaTas = Math.max(0, profile.tasMaks - profile.tasIkan);
      if (stopRule === "sell-full" && sisaJual === 0) return "STOP_SELL_FULL";
      if (stopRule === "all-full" && sisaJual === 0 && sisaTas === 0) return "STOP_ALL_FULL";
      return null;
    }

    assert.equal(evaluateStopRule("all-full", { loaded: true, jualHariIni: 20, jualMaks: 20, tasIkan: 5, tasMaks: 20 }), null);
    assert.equal(evaluateStopRule("all-full", { loaded: true, jualHariIni: 20, jualMaks: 20, tasIkan: 20, tasMaks: 20 }), "STOP_ALL_FULL");
    assert.equal(evaluateStopRule("sell-full", { loaded: true, jualHariIni: 20, jualMaks: 20, tasIkan: 5, tasMaks: 20 }), "STOP_SELL_FULL");
    assert.equal(evaluateStopRule("bait-empty", { loaded: true, jualHariIni: 20, jualMaks: 20, tasIkan: 20, tasMaks: 20 }), null);

    // Settings migration & sanitization: legacy cashflow -> jual-semua, quota-saver/whale -> hybrid
    function normalizeSavedLootMode(raw) {
      if (raw === "jual-semua" || raw === "cashflow") return "jual-semua";
      if (raw === "hybrid" || raw === "quota-saver" || raw === "whale") return "hybrid";
      return null;
    }
    assert.equal(normalizeSavedLootMode("cashflow"), "jual-semua");
    assert.equal(normalizeSavedLootMode("jual-semua"), "jual-semua");
    assert.equal(normalizeSavedLootMode("quota-saver"), "hybrid");
    assert.equal(normalizeSavedLootMode("whale"), "hybrid");
    assert.equal(normalizeSavedLootMode("invalid-mode"), null);
  });

  await t.test("inject.js: passive /api/pancing fetch observer, hasSetInput, and analog setInput vs keys isolation", async () => {
    const listeners = {};
    const baitLostEvents = [];
    const mancingUpdates = [];
    const fetchHandlers = [];

    const win = {
      console: { log() {}, warn() {}, error() {} },
      performance: { now: () => 1000 },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener() {},
      dispatchEvent(ev) { for (const fn of (listeners[ev.type] || []).slice()) fn(ev); return true; },
      location: { href: "https://www.kampungsebelah.com/mancing" },
      document: { hidden: false, visibilityState: "visible", hasFocus: () => true, addEventListener() {}, querySelector: () => null },
      fetch: (url, init) => {
        const next = fetchHandlers.shift();
        const payload = next ? next(url, init) : {};
        const makeRes = () => ({ ok: true, clone: () => makeRes(), json: () => Promise.resolve(payload) });
        return Promise.resolve(makeRes());
      }
    };
    win.window = win;
    win.globalThis = win;

    const ctx = vm.createContext(win);
    vm.runInContext(fs.readFileSync(path.join(extDir, "inject.js"), "utf-8"), ctx, { filename: "inject.js" });

    const castStartedEvents = [];
    win.addEventListener("ks_mancing_cast_started", (e) => castStartedEvents.push(e.detail));
    win.addEventListener("ks_mancing_bait_lost", (e) => baitLostEvents.push(e.detail));
    win.addEventListener("ks_mancing_data_update", (e) => mancingUpdates.push(e.detail));

    // 1. POST /api/pancing responses: remembers lempar bait ("cacing") for later cek/dimakan even when cek omits umpan
    fetchHandlers.push(
      () => ({ lemparan: { id: "L0", status: "TUNGGU" } }),
      () => ({ dimakan: "Umpan dimakan ikan kecil", lemparan: { id: "L0" } }),
      () => ({ hasil: "putus", lemparan: { id: "L2", umpan: "umpan-cumi" } }),
      () => ({ hasil: "dapat", ikan: { nama: "Kuwe" }, lemparan: { id: "L3", umpan: "umpan-cumi" } }),
      () => ({ ok: true })
    );

    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "lempar", umpan: "cacing" }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "cek", id: "L0" }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "tarik", id: "L2", berhasil: false }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "tarik", id: "L3", berhasil: true }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "batal", id: "L4" }) });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(castStartedEvents.length, 1);
    assert.equal(castStartedEvents[0].umpan, "cacing");
    assert.equal(castStartedEvents[0].kail, 1, "cast without kail field defaults to 1 rod");
    fetchHandlers.push(() => ({ lemparan: { id: "L9", status: "TUNGGU" } }));
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "lempar", umpan: "umpan-ikan", kail: 3 }) });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(castStartedEvents.at(-1).kail, 3, "multi-rod cast forwards kail count for bait accounting");
    castStartedEvents.pop();
    assert.equal(baitLostEvents.length, 3);
    assert.deepEqual(baitLostEvents.map((e) => e.reason), ["dimakan", "putus", "batal"]);
    assert.equal(baitLostEvents[0].umpan, "cacing", "dimakan must inherit actual cast bait (cacing), not fallback to cumi");
    assert.equal(baitLostEvents[1].umpan, "umpan-cumi");

    // 2. ks_mancing_steer with setInput clamps values and clears mInst.keys
    const setInputCalls = [];
    const keysWithSetInput = new Set(["w", "a", "d"]);
    win.__KS_MANCING_INSTANCE = {
      setInput: (v) => setInputCalls.push({ gas: v.gas, belok: v.belok }),
      keys: keysWithSetInput
    };
    win.dispatchEvent(new win.CustomEvent("ks_mancing_steer", { detail: { gas: 1.5, belok: -1.8 } }));
    assert.deepEqual(setInputCalls, [{ gas: 1, belok: -1 }]);
    assert.equal(keysWithSetInput.size, 0, "keys must be cleared when analog setInput is used");

    // 3. ks_mancing_steer without setInput falls back to mInst.keys
    const keysFallback = new Set();
    win.__KS_MANCING_INSTANCE = { keys: keysFallback };
    win.dispatchEvent(new win.CustomEvent("ks_mancing_steer", { detail: { gas: 0.8, belok: 0.4 } }));
    assert.equal(keysFallback.has("w"), true);
    assert.equal(keysFallback.has("a"), true);
    assert.equal(keysFallback.has("d"), false);

    // 4. posisi() hook attaches __KS_MANCING_INSTANCE and reports hasSetInput (assigned property triggers Object.prototype.posisi setter)
    const shipObj = vm.runInContext(`(() => {
      const o = { perahu: true, titik: [], setInput() {} };
      o.posisi = function () { return { x: 10, z: -200, h: 3.14, laju: 2 }; };
      return o;
    })()`, ctx);
    shipObj.posisi();
    assert.equal(win.__KS_MANCING_INSTANCE, shipObj);
    assert.equal(mancingUpdates.at(-1).hasSetInput, true);
  });

  await t.test("inject.js: prevents buangIkan() mid-cast deadlock and auto-recovers throttled/clobbered lempar promises without F5", async () => {
    const listeners = {};
    const timers = [];
    const intervals = [];
    let nextTimerId = 1;

    const win = {
      console: { log() {}, warn() {}, error() {} },
      performance: { now: () => 5000 },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
      setTimeout: (fn, ms) => {
        const id = nextTimerId++;
        timers.push({ id, fn, ms, cleared: false });
        return id;
      },
      clearTimeout: (id) => {
        const t = timers.find((x) => x.id === id);
        if (t) t.cleared = true;
      },
      setInterval: (fn, ms) => {
        const id = nextTimerId++;
        intervals.push({ id, fn, ms });
        return id;
      },
      clearInterval: () => {},
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener() {},
      dispatchEvent(ev) { for (const fn of (listeners[ev.type] || []).slice()) fn(ev); return true; },
      location: { href: "https://www.kampungsebelah.com/mancing" },
      document: { hidden: false, visibilityState: "visible", hasFocus: () => true, addEventListener() {}, querySelector: () => null },
      fetch: () => Promise.resolve({ ok: true, clone: () => ({ json: () => Promise.resolve({}) }), json: () => Promise.resolve({}) })
    };
    win.window = win;
    win.globalThis = win;

    const ctx = vm.createContext(win);
    vm.runInContext(fs.readFileSync(path.join(extDir, "inject.js"), "utf-8"), ctx, { filename: "inject.js" });

    // Simulate KampungSebelah 3D Mancing scene with the exact buangIkan()/lempar() race bug
    const sceneInst = vm.runInContext(`(() => {
      let disposed = 0;
      let removed = 0;
      let selesaiGulungCalls = 0;
      const o = {
        perahu: true,
        fase: "jalan",
        titik: [],
        scene: { remove() { removed++; } },
        tali: { visible: false },
        pelampung: { visible: false, position: { x: 0, z: 0 } },
        kail: { mode: "lempar", x: 0, z: 0, t: 0, lama: 1.45, terbang: false, resolve: null },
        ikan: {
          akhir: { jenis: "makan", t: 0.5 },
          g: {
            traverse(cb) {
              cb({ geometry: { dispose() { disposed++; } }, material: { dispose() { disposed++; } } });
            }
          }
        },
        selesaiGulung() {
          selesaiGulungCalls++;
          this.tali.visible = false;
          this.pelampung.visible = false;
          this.fase = "jalan";
        },
        buangIkan() {
          if (this.ikan) {
            this.scene.remove(this.ikan.g);
            this.ikan.g.traverse((n) => { n.geometry.dispose(); n.material.dispose(); });
            this.ikan = null;
            this.tali.visible = false;
            this.selesaiGulung();
          }
        },
        lempar(mode, target) {
          this.fase = "lempar";
          this.kail.mode = mode;
          this.kail.x = target.x;
          this.kail.z = target.z;
          this.kail.t = 0;
          this.kail.lama = mode === "celup" ? 1.4 : 1.45;
          this.kail.terbang = true;
          this.tali.visible = true;
          this.pelampung.visible = false;
          return new Promise((r) => { this.kail.resolve = r; });
        },
        getMetrics: () => ({ disposed, removed, selesaiGulungCalls })
      };
      o.posisi = function () { return { x: -10, z: -120, h: 3.14, laju: 0 }; };
      return o;
    })()`, ctx);

    // Hooking via posisi() patches lempar() and buangIkan() immediately
    sceneInst.posisi();
    assert.equal(sceneInst.__ks_cast_guard_patched, true);

    // 1. Casting while old fish exit animation (this.ikan) is still running flushes old fish BEFORE cast starts
    const p1 = sceneInst.lempar("lempar", { x: -12, z: -125 });
    assert.equal(sceneInst.ikan, null, "old fish must be cleared before cast starts");
    assert.equal(sceneInst.tali.visible, true, "tali must remain visible for the new cast");
    assert.equal(sceneInst.kail.terbang, true);
    assert.equal(sceneInst.getMetrics().selesaiGulungCalls, 1, "selesaiGulung ran before new cast, not mid-cast");

    // 2. If buangIkan() is ever invoked mid-cast anyway, it removes fish WITHOUT killing tali.visible or calling selesaiGulung()
    sceneInst.ikan = { g: { traverse() {} } };
    sceneInst.buangIkan();
    assert.equal(sceneInst.ikan, null);
    assert.equal(sceneInst.tali.visible, true, "mid-cast buangIkan must NOT hide tali.visible");
    assert.equal(sceneInst.fase, "lempar", "mid-cast buangIkan must NOT reset fase to jalan");
    assert.equal(sceneInst.getMetrics().selesaiGulungCalls, 1, "mid-cast buangIkan must NOT call selesaiGulung");

    // 3. If rAF is paused (unfocused Chrome), the fallback timer resolves await l.lempar() cleanly
    const activeFallback = timers.find((t) => !t.cleared && t.ms >= 3200);
    assert.ok(activeFallback, "lempar must arm an unfocused-rAF fallback timer");
    activeFallback.fn();
    const resolved1 = await p1;
    assert.equal(resolved1.x, -12);
    assert.equal(resolved1.z, -125);
    assert.equal(sceneInst.fase, "tunggu");
    assert.equal(sceneInst.kail.terbang, false);
    assert.equal(sceneInst.kail.resolve, null);
    assert.equal(sceneInst.pelampung.visible, true);

    // 4. Explicit ks_mancing_recover_cast event recovers an already-clobbered cast promise without F5
    const p2 = sceneInst.lempar("celup", { x: 5, z: -300 });
    sceneInst.tali.visible = false;
    sceneInst.fase = "jalan";
    win.dispatchEvent(new win.CustomEvent("ks_mancing_recover_cast"));
    const resolved2 = await p2;
    assert.equal(resolved2.x, 5);
    assert.equal(resolved2.z, -300);
    assert.equal(sceneInst.fase, "tunggu");
    assert.equal(sceneInst.tali.visible, true);
    assert.equal(sceneInst.pelampung.visible, true);
  });

  await t.test("anti-Ikan Lepas hardening: clean Space reel (no setPointerCapture crash), safe Sentak, anti-slack/surge guards, and KOSONG/berhasil diagnostics", async () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    // 1. holdGulung() & releaseGulung() must NOT dispatch synthetic PointerEvent on pancing-gulung (avoids MAIN-world setPointerCapture NotFoundError)
    const holdBlock = mancingSrc.match(/function holdGulung\(\)[\s\S]*?function releaseGulung\(\)[\s\S]*?\n  \}/);
    assert.ok(holdBlock, "holdGulung/releaseGulung block must exist");
    const holdCodeOnly = holdBlock[0].replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(holdCodeOnly, /setPointerCapture/, "holdGulung must not try isolated-world setPointerCapture stub");
    assert.doesNotMatch(holdCodeOnly, /new PointerEvent/, "holdGulung/releaseGulung must use keyboard Space, not synthetic PointerEvent");
    assert.match(holdCodeOnly, /code:\s*"Space"/, "holdGulung/releaseGulung must dispatch Space keydown/keyup");

    // 2. scheduleNaturalSentak() must NOT fire keyup Space (which cancels reel hold after sambar -> tarik)
    const sentakBlock = mancingSrc.match(/function scheduleNaturalSentak\(\)[\s\S]*?\n  \}/);
    assert.ok(sentakBlock, "scheduleNaturalSentak block must exist");
    assert.doesNotMatch(sentakBlock[0], /code:\s*"Space"/, "scheduleNaturalSentak must never dispatch Space keydown/keyup");
    assert.match(sentakBlock[0], /code:\s*"Enter"/, "scheduleNaturalSentak fallback must use Enter");
    assert.match(sentakBlock[0], /getSentakRemainingSec/, "scheduleNaturalSentak must check remaining strike countdown for urgent strike");

    // 3. Tarik loop must include immediate red-zone protection (no 160ms delay), anti-slack floor (<=15%), and HUD focus blur
    assert.match(mancingSrc, /redGuardTriggered\s*=\s*mancingConfig\.zeroLossGuard\s*&&\s*\(isRed\s*\|\|\s*tension\s*>=\s*82\)/);
    assert.match(mancingSrc, /slackGuardTriggered\s*=\s*!isRed\s*&&\s*tension\s*<=\s*15/);
    assert.match(mancingSrc, /activeEl\.closest\("#ks-mancing-hud"\)/);

    // 4. inject.js classifies cek status=KOSONG as dimakan, cek status=LEPAS as lepas_cek, and passes berhasil + source on tarik
    const listeners = {};
    const baitLostEvents = [];
    const fetchHandlers = [
      () => ({ lemparan: { id: "K1", status: "TUNGGU" } }),
      () => ({ lemparan: { id: "K1", status: "KOSONG", sambar: null, ikan: null } }),
      () => ({ lemparan: { id: "K2", status: "LEPAS", sambar: null, ikan: null } }),
      () => ({ hasil: "lepas", lemparan: { id: "K3", umpan: "umpan-cacing" } }),
      () => ({ hasil: "lepas", lemparan: { id: "K4", umpan: "umpan-cacing" } })
    ];
    const win = {
      console: { log() {}, warn() {}, error() {} },
      performance: { now: () => 1000 },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener() {},
      dispatchEvent(ev) { for (const fn of (listeners[ev.type] || []).slice()) fn(ev); return true; },
      location: { href: "https://www.kampungsebelah.com/mancing" },
      document: { hidden: false, visibilityState: "visible", hasFocus: () => true, addEventListener() {}, querySelector: () => null },
      fetch: (url, init) => {
        const next = fetchHandlers.shift();
        const payload = next ? next(url, init) : {};
        const makeRes = () => ({ ok: true, clone: () => makeRes(), json: () => Promise.resolve(payload) });
        return Promise.resolve(makeRes());
      }
    };
    win.window = win;
    win.globalThis = win;
    const ctx = vm.createContext(win);
    vm.runInContext(fs.readFileSync(path.join(extDir, "inject.js"), "utf-8"), ctx, { filename: "inject.js" });
    win.addEventListener("ks_mancing_bait_lost", (e) => baitLostEvents.push(e.detail));

    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "lempar", umpan: "umpan-cacing" }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "cek", id: "K1" }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "cek", id: "K2" }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "tarik", id: "K3", berhasil: false }) });
    await win.fetch("/api/pancing", { method: "POST", body: JSON.stringify({ aksi: "tarik", id: "K4", berhasil: true }) });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(baitLostEvents.length, 4);
    assert.equal(baitLostEvents[0].reason, "dimakan");
    assert.equal(baitLostEvents[0].source, "cek");
    assert.equal(baitLostEvents[0].umpan, "umpan-cacing");
    assert.equal(baitLostEvents[1].reason, "lepas_cek");
    assert.equal(baitLostEvents[1].source, "cek");
    assert.equal(baitLostEvents[2].reason, "lepas");
    assert.equal(baitLostEvents[2].source, "tarik");
    assert.equal(baitLostEvents[2].berhasil, false);
    assert.equal(baitLostEvents[3].reason, "lepas");
    assert.equal(baitLostEvents[3].source, "tarik");
    assert.equal(baitLostEvents[3].berhasil, true);
  });

  await t.test("boundary avoidance & synthetic deep-water waypoint prevent 'Batas area mancing, putar balik ya'", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    // 1. Exact game map bounds constants must be present (x ∈ [-320, 320], z ∈ [-640 - lepasM, -14])
    assert.match(mancingSrc, /LAUT_BOUNDS\s*=\s*\{[\s\S]*x0:\s*-320[\s\S]*x1:\s*320[\s\S]*z0:\s*-640[\s\S]*z1:\s*-14/);
    assert.match(mancingSrc, /findSafeWaypointForDepth/);
    assert.match(mancingSrc, /clampPointToSafeBounds/);
    assert.match(mancingSrc, /readBoundaryToastState/);
    assert.match(mancingSrc, /headingOutward/);
    assert.match(mancingSrc, /Math\.max\(0,\s*-640\s*-\s*z\)\s*\*\s*0\.05/, "calcDepth must include offshore depth term");

    // 2. Simulate real rotation giliran 166283 (Perahu jukung lepasM=0, target ≥30m, 0 in-bay spots ≥30m)
    const LAUT = { x0: -320, x1: 320, z0: -640, z1: -14, margin: 18 };
    function calcDepth(x, z) {
      const n = Math.min(1, Math.max(0, (-z - 10) / 630));
      return Math.max(
        1.5,
        2 + n * n * 18 + 20 * n +
          Math.sin(0.021 * x + 1.3) * Math.cos(0.017 * z) * 3 * n +
          Math.max(0, -640 - z) * 0.05
      );
    }
    function findSafeWaypoint(target, shipX, lepasM = 0) {
      const safeX0 = LAUT.x0 + LAUT.margin;
      const safeX1 = LAUT.x1 - LAUT.margin;
      const safeZ0 = LAUT.z0 - lepasM + LAUT.margin;
      const safeZ1 = LAUT.z1 - LAUT.margin;
      const safeX = Math.max(safeX0 + 12, Math.min(safeX1 - 12, shipX));
      let bestZ = safeZ0;
      let bestErr = Infinity;
      for (let z = safeZ1; z >= safeZ0; z -= 5) {
        const d = calcDepth(safeX, z);
        const inRange = d >= (target.minDepth || 0) && (target.maxDepth == null || d <= target.maxDepth);
        const err = Math.abs(d - (target.optimalDepth || target.minDepth)) + (inRange ? 0 : 100);
        if (err < bestErr) {
          bestErr = err;
          bestZ = z;
        }
      }
      return { x: safeX, z: bestZ, depth: calcDepth(safeX, bestZ) };
    }

    // Even starting right next to the West wall (x = -318), synthetic deep waypoint stays strictly inside safe bounds and reaches ≥25m
    const wp = findSafeWaypoint({ minDepth: 25, optimalDepth: 28, maxDepth: null }, -318, 0);
    assert.ok(wp.x >= LAUT.x0 + 30 && wp.x <= LAUT.x1 - 30, `waypoint x=${wp.x} must stay well inside [-290, 290]`);
    assert.ok(wp.z >= LAUT.z0 + LAUT.margin && wp.z <= LAUT.z1 - LAUT.margin, `waypoint z=${wp.z} must stay inside bay bounds`);
    assert.ok(wp.depth >= 25, `waypoint depth=${wp.depth} must satisfy ≥25m target`);
    assert.match(mancingSrc, /minDepth:\s*25,\s*\n\s*optimalDepth:\s*hasOffshoreAccess\s*\?\s*35\s*:\s*28,\s*\n\s*allowCrowdStopAt:\s*25/, "deep bay target must use minDepth 25m");
  });

  await t.test("path-aware autopilot: speed-scaled lookahead, pier detour, and reverse steering compensation (gerakPerahu physics)", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    assert.match(mancingSrc, /PIER_OBSTACLE\s*=\s*\{[\s\S]*xMin:\s*-11[\s\S]*xMax:\s*11[\s\S]*zMin:\s*-58/);
    assert.match(mancingSrc, /function segmentIntersectsBox\(/);
    assert.match(mancingSrc, /function planPierSafeWaypoint\(/);
    assert.match(mancingSrc, /function predictPathOutOfBounds\(/);
    assert.match(mancingSrc, /reverseSteerSign\s*=\s*isReversing\s*\?\s*-1\s*:\s*1/);

    // Simulate exact gerakPerahu() physics on a max-speed boat (lajuKali = 2.0, top speed ~11.13 m/s)
    // heading straight toward West wall x = -320 from x = -280 at 10 m/s!
    const bounds = { x0: -320, x1: 320, z0: -640, z1: -14, safeX0: -302, safeX1: 302, safeZ0: -622, safeZ1: -32 };
    const PIER = { xMin: -11, xMax: 11, zMin: -58, zMax: -14, clearZ: -64 };

    function segmentIntersectsBox(x1, z1, x2, z2, box) {
      const dx = x2 - x1;
      const dz = z2 - z1;
      let tMin = 0, tMax = 1;
      if (Math.abs(dx) < 1e-6) { if (x1 < box.xMin || x1 > box.xMax) return false; }
      else {
        let tx1 = (box.xMin - x1) / dx, tx2 = (box.xMax - x1) / dx;
        if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
        tMin = Math.max(tMin, tx1); tMax = Math.min(tMax, tx2);
        if (tMin > tMax) return false;
      }
      if (Math.abs(dz) < 1e-6) { if (z1 < box.zMin || z1 > box.zMax) return false; }
      else {
        let tz1 = (box.zMin - z1) / dz, tz2 = (box.zMax - z1) / dz;
        if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
        tMin = Math.max(tMin, tz1); tMax = Math.min(tMax, tz2);
        if (tMin > tMax) return false;
      }
      return tMax >= 0 && tMin <= 1;
    }

    function predictPathOutOfBounds(shipX, shipZ, shipH, shipLaju, b) {
      const speed = Math.max(0, shipLaju);
      const lookaheadSec = Math.max(1.2, Math.min(3.0, 1.0 + speed * 0.22));
      const projSpeed = Math.max(speed, 1.4);
      const vx = Math.sin(shipH) * projSpeed;
      const vz = Math.cos(shipH) * projSpeed;
      for (let s = 1; s <= 6; s++) {
        const t = (lookaheadSec * s) / 6;
        const px = shipX + vx * t;
        const pz = shipZ + vz * t;
        if (px < b.safeX0) return { willExit: true, exitWall: "west", timeToExit: t };
        if (px > b.safeX1) return { willExit: true, exitWall: "east", timeToExit: t };
        if (pz < b.safeZ0) return { willExit: true, exitWall: "north", timeToExit: t };
        if (pz > b.safeZ1) return { willExit: true, exitWall: "south", timeToExit: t };
      }
      return { willExit: false, exitWall: "", timeToExit: Infinity };
    }

    // 1. Fast boat heading West at 10 m/s from x=-280 is detected BEFORE hitting safeX0 (-302) or wall (-320)
    const predWest = predictPathOutOfBounds(-280, -300, -Math.PI / 2, 10, bounds);
    assert.equal(predWest.willExit, true);
    assert.equal(predWest.exitWall, "west");

    // 2. Pier intersection check catches West->East crossing near shore (-25, -38) -> (25, -38)
    assert.equal(segmentIntersectsBox(-25, -38, 25, -38, PIER), true, "cross-pier path must be detected");
    assert.equal(segmentIntersectsBox(-25, -90, 25, -90, PIER), false, "deep open-water path must not trigger pier detour");

    // 3. Closed-loop physics simulation (gerakPerahu): fast boat (lajuKali=2.0, laju=10 m/s) heading straight at West wall (-320)
    //    must brake & turn toward target (0, -300) WITHOUT EVER hitting x <= -320!
    let x = -280, z = -300, h = -Math.PI / 2, laju = 10;
    const lajuKali = 2.0;
    const dt = 0.05;
    let hitWall = false;
    for (let step = 0; step < 200; step++) {
      const pred = predictPathOutOfBounds(x, z, h, laju, bounds);
      const nearWest = x <= bounds.x0 + 18 || pred.exitWall === "west";
      const steerX = nearWest ? Math.max(0, bounds.x0 + 38) : 0;
      const steerZ = -300;
      const targetH = Math.atan2(steerX - x, steerZ - z);
      let diff = (targetH - h + Math.PI) % (2 * Math.PI);
      if (diff < 0) diff += 2 * Math.PI;
      diff -= Math.PI;
      const absDiff = Math.abs(diff);
      const reverseSteerSign = laju < -0.1 ? -1 : 1;
      const headingOutward = nearWest && Math.sin(h) < -0.12;
      let belok = absDiff > 0.04 ? Math.max(-1, Math.min(1, diff / 0.45)) * reverseSteerSign : 0;
      let gas = 1.0;
      if ((pred.willExit && absDiff > 0.35) || (headingOutward && absDiff > 0.55)) {
        gas = laju > 0.4 ? -0.85 : 0;
        belok = (diff >= 0 ? 1 : -1) * reverseSteerSign;
      } else if (absDiff > 1.05) {
        gas = laju > 2.2 ? -0.35 : 0.15;
      }
      // Exact gerakPerahu physics
      const s = (gas > 0 ? 2.4 * gas : 3.2 * gas) * lajuKali;
      laju += s * dt;
      laju -= laju * (0.32 + (0.02 * Math.abs(laju)) / lajuKali) * dt;
      laju = Math.min(7.5 * lajuKali, Math.max(-2.2, laju));
      h += 0.7 * belok * dt * Math.min(1, Math.max(0.3, Math.abs(laju) / 2.5)) * (laju < -0.1 ? -1 : 1);
      x += Math.sin(h) * laju * dt;
      z += Math.cos(h) * laju * dt;
      if (x <= bounds.x0) { hitWall = true; break; }
    }
    assert.equal(hitWall, false, `max-speed boat must brake & turn away before x=-320 (final x=${x.toFixed(1)})`);
    assert.ok(x > bounds.x0 + 10, `boat must stay safely inside West wall (x=${x.toFixed(1)})`);
  });

  await t.test("autopilot strictly prioritizes 30m+ Ramai over <30m spots and does not stop early en route", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    assert.match(mancingSrc, /const isDeep30 = maxDepth === null && d >= Math\.max\(30, minDepth\);/);
    assert.match(mancingSrc, /\(isDeep30 && isFiveBar\)\s*\?\s*6\s*:\s*\(isDeep30 && isRamai\)\s*\?\s*5/);
    assert.match(mancingSrc, /const wantsDeep30Target = Boolean\(/);
    assert.match(mancingSrc, /const deepArrivalDepth = Math\.max\(30, target\.minDepth \|\| 0\);/);
    assert.match(mancingSrc, /const arrivalDepthOk = wantsDeep30Target \? sonar\.depth >= deepArrivalDepth : inDepthRange;/);

    // Verify 34m Ramai (kaya 0.60, tier 5) strictly outranks 26m 5/5 (kaya 0.95, tier 4)
    const RAMAI_MIN_KAYA = 0.45;
    const FIVE_BAR_MIN_KAYA = 0.78;
    function scoreSpot(d, kaya, dist = 100, minDepth = 25, maxDepth = null) {
      const meetsDepth = d >= minDepth && (maxDepth === null || d <= maxDepth);
      const isRamai = kaya >= RAMAI_MIN_KAYA;
      const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA;
      const isDeep30 = maxDepth === null && d >= 30;
      const tier = (isDeep30 && isFiveBar) ? 6 : (isDeep30 && isRamai) ? 5 : (meetsDepth && isFiveBar) ? 4 : (meetsDepth && isRamai) ? 3 : meetsDepth ? 2 : isRamai ? 1 : 0;
      const depthBonus = d >= 34 ? 140 : d >= 30 ? 120 : d >= 24 ? 80 : d >= 15 ? 40 : d;
      return tier * 1000 + kaya * 600 + depthBonus - dist * 0.08;
    }

    const spot34Ramai = scoreSpot(34, 0.60, 220);
    const spot26FiveBar = scoreSpot(26, 0.95, 40);
    const spot35FiveBar = scoreSpot(35, 0.85, 250);
    assert.ok(spot34Ramai > spot26FiveBar, "34m Ramai must always beat 26m 5/5");
    assert.ok(spot35FiveBar > spot34Ramai, "35m 5/5 must beat 34m non-5/5 Ramai");
    // Real rame consistency: a 34m spot with kaya=0.42 has rame = 0.455 + 0.42 = 0.875 (5/5 Ramai!) and MUST beat 24m (kaya=0.80)
    assert.match(mancingSrc, /const ev = calcSpotRameAt\(s\.x,\s*s\.z,\s*spots\);/);
    assert.match(mancingSrc, /const isRamai = kaya >= RAMAI_MIN_KAYA \|\| rame >= 0\.65;/);
    assert.match(mancingSrc, /const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA \|\| rame >= 0\.85;/);
    // Progress-based nav watchdog must NOT cut off a 100s jukung trip to 34m at 60s
    assert.match(mancingSrc, /nowNav - navStartTime > 180000/);
    assert.match(mancingSrc, /nowNav - navLastProgressTime > 25000/);
    // Shallow mode (maxDepth=10) does NOT trigger isDeep30
    const shallow5FiveBar = scoreSpot(5, 0.90, 20, 2, 10);
    const deep35InShallowMode = scoreSpot(35, 0.95, 200, 2, 10);
    assert.ok(shallow5FiveBar > deep35InShallowMode, "shallow mode must stay in 2-10m");
  });

  await t.test("randomized in-spot positioning & player-avoidance shift stays 5/5 Ramai and ≥30m", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const injectSrc = fs.readFileSync(path.join(extDir, "inject.js"), "utf-8");

    assert.match(injectSrc, /function extractOtherMancingBoats\(/, "inject.js must extract nearby player boats");
    assert.match(injectSrc, /others:\s*extractOtherMancingBoats\(/, "inject.js must broadcast others[] in ks_mancing_data_update");
    assert.match(mancingSrc, /function calcSpotRameAt\(/);
    assert.match(mancingSrc, /function getNearestOtherBoatDist\(/);
    assert.match(mancingSrc, /function pickOffsetPointInSpot\(/);
    assert.match(mancingSrc, /PLAYER_CROWD_DIST\s*=\s*9/);
    assert.match(mancingSrc, /Geser Sedikit \(Ada Pemain\)/);

    // Behavioral check: when another player sits at dead center of a 35m 5/5 spot (0, -580, r=35, kaya=0.88),
    // candidate selection shifts away from the player (>= 10m away) while preserving depth >= 30m and 5/5 Ramai (>= 0.85)!
    function calcDepth(x, z) {
      const n = Math.min(1, Math.max(0, (-z - 10) / 630));
      return Math.max(1.5, 2 + n * n * 18 + 20 * n + Math.sin(0.021 * x + 1.3) * Math.cos(0.017 * z) * 3 * n + Math.max(0, -640 - z) * 0.05);
    }
    const spot = { x: 0, z: -580, r: 35, kaya: 0.88 };
    const others = [{ x: 0, z: -580 }];
    let picked = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const px = spot.x + Math.cos(angle) * spot.r * 0.45;
      const pz = spot.z + Math.sin(angle) * spot.r * 0.45;
      const d = calcDepth(px, pz);
      const ratio = Math.hypot(px - spot.x, pz - spot.z) / spot.r;
      const rame = Math.min(1, 0.35 * (0.7 + 0.6 * Math.min(1, d / 30)) + spot.kaya * (1 - ratio * ratio));
      if (d < 30 || rame < 0.85) continue;
      const pDist = Math.hypot(px - others[0].x, pz - others[0].z);
      const score = (pDist < 9 ? -500 : 0) + Math.min(28, pDist) * 6 + rame * 120;
      if (score > bestScore) { bestScore = score; picked = { x: px, z: pz, d, rame, pDist }; }
    }
    assert.ok(picked, "must find a valid 5/5 Ramai offset point away from player");
    assert.ok(picked.pDist >= 14, `shifted point must keep spacing from other player (dist=${picked.pDist.toFixed(1)}m)`);
    assert.ok(picked.d >= 30, `shifted point must stay ≥30m (depth=${picked.d.toFixed(1)}m)`);
    assert.ok(picked.rame >= 0.85, `shifted point must stay 5/5 Ramai (rame=${picked.rame.toFixed(2)})`);
  });

  await t.test("riwayat timestamps (catch clock + menunggu minutes), average fishing time, and autopilot live target info", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    // Verify revamped HUD elements for avg time, compact no-icon history rows, and resizable handles
    assert.match(mancingSrc, /id="ks-main-avg-time"/);
    assert.match(mancingSrc, /id="ks-hist-avg-time"/);
    assert.match(mancingSrc, /id="ks-hist-avg-wait"/);
    assert.match(mancingSrc, /class="ks-hist-head"/);
    assert.match(mancingSrc, /class="ks-h-time"/);
    assert.match(mancingSrc, /class="ks-h-wait"/);
    assert.match(mancingSrc, /class="ks-h-bait"/);
    assert.match(mancingSrc, /function makeResizable\(/);
    assert.match(mancingSrc, /data-ks-resize="se"/);
    assert.match(mancingSrc, /caughtAt:\s*timing\.caughtAt/);
    assert.match(mancingSrc, /waitMs:\s*timing\.waitMs/);
    assert.match(mancingSrc, /durationMs:\s*timing\.durationMs/);

    // Extract and execute the actual pure helper functions from mancing.js in a sandbox
    const fnStart = mancingSrc.indexOf("  function formatCatchClock(");
    const fnEnd = mancingSrc.indexOf("  function loadDailyMancingStats(");
    assert.ok(fnStart > 0 && fnEnd > fnStart, "timing and autopilot helpers must exist in mancing.js");

    const sandbox = {
      activeCastState: null,
      mancingStats: { history: [] },
      Date,
      Math,
      Number,
      String,
      Array
    };
    vm.runInNewContext(mancingSrc.slice(fnStart, fnEnd), sandbox);

    // 1. Catch clock (WIB UTC+7), MM:SS wait formatting, and compact 1-line history row format
    const sampleTs = Date.UTC(2026, 10, 29, 8, 24, 9); // 15:24:09 WIB
    assert.equal(sandbox.formatCatchClock(sampleTs), "15:24");
    assert.equal(sandbox.formatCatchClockFull(sampleTs), "15:24:09 WIB");
    assert.equal(sandbox.formatWaitMinutes(135000), "2.3 mnt");
    assert.equal(sandbox.formatWaitMinutes(45000), "0.8 mnt");
    assert.equal(sandbox.formatWaitMmSs(120000), "02:00");
    assert.equal(sandbox.formatWaitMmSs(45000), "00:45");
    assert.equal(sandbox.formatWaitMmSs(null), "--:--");
    assert.equal(sandbox.formatDurationCompact(135000), "2m 15d");
    assert.equal(sandbox.formatDurationCompact(45000), "45d");

    const ts1736 = Date.UTC(2026, 10, 29, 10, 36, 0); // 17:36 WIB
    const lossRow = sandbox.formatHistoryRowData({
      name: "Umpan Dimakan",
      bait: "Cacing",
      weight: "Cacing",
      sellPrice: 0,
      profit: -0.2,
      action: "Dimakan",
      isLoss: true,
      caughtAt: ts1736,
      waitMs: 120000
    });
    assert.equal(lossRow.lineText, "17:36 | 02:00 | Cacing | Umpan Dimakan | - | 0.00 | -0.20 | Dimakan");
    assert.equal(lossRow.nameText, "Umpan Dimakan");
    assert.equal(lossRow.weightText, "-");

    const simpanRow = sandbox.formatHistoryRowData({
      name: "Tongkol",
      bait: "Cumi",
      weight: "2,5 kg",
      sellPrice: 1.35,
      profit: 0,
      action: "Simpan",
      isLoss: false,
      caughtAt: ts1736,
      waitMs: 95000
    });
    assert.equal(simpanRow.lineText, "17:36 | 01:35 | Cumi | Tongkol | 2,5 kg | 1.35 | 0.00 | Simpan");
    assert.equal(simpanRow.nameText, "Tongkol");
    assert.equal(simpanRow.weightText, "2,5 kg");
    assert.match(mancingSrc, /<th class="ks-h-weight">Berat<\/th>/);
    assert.match(mancingSrc, /class="ks-hist-scroll ks-scroll"/);
    assert.match(mancingSrc, /<table class="ks-hist-table">/);
    assert.match(mancingSrc, /width:\s*max-content/);
    assert.match(mancingSrc, /id="ks-mancing-lastone-btn"/);
    assert.match(mancingSrc, /id="ks-plan-change-alert"/);
    assert.match(mancingSrc, /mainAvgEl\.textContent\s*=\s*avgWaitMmSs/);
    assert.match(mancingSrc, /histAvgEl\.textContent\s*=\s*avgWaitMmSs/);

    // Plan change alert describes template/bait switches and warns when target bait stock is 0
    const alertNormal = sandbox.describePendingPlanChange(
      { type: "template", value: "cumi" },
      { strategiUmpan: "just-go", justGoUmpan: "umpan-udang", autoUmpan: false },
      5
    );
    assert.equal(alertNormal.baitEmptyRisk, false);
    assert.match(alertNormal.detail, /Template Cumi/);

    const alertEmptyBait = sandbox.describePendingPlanChange(
      { type: "bait", value: "umpan-cumi" },
      { strategiUmpan: "just-go", justGoUmpan: "umpan-udang", autoUmpan: false },
      0
    );
    assert.equal(alertEmptyBait.baitEmptyRisk, true);
    assert.match(alertEmptyBait.detail, /stok Cumi 0/i);

    // Distinct action colors for Simpan, Jual, Umpan, Dimakan + Durasi header
    const actionColors = new Set([
      sandbox.getHistoryActionColor("Simpan", false),
      sandbox.getHistoryActionColor("Jual", false),
      sandbox.getHistoryActionColor("Umpan", false),
      sandbox.getHistoryActionColor("Dimakan", true)
    ]);
    assert.equal(actionColors.size, 4, "Simpan, Jual, Umpan, and Dimakan must each have a distinct color");
    assert.match(mancingSrc, /<th class="ks-h-wait">Durasi<\/th>/);

    // 2. Cast timing extraction (start -> bite -> catch)
    const castStart = sampleTs - 150000; // 2.5 min before catch
    const biteAt = sampleTs - 20000;     // waited 130s (2.2 mnt), reeled 20s
    const timing = sandbox.extractCastTiming(
      { startedAt: castStart, biteAt, finishedAt: sampleTs },
      sampleTs
    );
    assert.equal(timing.caughtAt, sampleTs);
    assert.equal(timing.waitMs, 130000);
    assert.equal(timing.durationMs, 150000);

    // Legacy / unknown cast start degrades gracefully
    const unknownTiming = sandbox.extractCastTiming(null, sampleTs);
    assert.equal(unknownTiming.caughtAt, sampleTs);
    assert.equal(unknownTiming.waitMs, null);
    assert.equal(unknownTiming.durationMs, null);

    // 3. Average time spent mancing ignores legacy untimed entries
    const timeStats = sandbox.computeMancingTimeStats([
      { name: "Kuwe GT", caughtAt: sampleTs, waitMs: 120000, durationMs: 150000 },
      { name: "Barakuda", caughtAt: sampleTs + 200000, waitMs: 60000, durationMs: 90000 },
      { name: "Legacy Fish" }
    ]);
    assert.equal(timeStats.sampleCount, 2);
    assert.equal(timeStats.waitSampleCount, 2);
    assert.equal(timeStats.avgDurationMs, 120000); // 2.0 mnt average
    assert.equal(timeStats.avgWaitMs, 90000);      // 1.5 mnt average wait
    assert.equal(timeStats.totalDurationMs, 240000);
    assert.equal(sandbox.formatWaitMinutes(timeStats.avgDurationMs), "2.0 mnt");

    // Verify no thick left accent border and Simpan entries zero out profit
    assert.doesNotMatch(mancingSrc, /border-left:\s*[2-9]px/, "HUD cards and history rows must not use thick left accent borders");
    assert.match(mancingSrc, /actionType === "simpan"[\s\S]*?latest\.profit = 0;/, "Simpan action must set profit to 0 instead of counting as positive profit");
    assert.match(mancingSrc, /entry\.action === "Simpan"[\s\S]*?entry\.profit = 0;/, "loadDailyMancingStats must migrate existing Simpan entries to profit 0");

    // 4. Autopilot live info shows target depth + crowd + bars AND keeps "Xm to go"
    const ap = sandbox.formatAutopilotLiveStatus(
      { depth: 36.2, isRamai: true, isFiveBar: true, bars: 5, rame: 0.94, kaya: 0.88 },
      235.4,
      12
    );
    assert.equal(ap.title, "🧭 Go to 36m Ramai 5/5");
    assert.equal(ap.detail, "235m to go · Arah 12°");

    const apDetour = sandbox.formatAutopilotLiveStatus(
      { depth: 34.8, isRamai: true, bars: 5, rame: 0.9 },
      180,
      25,
      { detouringPier: true }
    );
    assert.match(apDetour.title, /Go to 35m Ramai 5\/5/);
    assert.match(apDetour.detail, /^180m to go/);

    const apSynth = sandbox.formatAutopilotLiveStatus(
      { depth: 30, isSyntheticDepthPoint: true, isRamai: false, rame: 0.45 },
      92,
      4
    );
    assert.equal(apSynth.title, "🧭 Go to 30m Air Terbuka");
    assert.match(apSynth.detail, /^92m to go/);
  });

  await t.test("Metode Jual setting supports 'Jual semua' and 'Jual diatas X, sisanya simpan'", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const fnStart = mancingSrc.indexOf("  function decideSmartLootAction(");
    const fnEnd = mancingSrc.indexOf("  function evaluateStopRule(");
    assert.ok(fnStart > 0 && fnEnd > fnStart, "decideSmartLootAction must exist in mancing.js");

    const sandbox = {
      roundCoin: (v) => Math.round((Number(v) || 0) * 100) / 100,
      Number,
      Math
    };
    vm.runInNewContext(mancingSrc.slice(fnStart, fnEnd), sandbox);

    const buttons = { buang: false, umpanIkan: false, jual: true, simpan: true, makan: false, lepas: true };
    const baseCfg = {
      autoJualSampah: true,
      autoUmpanIkan: true,
      autoSimpan: true,
      autoJualTasPenuh: true,
      sellMethod: "above-min",
      sellMinPrice: 1.0
    };

    // With minPrice = 1.0: >= 1.00 (above 0.99) is sold; <= 0.99 is saved
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 1.0, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: baseCfg, availableButtons: buttons }),
      "JUAL"
    );
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 1.45, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: baseCfg, availableButtons: buttons }),
      "JUAL"
    );
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 0.99, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: baseCfg, availableButtons: buttons }),
      "SIMPAN"
    );
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 0.65, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: baseCfg, availableButtons: buttons }),
      "SIMPAN"
    );

    // If bag is full (sisaTas = 0) and autoJualTasPenuh is ON, cheap fish falls back to sell rather than wasting it
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 0.8, baitCost: 0.2, sisaJual: 10, sisaTas: 0, config: baseCfg, availableButtons: buttons }),
      "JUAL_TAS_PENUH"
    );

    // With sellMethod = "all", even 0.80 is sold directly
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 0.8, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: { ...baseCfg, sellMethod: "all" }, availableButtons: buttons }),
      "JUAL"
    );

    // Bait fish button still takes priority over sell/save
    assert.equal(
      sandbox.decideSmartLootAction({ isTrash: false, sellPrice: 0.4, baitCost: 0.2, sisaJual: 20, sisaTas: 10, config: baseCfg, availableButtons: { ...buttons, umpanIkan: true } }),
      "JADIKAN_UMPAN"
    );
  });

  await t.test("Ternak Agresif mode keeps bait fish and discards/releases everything else", () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const fnStart = mancingSrc.indexOf("  function decideSmartLootAction(");
    const fnEnd = mancingSrc.indexOf("  function evaluateStopRule(");
    assert.ok(fnStart > 0 && fnEnd > fnStart, "decideSmartLootAction must exist in mancing.js");

    const sandbox = {
      roundCoin: (v) => Math.round((Number(v) || 0) * 100) / 100,
      Number,
      Math
    };
    vm.runInNewContext(mancingSrc.slice(fnStart, fnEnd), sandbox);

    const agresifCfg = {
      strategiUmpan: "ternak-ikan",
      ternakMode: "agresif",
      autoJualSampah: true,
      autoUmpanIkan: true,
      autoSimpan: true,
      autoJualTasPenuh: true,
      sellMethod: "all",
      sellMinPrice: 1.0
    };

    // 1. Fish that can be converted to umpan-ikan -> JADIKAN_UMPAN
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.35,
        baitCost: 0.2,
        sisaJual: 20,
        sisaTas: 10,
        config: agresifCfg,
        availableButtons: { buang: false, umpanIkan: true, jual: true, simpan: true, makan: false, lepas: true }
      }),
      "JADIKAN_UMPAN"
    );

    // 2. Non-bait fish > baitCost with jual available -> JUAL (recovers Cacing cost so Ternak Agresif doesn't lose coins)
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 1.8,
        baitCost: 0.2,
        sisaJual: 20,
        sisaTas: 10,
        config: agresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: true, simpan: true, makan: false, lepas: true }
      }),
      "JUAL"
    );

    // 2b. Non-bait fish when jual quota is 0 but Tas has space -> SIMPAN
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.8,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 10,
        config: agresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: false, simpan: true, makan: false, lepas: true }
      }),
      "SIMPAN"
    );

    // 2c. Non-bait fish <= baitCost with Tas full -> LEPAS (don't waste sell quota on <= baitCost)
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.2,
        baitCost: 0.2,
        sisaJual: 20,
        sisaTas: 0,
        config: agresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: true, simpan: false, makan: false, lepas: true }
      }),
      "LEPAS"
    );

    // 2d. Non-bait fish when both jual & tas are 0 -> LEPAS (keeps farming bait fish without blocking)
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 1.8,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 0,
        config: agresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: false, simpan: false, makan: false, lepas: true }
      }),
      "LEPAS"
    );

    // 3. Card with explicit buang button & no jual/simpan -> BUANG
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.2,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 0,
        config: agresifCfg,
        availableButtons: { buang: true, umpanIkan: false, jual: false, simpan: false, makan: false, lepas: false }
      }),
      "BUANG"
    );

    // 4. Trash catch -> BUANG
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: true,
        sellPrice: 0,
        baitCost: 0.2,
        sisaJual: 20,
        sisaTas: 10,
        config: agresifCfg,
        availableButtons: { buang: true, umpanIkan: false, jual: false, simpan: false, makan: false, lepas: false }
      }),
      "BUANG"
    );

    // 5. Normal ternak mode still sells non-bait fish as usual
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 1.8,
        baitCost: 0.2,
        sisaJual: 20,
        sisaTas: 10,
        config: { ...agresifCfg, ternakMode: "normal" },
        availableButtons: { buang: false, umpanIkan: false, jual: true, simpan: true, makan: false, lepas: true }
      }),
      "JUAL"
    );

    // 6. UI controls & plan text exist in mancing.js
    assert.match(mancingSrc, /id="ks-ternak-opts"/);
    assert.match(mancingSrc, /id="ks-ternak-target"/);
    assert.match(mancingSrc, /id="ks-ternak-mode-normal"/);
    assert.match(mancingSrc, /id="ks-ternak-mode-agresif"/);
    assert.match(mancingSrc, /Plan Ternak Agresif/);
    assert.match(mancingSrc, /Umpan Ikan Tercapai!/);
    assert.match(mancingSrc, /function isTernakAgresifMode\(/);
    assert.match(mancingSrc, /lockAutoUmpan = input\.id === "ks-opt-auto-umpan" && isTernakAgresifMode\(\)/);

    // 7. getTernakBatchTarget respects configurable ternakTarget
    const batchStart = mancingSrc.indexOf("  function getTernakBatchTarget(");
    const batchEnd = mancingSrc.indexOf("  let activeCastState =", batchStart);
    assert.ok(batchStart > 0 && batchEnd > batchStart, "getTernakBatchTarget must exist in mancing.js");
    const batchSandbox = {
      mancingConfig: { ternakTarget: 12, stopRule: "all-full" },
      pancingProfile: { loaded: true, jualMaks: 30, jualHariIni: 10, tasMaks: 20, tasIkan: 5 },
      Number,
      Math
    };
    vm.runInNewContext(mancingSrc.slice(batchStart, batchEnd), batchSandbox);
    assert.equal(batchSandbox.getTernakBatchTarget(), 12);
    batchSandbox.mancingConfig.ternakTarget = 0; // 0 falls back to 5 for Normal batch
    assert.equal(batchSandbox.getTernakBatchTarget(), 5);
  });

  await t.test("Tab Ikan & Auto Pindah Kulkas UI, API payloads, price sorting, and selection", async () => {
    const mancingSrc = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    assert.match(mancingSrc, /id="ks-panel-ikan"/);
    assert.match(mancingSrc, /id="ks-tas-list"/);
    assert.match(mancingSrc, /id="ks-kulkas-list"/);
    assert.match(mancingSrc, /id="ks-tas-sell-sel"/);
    assert.match(mancingSrc, /id="ks-tas-sell-all"/);
    assert.match(mancingSrc, /id="ks-tas-eat-sel"/);
    assert.match(mancingSrc, /id="ks-tas-eat-all"/);
    assert.match(mancingSrc, /id="ks-tas-to-kulkas"/);
    assert.match(mancingSrc, /id="ks-kulkas-take-sel"/);
    assert.match(mancingSrc, /id="ks-kulkas-take-all"/);
    assert.match(mancingSrc, /id="ks-opt-auto-kulkas"/);
    assert.match(mancingSrc, /\/api\/rumah\/kulkas/);
    assert.match(mancingSrc, /aksi:\s*"masuk",\s*sumber:\s*"laut",\s*bahan:\s*"ikan"/);
    assert.match(mancingSrc, /aksi:\s*"habiskan",\s*id:\s*item\.lemparId,\s*pilihan/);
    assert.match(mancingSrc, /function getInventoryTasIkan\(/);
    assert.match(mancingSrc, /function extractApiError\(/);
    assert.match(mancingSrc, /\/api\/daily/);
    assert.match(mancingSrc, /autoPindahKulkas/);

    // Behavioral test: extract real kulkasState + helpers + fetchKulkasData + runTasBatchAction from mancing.js
    const startIdx = mancingSrc.indexOf("  const kulkasState = {");
    const endIdx = mancingSrc.indexOf("  async function runKulkasAction(", startIdx);
    assert.ok(startIdx > 0 && endIdx > startIdx, "kulkasState..runKulkasAction block must exist");

    let nowMs = 1000;
    const habiskanCalls = [];
    const fetchStub = async (url, opts = {}) => {
      if (url === "/api/rumah/kulkas") {
        // Simulate kulkas failure (e.g. no house/fridge) to verify /api/daily still loads ikanLaut
        return { ok: false, status: 404, json: async () => ({ message: "Belum punya rumah" }) };
      }
      if (url === "/api/daily") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            bag: [{ item: "ikan", qty: 2, sellMilli: 500 }],
            ikanLaut: [
              { lemparId: 101, nama: "Kembung", gram: 400, hargaMilli: 600 },
              { lemparId: "fish-marlin", nama: "Marlin", gram: 9000, hargaMilli: 4800 },
              { lemparId: "fish-tuna", nama: "Tuna", gram: 5000, hargaMilli: 2500 },
              { lemparId: 104, nama: "Tuna", gram: 6200, hargaMilli: 2500 }
            ]
          })
        };
      }
      if (url === "/api/pancing" && opts.method === "POST") {
        const body = JSON.parse(opts.body);
        habiskanCalls.push(body);
        return { ok: true, status: 200, json: async () => ({ hargaMilli: 1000 }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const ctx = vm.createContext({
      Array,
      Set,
      Map,
      Number,
      String,
      Math,
      Promise,
      JSON,
      setTimeout: (fn) => { fn(); return 0; },
      performance: { now: () => nowMs },
      fetch: fetchStub,
      mancingConfig: { autoPindahKulkas: false },
      pancingProfile: {
        tasIkan: 4,
        tasMaks: 20,
        jualHariIni: 0,
        jualMaks: 30,
        // GET /api/pancing tas.isi intentionally omits lemparId (matches live bundle 3xxbatl8y7bv0.js)
        tasIsi: [
          { nama: "Kembung", gram: 400, hargaMilli: 600 },
          { nama: "Marlin", gram: 9000, hargaMilli: 4800 },
          { nama: "Tuna", gram: 5000, hargaMilli: 2500 },
          { nama: "Tuna", gram: 6200, hargaMilli: 2500 }
        ]
      },
      fetchPancingData: async () => {},
      updateStatusMsg: () => {}
    });
    vm.runInContext(
      mancingSrc.slice(startIdx, endIdx) +
      "\nthis.api = { kulkasState, getTasFishId, sortTasIkanByPriceDesc, getInventoryTasIkan, fetchKulkasData, runTasBatchAction };",
      ctx
    );
    const { kulkasState, getTasFishId, sortTasIkanByPriceDesc, getInventoryTasIkan, fetchKulkasData, runTasBatchAction } = ctx.api;

    // 1. Before /api/daily loads, pancing tas.isi is already sorted high-to-low by hargaMilli (and gram tie-breaker),
    //    and items without lemparId return "" so Select All NEVER adds undefined to selectedTasIds (no bogus "(1)").
    const preDaily = Array.from(getInventoryTasIkan());
    assert.deepEqual(
      preDaily.map(f => `${f.nama}:${f.hargaMilli}:${f.gram}`),
      ["Marlin:4800:9000", "Tuna:2500:6200", "Tuna:2500:5000", "Kembung:600:400"]
    );
    assert.equal(preDaily.filter(i => getTasFishId(i) !== "").length, 0);

    // 2. fetchKulkasData(false, true) loads /api/daily ikanLaut even when /api/rumah/kulkas fails
    await fetchKulkasData(false, true);
    assert.equal(kulkasState.dailyLoaded, true);
    assert.equal(kulkasState.hasDailyIkanLaut, true);
    assert.equal(kulkasState.bagIkan.qty, 2);

    // 3. Sorted inventory from /api/daily has high-to-low price order and normalized string IDs
    const sorted = Array.from(getInventoryTasIkan());
    assert.deepEqual(
      sorted.map(f => getTasFishId(f)),
      ["fish-marlin", "104", "fish-tuna", "101"]
    );

    // 4. Selecting sebagian works for both numeric (104 -> "104") and string ("fish-marlin") lemparIds
    const validIds = new Set(sorted.map(getTasFishId).filter(Boolean));
    kulkasState.selectedTasIds.add("104");
    kulkasState.selectedTasIds.add("fish-marlin");
    for (const id of Array.from(kulkasState.selectedTasIds)) {
      if (!validIds.has(id)) kulkasState.selectedTasIds.delete(id);
    }
    assert.equal(kulkasState.selectedTasIds.size, 2);

    // 5. Select All selects all 4 unique fish (size === 4, NOT 1)
    kulkasState.selectedTasIds.clear();
    sorted.forEach(i => {
      const id = getTasFishId(i);
      if (id) kulkasState.selectedTasIds.add(id);
    });
    assert.equal(kulkasState.selectedTasIds.size, 4);

    // 6. Batch sell sends habiskan in high-to-low price order with original lemparId values
    const selectedSubset = sorted.filter(i => ["101", "fish-marlin"].includes(getTasFishId(i)));
    await runTasBatchAction("jual", selectedSubset.reverse());
    assert.deepEqual(
      habiskanCalls.map(c => c.id),
      ["fish-marlin", 101],
      "batch sell must process highest price fish first"
    );
    assert.equal(kulkasState.selectedTasIds.has("fish-marlin"), false);
    assert.equal(kulkasState.selectedTasIds.has("101"), false);
    assert.equal(kulkasState.selectedTasIds.size, 2);

    // 7. sortTasIkanByPriceDesc does not mutate input array
    const rawArr = [{ nama: "A", hargaMilli: 100 }, { nama: "B", hargaMilli: 900 }];
    const outArr = Array.from(sortTasIkanByPriceDesc(rawArr));
    assert.deepEqual(rawArr.map(x => x.nama), ["A", "B"]);
    assert.deepEqual(outArr.map(x => x.nama), ["B", "A"]);

    // 8. End-to-end UI rendering & event handlers (select sebagian, select all count != 1, price order high->low)
    const renderStart = mancingSrc.indexOf("    renderIkanPanel = function () {");
    const renderEnd = mancingSrc.indexOf('    bindClick("ks-tas-to-kulkas"', renderStart);
    assert.ok(renderStart > 0 && renderEnd > renderStart, "renderIkanPanel..ks-tas-to-kulkas block must exist");

    const makeEl = (id) => ({
      id,
      textContent: "",
      innerHTML: "",
      disabled: false,
      scrollTop: 0,
      style: {},
      onclick: null,
      listeners: {},
      addEventListener(type, fn) { this.listeners[type] = fn; }
    });
    const elems = Object.fromEntries([
      "ks-ikan-summary", "ks-ikan-action-status", "ks-tas-title", "ks-tas-list",
      "ks-tas-select-all", "ks-tas-sell-sel", "ks-tas-sell-all", "ks-tas-eat-sel",
      "ks-tas-eat-all", "ks-tas-to-kulkas", "ks-kulkas-badge", "ks-kulkas-list",
      "ks-kulkas-take-sel", "ks-kulkas-take-all", "ks-kulkas-trash",
      "ks-bag-ikan-row", "ks-bag-ikan-label", "ks-bag-sell-ikan",
      "ks-ikan-refresh", "ks-panel-ikan"
    ].map(id => [id, makeEl(id)]));

    const uiCtx = vm.createContext({
      Array,
      Set,
      Map,
      Number,
      String,
      Math,
      window: {},
      document: { getElementById: (id) => elems[id] || null },
      escapeHtml: (s) => String(s ?? ""),
      formatGram: (g) => `${g}g`,
      kulkasState: {
        loaded: true,
        loading: false,
        error: null,
        dailyLoaded: true,
        dailyLoading: false,
        dailyError: null,
        hasDailyIkanLaut: true,
        ikanLaut: [
          { lemparId: 101, nama: "Kembung", gram: 400, hargaMilli: 600 },
          { lemparId: "fish-marlin", nama: "Marlin", gram: 9000, hargaMilli: 4800 },
          { lemparId: "fish-tuna", nama: "Tuna", gram: 5000, hargaMilli: 2500 }
        ],
        kulkas: { id: "k1" },
        awetHari: 7,
        isi: [],
        bagIkan: null,
        busy: false,
        statusText: "",
        statusColor: "#9ca3af",
        selectedTasIds: new Set(),
        selectedKulkasBahans: new Set()
      },
      pancingProfile: { tasIkan: 3, tasMaks: 20, jualHariIni: 0, jualMaks: 30, tasIsi: [] },
      getTasFishId,
      getInventoryTasIkan: () => sortTasIkanByPriceDesc(uiCtx.kulkasState.ikanLaut),
      fetchPancingData: () => {},
      fetchKulkasData: () => {},
      runTasBatchAction: () => {}
    });
    let renderIkanPanelRef = null;
    uiCtx.renderIkanPanel = renderIkanPanelRef;
    vm.runInContext(mancingSrc.slice(renderStart, renderEnd), uiCtx);
    uiCtx.renderIkanPanel();

    // Rendered rows must be ordered high-to-low by price: +4.80 (Marlin) -> +2.50 (Tuna) -> +0.60 (Kembung)
    const renderedPrices = Array.from(elems["ks-tas-list"].innerHTML.matchAll(/\+(\d+\.\d{2})/g), m => m[1]);
    assert.deepEqual(renderedPrices, ["4.80", "2.50", "0.60"]);

    // Select sebagian: check 2 individual fish (1 string ID + 1 numeric ID via string dataset)
    elems["ks-panel-ikan"].listeners.change({
      target: { closest: (sel) => (sel === ".ks-tas-chk" ? { dataset: { lemparId: "fish-marlin" }, checked: true } : null) }
    });
    elems["ks-panel-ikan"].listeners.change({
      target: { closest: (sel) => (sel === ".ks-tas-chk" ? { dataset: { lemparId: "101" }, checked: true } : null) }
    });
    assert.equal(elems["ks-tas-sell-sel"].textContent, "💰 Jual Dipilih (2)");
    assert.equal(elems["ks-tas-eat-sel"].textContent, "🔥 Makan Dipilih (2)");
    assert.equal(elems["ks-tas-sell-sel"].disabled, false);
    assert.equal(elems["ks-tas-select-all"].textContent, "Pilih Semua");

    // Select all: must select all 3 (NOT 1!) and flip button label to "Batal Pilih"
    elems["ks-tas-select-all"].onclick();
    assert.equal(elems["ks-tas-sell-sel"].textContent, "💰 Jual Dipilih (3)");
    assert.equal(elems["ks-tas-eat-sel"].textContent, "🔥 Makan Dipilih (3)");
    assert.equal(elems["ks-tas-select-all"].textContent, "Batal Pilih");

    // Click again to deselect all
    elems["ks-tas-select-all"].onclick();
    assert.equal(elems["ks-tas-sell-sel"].textContent, "💰 Jual Dipilih");
    assert.equal(elems["ks-tas-sell-sel"].disabled, true);
    assert.equal(elems["ks-tas-select-all"].textContent, "Pilih Semua");
  });

  await t.test("Rod guard parses ×3/aria-label, blocks casts until target rods reached, and formats multi-rod bait labels", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const pick = (startToken, endToken) => {
      const a = src.indexOf(startToken);
      const b = src.indexOf(endToken, a);
      assert.ok(a > 0 && b > a, `${startToken}..${endToken} must exist`);
      return src.slice(a, b);
    };

    // 1. readActiveRodCount & readBoatMaxRodCount handle aria-label, ×3 prefix, and missing <b>
    const rodCtx = vm.createContext({
      Math,
      Number,
      String,
      mancingConfig: { strategiUmpan: "laut-lepas" },
      pancingProfile: { joranMaks: 3 }
    });
    vm.runInContext(
      pick("function getDesiredRodCount(", "function getActiveSelectedBait") +
        "this.api = { getDesiredRodCount, getCastRodCount, readActiveRodCount, readBoatMaxRodCount };",
      rodCtx
    );
    const { readActiveRodCount, readBoatMaxRodCount } = rodCtx.api;

    const makeKailBtn = ({ aria = "", bText = null, text = "", disabled = false } = {}) => ({
      disabled,
      textContent: text,
      getAttribute: (name) => (name === "aria-label" ? aria : null),
      querySelector: (sel) => (sel === "b" && bText !== null ? { textContent: bText } : null)
    });

    assert.equal(readActiveRodCount(makeKailBtn({ aria: "Joran dipasang: 3 dari 3", bText: "×3" })), 3);
    assert.equal(readActiveRodCount(makeKailBtn({ bText: "×3" })), 3, "parses ×3 prefix instead of NaN");
    assert.equal(readActiveRodCount(makeKailBtn({ bText: "3" })), 3);
    assert.equal(readActiveRodCount(makeKailBtn({ text: "Joran 2" })), 2, "falls back to button text without <b>");
    assert.equal(readActiveRodCount(makeKailBtn({ aria: "Joran dipasang: 1 dari 3" })), 1);
    assert.equal(readActiveRodCount(null), null);
    assert.equal(readBoatMaxRodCount(makeKailBtn({ aria: "Joran dipasang: 2 dari 3" }), 1), 3);
    assert.equal(readBoatMaxRodCount(makeKailBtn({ bText: "×2" }), 3), 3);

    // 2. checkBoatProfitTools keeps blocking casts during 3 -> 1 and 2 -> 3 -> 1 transitions
    let nowMs = 1000;
    let rodsState = 3;
    let clicks = 0;
    const kailBtn = {
      disabled: false,
      get textContent() { return `×${rodsState}`; },
      getAttribute: (name) => (name === "aria-label" ? `Joran dipasang: ${rodsState} dari 3` : null),
      querySelector: (sel) => (sel === "b" ? { textContent: `×${rodsState}` } : null)
    };
    const guardCtx = vm.createContext({
      Math,
      Number,
      String,
      performance: { now: () => nowMs },
      document: { querySelector: (sel) => (sel === '[data-testid="pancing-kail"]' ? kailBtn : null) },
      mancingConfig: {
        autoJaring: false,
        autoLampu: false,
        singleRodProfit: true,
        strategiUmpan: "laut-lepas"
      },
      pancingProfile: { hasJaring: false, hasLampu: false, joranMaks: 3 },
      mancingStats: { jaringUsed: 0 },
      lastJaringTime: 0,
      lastLampuCheckTime: 0,
      lastKailCheckTime: 0,
      kailAdjustStartedAt: 0,
      getDesiredRodCount: () => 1,
      readActiveRodCount,
      readBoatMaxRodCount,
      isNightHourFromChip: () => false,
      updateStatusMsg: () => {},
      naturalClick: () => { clicks++; }
    });
    vm.runInContext(
      pick("function checkBoatProfitTools()", "// Loop Eksekusi Auto-Mancing") +
        "this.checkBoatProfitTools = checkBoatProfitTools;",
      guardCtx
    );

    // 3 -> 1: tick 1 clicks & blocks; tick 2 (40ms later, before async click lands) still blocks without double-clicking
    assert.equal(guardCtx.checkBoatProfitTools(), true);
    assert.equal(clicks, 1);
    nowMs += 40;
    assert.equal(guardCtx.checkBoatProfitTools(), true, "must keep blocking casts while async click is pending");
    assert.equal(clicks, 1, "must not double-click during cooldown");
    rodsState = 1; // click lands -> 1 rod
    nowMs += 80;
    assert.equal(guardCtx.checkBoatProfitTools(), false, "unblocks once activeRods === desiredRods");

    // 2 -> 3 -> 1: never casts while passing through 3 rods
    rodsState = 2;
    nowMs = 3000;
    assert.equal(guardCtx.checkBoatProfitTools(), true);
    assert.equal(clicks, 2);
    rodsState = 3; // first click cycled 2 -> 3
    nowMs = 3120;
    assert.equal(guardCtx.checkBoatProfitTools(), true, "must still block at intermediate 3-rod state");
    assert.equal(clicks, 2);
    nowMs = 3500; // cooldown > 450ms elapsed -> second click 3 -> 1
    assert.equal(guardCtx.checkBoatProfitTools(), true);
    assert.equal(clicks, 3);
    rodsState = 1;
    nowMs = 3620;
    assert.equal(guardCtx.checkBoatProfitTools(), false);

    // Anti-deadlock cap: if button refuses to change for >6s, stop blocking permanently
    rodsState = 3;
    nowMs = 10000;
    assert.equal(guardCtx.checkBoatProfitTools(), true);
    nowMs = 16500;
    assert.equal(guardCtx.checkBoatProfitTools(), false, "releases block after 6s deadlock timeout");

    // 3. formatBaitWithRods shows ×N only when rods > 1, and stale lastApiCastBait is consumed
    const fmtCtx = vm.createContext({ String, Number, Math });
    vm.runInContext(
      pick("function normalizeUmpanType(", "function getEquippedUmpanType(") +
        pick("function getUmpanShortName(", "function getActiveUmpanCost(") +
        "this.formatBaitWithRods = formatBaitWithRods;",
      fmtCtx
    );
    assert.equal(fmtCtx.formatBaitWithRods("umpan-cumi", 1), "Cumi");
    assert.equal(fmtCtx.formatBaitWithRods("umpan-cumi", 3), "Cumi ×3");
    assert.equal(fmtCtx.formatBaitWithRods("umpan-ikan", 3), "Ikan ×3");
    assert.match(src, /!lastApiCastBait\.consumed/);
    assert.match(src, /baitRodSuffix = castRods > 1/);
  });

  await t.test("isSheetOpen ignores non-dialog/hidden [class*=sheet] elements and detects visible fishing modals", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const fnStart = src.indexOf("function isVisibleModalElement(");
    const fnEnd = src.indexOf("function getUmpanStok(");
    assert.ok(fnStart > 0 && fnEnd > fnStart, "sheet modal helpers must exist in mancing.js");

    let bySelector = {};
    let dialogs = [];
    const mockDoc = {
      querySelector(sel) {
        if (sel === '[data-testid="pancing"]') {
          return {
            querySelectorAll(subSel) {
              return subSel === '[role="dialog"]' ? dialogs : [];
            }
          };
        }
        return bySelector[sel] || null;
      }
    };
    const makeEl = ({ testId = "", hidden = false, display = "block", width = 320, height = 240, inHud = false } = {}) => ({
      closest(sel) { return sel === "#ks-mancing-hud" && inHud ? {} : null; },
      getAttribute(name) {
        if (name === "aria-hidden") return hidden ? "true" : null;
        if (name === "data-testid") return testId || null;
        return null;
      },
      _style: { display, visibility: "visible", opacity: "1" },
      getBoundingClientRect() { return { width, height }; }
    });

    const ctx = vm.createContext({
      document: mockDoc,
      getComputedStyle: (el) => el._style
    });
    vm.runInContext(
      src.slice(fnStart, fnEnd) + "this.isSheetOpen = isSheetOpen; this.getOpenSheetElement = getOpenSheetElement;",
      ctx
    );

    // Global [class*="sheet"] or hidden dialogs must NOT block fishing
    bySelector = { '[class*="sheet"]': makeEl() };
    dialogs = [];
    assert.equal(ctx.isSheetOpen(), false, "must not match unrelated global [class*=sheet]");

    bySelector = { '[data-testid="pancing-toko"]': makeEl({ testId: "pancing-toko", display: "none" }) };
    assert.equal(ctx.isSheetOpen(), false, "must ignore display:none sheet");

    bySelector = { '[data-testid="pancing-toko"]': makeEl({ testId: "pancing-toko", width: 0, height: 0 }) };
    assert.equal(ctx.isSheetOpen(), false, "must ignore zero-size sheet");

    // Visible fishing modals and [data-testid="pancing"] [role="dialog"] (excluding pancing-hasil) MUST block
    bySelector = { '[data-testid="pancing-toko"]': makeEl({ testId: "pancing-toko" }) };
    assert.equal(ctx.isSheetOpen(), true, "must detect visible pancing-toko");

    bySelector = {};
    dialogs = [makeEl({ testId: "pancing-hasil" })];
    assert.equal(ctx.isSheetOpen(), false, "pancing-hasil is handled by handleCatch, not isSheetOpen");

    dialogs = [makeEl({ testId: "pancing-cara" })];
    assert.equal(ctx.isSheetOpen(), true, "must detect visible role=dialog inside pancing");

    assert.match(src, /isUnknownIdlePhase/, "must handle unknown idle data-fase values when cast button is ready");
    assert.match(src, /if \(fase === "lempar"\)/, "must handle lempar phase explicitly without silent freeze");
  });

  await t.test("Endgame Laut Lepas preset resets rod/sell modes and optimizes Jaring (>=20m) & Lampu (anti-dilution at 5/5)", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const tplStart = src.indexOf('"laut-lepas": {');
    const tplBlock = src.slice(tplStart, src.indexOf("}", tplStart));
    assert.match(tplBlock, /rodCountMode:\s*"1"/);
    assert.match(tplBlock, /sellMethod:\s*"all"/);

    const fnStart = src.indexOf("function shouldDeployJaringNow(");
    const fnEnd = src.indexOf("function checkBoatProfitTools(", fnStart);
    assert.ok(fnStart > 0 && fnEnd > fnStart, "smart jaring/lampu helpers must exist");

    const ctx = vm.createContext({ Number });
    vm.runInContext(
      src.slice(fnStart, fnEnd) + "this.api = { shouldDeployJaringNow, decideLampuAction };",
      ctx
    );
    const { shouldDeployJaringNow, decideLampuAction } = ctx.api;

    // Jaring: wait until >= 20m when autoNavigasi targets deep water (45% Cumi vs 5% at pier)
    assert.equal(shouldDeployJaringNow({ autoNavigasi: true, targetMinDepth: 50, currentDepth: 4 }), false);
    assert.equal(shouldDeployJaringNow({ autoNavigasi: true, targetMinDepth: 50, currentDepth: 20 }), true);
    assert.equal(shouldDeployJaringNow({ autoNavigasi: true, targetMinDepth: 50, currentDepth: 52 }), true);
    assert.equal(shouldDeployJaringNow({ autoNavigasi: false, targetMinDepth: 50, currentDepth: 4 }), true);
    assert.equal(shouldDeployJaringNow({ autoNavigasi: true, targetMinDepth: 8, currentDepth: 4 }), true);
    assert.equal(shouldDeployJaringNow({ autoNavigasi: true, targetMinDepth: 50, currentDepth: 0 }), true);

    // Lampu: ON at night when < 5/5; OFF at 5/5 in laut-lepas (prevents 1.5x small/medium fish dilution); OFF during day
    assert.equal(decideLampuAction({ isNight: true, isPressed: false, strategi: "laut-lepas", sonarBars: 3 }), "on");
    assert.equal(decideLampuAction({ isNight: true, isPressed: true, strategi: "laut-lepas", sonarBars: 5 }), "off");
    assert.equal(decideLampuAction({ isNight: true, isPressed: false, strategi: "laut-lepas", sonarBars: 5 }), null);
    assert.equal(decideLampuAction({ isNight: false, isPressed: true, strategi: "laut-lepas", sonarBars: 3 }), "off");
    assert.equal(decideLampuAction({ isNight: true, isPressed: false, strategi: "cumi", sonarBars: 5 }), "on");
  });

  await t.test("Smart Tas reserves 1 slot, skips cheaper fish, and eats cheapest (never sells) when trimming", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");
    const fnStart = src.indexOf("  function decideSmartLootAction(");
    const fnEnd = src.indexOf("  function evaluateStopRule(");
    assert.ok(fnStart > 0 && fnEnd > fnStart);

    const sandbox = {
      roundCoin: (v) => Math.round((Number(v) || 0) * 100) / 100,
      Number,
      Math
    };
    vm.runInNewContext(src.slice(fnStart, fnEnd), sandbox);

    const smartAgresifCfg = {
      strategiUmpan: "ternak-ikan",
      ternakMode: "agresif",
      smartTas: true,
      autoJualSampah: true,
      autoUmpanIkan: true,
      autoSimpan: true,
      autoJualTasPenuh: true,
      sellMethod: "all",
      sellMinPrice: 1.0
    };

    // 1. sisaTas === 1 and new fish (0.50) <= cheapest in Tas (0.60): do NOT SIMPAN -> MAKAN
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.5,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 1,
        minTasFishPrice: 0.6,
        config: smartAgresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: false, simpan: true, makan: true, lepas: true }
      }),
      "MAKAN"
    );

    // 2. sisaTas === 1 and new fish (1.40) > cheapest in Tas (0.60): SIMPAN (maybeSmartTasTrim will eat 0.60)
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 1.4,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 1,
        minTasFishPrice: 0.6,
        config: smartAgresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: false, simpan: true, makan: true, lepas: true }
      }),
      "SIMPAN"
    );

    // 3. sisaTas > 1: SIMPAN normally
    assert.equal(
      sandbox.decideSmartLootAction({
        isTrash: false,
        sellPrice: 0.5,
        baitCost: 0.2,
        sisaJual: 0,
        sisaTas: 5,
        minTasFishPrice: 0.6,
        config: smartAgresifCfg,
        availableButtons: { buang: false, umpanIkan: false, jual: false, simpan: true, makan: true, lepas: true }
      }),
      "SIMPAN"
    );

    // 4. Verify maybeSmartTasTrim tries moveTasToKulkas first, falls back to pilihan: "makan" (never "jual"), and UI checkbox exists
    assert.match(src, /id="ks-opt-smart-tas"/);
    assert.match(src, /function maybeSmartTasTrim\(/);
    assert.match(src, /await moveTasToKulkas\(\)/);
    assert.match(src, /aksi:\s*"habiskan",\s*id:\s*cheapest\.lemparId,\s*pilihan:\s*"makan"/);
  });

  await t.test("Mode Ternak optimizes Lampu/Jaring/Depth for big boats & rods while working seamlessly for starter jukung + bambu", () => {
    const src = fs.readFileSync(path.join(extDir, "mancing.js"), "utf-8");

    // 1. ternak-ikan template enables autoJaring and autoLampu
    const tplStart = src.indexOf('    "ternak-ikan": {');
    const tplEnd = src.indexOf('    // Endgame: Kapal nelayan');
    assert.ok(tplStart > 0 && tplEnd > tplStart);
    const tplBlock = src.slice(tplStart, tplEnd);
    assert.match(tplBlock, /autoJaring:\s*true/);
    assert.match(tplBlock, /autoLampu:\s*true/);

    // 2. pickBestNonKarangRod memilih joran terbaik selain joran-karang (Samudra > Tonda > Bambu) + auto-switch notifier
    const rodStart = src.indexOf("  const NON_KARANG_ROD_PRIORITY = [");
    const rodEnd = src.indexOf("  // Laut Lepas: pakai umpan-ikan");
    assert.ok(rodStart > 0 && rodEnd > rodStart);
    const rodPickCtx = {};
    vm.runInNewContext(src.slice(rodStart, rodEnd), rodPickCtx);
    assert.equal(rodPickCtx.pickBestNonKarangRod([{ id: "joran-karang", punya: true }, { id: "joran-bambu", punya: true }]).id, "joran-bambu");
    assert.equal(rodPickCtx.pickBestNonKarangRod([{ id: "joran-karang", punya: true }, { id: "joran-tonda", punya: true }]).id, "joran-tonda");
    assert.equal(rodPickCtx.pickBestNonKarangRod([{ id: "joran-karang", punya: true }, { id: "joran-tonda", punya: true }, { id: "joran-samudra", punya: true }]).id, "joran-samudra");
    assert.match(src, /function scheduleSwitchTernakRod\(/);
    assert.match(src, /Joran karang diganti ke \$\{chosen\.nama\} \(terbaik non-karang\)\./);

    // 3. decideLampuAction keeps Lampu ON at night (even 5/5) during cacing gathering, turns OFF at 5/5 when burning umpan-ikan
    const lampStart = src.indexOf("  function decideLampuAction(");
    const lampEnd = src.indexOf("  function checkBoatProfitTools(");
    assert.ok(lampStart > 0 && lampEnd > lampStart);
    const lampCtx = {};
    vm.runInNewContext(src.slice(lampStart, lampEnd), lampCtx);
    assert.equal(
      lampCtx.decideLampuAction({ isNight: true, isPressed: false, strategi: "ternak-ikan", sonarBars: 5, activeUmpan: "umpan-cacing" }),
      "on",
      "Night lamp boosts kembung/selar/layang 1.5x even at 5/5"
    );
    assert.equal(
      lampCtx.decideLampuAction({ isNight: true, isPressed: true, strategi: "ternak-ikan", sonarBars: 5, activeUmpan: "umpan-ikan" }),
      "off",
      "Turn off night lamp at 5/5 when burning umpan-ikan to avoid tongkol/cakalang dilution"
    );

    // 4. getTargetDepth adapts to boat lepasM when burning umpan-ikan, and falls back to 25-28m bay for starter jukung
    const boundsStart = src.indexOf("  function getBoatSafeBounds(");
    const boundsEnd = src.indexOf("  function clampPointToSafeBounds(");
    const calcStart = src.indexOf("  function calcDepth(");
    const calcEnd = src.indexOf("  function findSafeWaypointForDepth(");
    const depthStart = src.indexOf("  function getTargetDepth(");
    const depthEnd = src.indexOf("  let liveShipData = {");
    assert.ok(boundsStart > 0 && boundsEnd > boundsStart);
    assert.ok(calcStart > 0 && calcEnd > calcStart);
    assert.ok(depthStart > 0 && depthEnd > depthStart);

    const makeDepthCtx = (lepasM, joranId, activeUmpan) => {
      const ctx = {
        LAUT_BOUNDS: { x0: -700, x1: 700, z0: -640, z1: 0, margin: 20 },
        LAUT_LEPAS_TARGET_DEPTH: 50,
        mancingConfig: { strategiUmpan: "ternak-ikan", justGoCastMode: "celup" },
        mancingStats: { upgradeTerpasang: [joranId] },
        pancingProfile: { lepasM, joranId },
        getEquippedUmpanType: () => activeUmpan,
        Math,
        Number
      };
      vm.runInNewContext(
        src.slice(boundsStart, boundsEnd) + "\n" + src.slice(calcStart, calcEnd) + "\n" + src.slice(depthStart, depthEnd),
        ctx
      );
      return ctx.getTargetDepth();
    };

    // Starter jukung + joran bambu: cacing shallow (2-10m), umpan-ikan bay (25-28m)
    const jukungCacing = makeDepthCtx(0, "joran-bambu", "umpan-cacing");
    assert.equal(jukungCacing.minDepth, 2);
    assert.equal(jukungCacing.maxDepth, 10);
    const jukungIkan = makeDepthCtx(0, "joran-bambu", "umpan-ikan");
    assert.equal(jukungIkan.minDepth, 25);
    assert.equal(jukungIkan.optimalDepth, 28);

    // Kapal nelayan / besar + joran samudra: umpan-ikan reaches Marlin/Tuna depth (50-55m)
    const nelayanIkan = makeDepthCtx(450, "joran-samudra", "umpan-ikan");
    assert.equal(nelayanIkan.minDepth, 50);
    assert.equal(nelayanIkan.optimalDepth, 55);

    // Jukung motor (lepasM 150): adapts safely within its reach (~40m+)
    const motorIkan = makeDepthCtx(150, "joran-bambu", "umpan-ikan");
    assert.ok(motorIkan.minDepth >= 40 && motorIkan.minDepth <= 50, `jukung-motor minDepth=${motorIkan.minDepth}`);
  });
});
