import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const minigameModulePath = path.resolve(__dirname, "../minigame.js");

globalThis.__KS_TEST_MODE__ = true;
await import(minigameModulePath);
const mg = globalThis.__KS_MINIGAME_ENGINE__ || {};

const {
  ALL_MINIGAMES,
  solveMancingTaps,
  solveLariTaps,
  solveRenangTaps,
  solveGymHolds,
  solveBasketShots,
  choosePenaltiKick,
  chooseBadmintonHit,
  computeWaitMs,
  selectNextMinigame
} = mg;

function triangleWave(period, ms) {
  const i = (Math.max(0, ms) / period) % 1;
  return i < 0.5 ? 2 * i : 2 - 2 * i;
}

test("Auto-Farm Minigame Engine - Unit Tests", async (t) => {
  await t.test("ALL_MINIGAMES includes all 7 coin minigames", () => {
    assert.deepEqual(
      ALL_MINIGAMES,
      ["mancing", "penalti", "badminton", "lari", "renang", "gym", "basket"]
    );
  });

  await t.test("solveMancingTaps hits perfect_ratio (<= 0.4 * windowMs) for all fish", () => {
    const casts = [
      { fish: "wader", windowMs: 900, biteMs: 2000 },
      { fish: "nila", windowMs: 780, biteMs: 3100 },
      { fish: "lele", windowMs: 660, biteMs: 2800 },
      { fish: "gurame", windowMs: 540, biteMs: 4100 },
      { fish: "mas-emas", windowMs: 420, biteMs: 4900 }
    ];
    const taps = solveMancingTaps(casts);
    assert.equal(taps.length, casts.length);
    casts.forEach((c, idx) => {
      assert.ok(taps[idx] >= 0 && taps[idx] <= c.windowMs * 0.4, `Cast ${idx} tap ${taps[idx]} should be <= ${c.windowMs * 0.4}`);
    });
  });

  await t.test("solveLariTaps matches plan.beats within perfect_ms (70ms)", () => {
    const beats = [2000, 2650, 3300, 3950, 4600];
    const taps = solveLariTaps(beats);
    assert.equal(taps.length, beats.length);
    beats.forEach((b, idx) => {
      assert.ok(Math.abs(taps[idx] - b) <= 70);
    });
  });

  await t.test("solveRenangTaps matches plan.strokes {t, k} within perfect_ms (80ms)", () => {
    const strokes = [
      { t: 2000, k: "L" },
      { t: 2680, k: "R" },
      { t: 3360, k: "L" },
      { t: 4040, k: "N" }
    ];
    const taps = solveRenangTaps(strokes);
    assert.equal(taps.length, strokes.length);
    strokes.forEach((s, idx) => {
      assert.equal(taps[idx].k, s.k);
      assert.ok(Math.abs(taps[idx].t - s.t) <= 80);
    });
  });

  await t.test("solveGymHolds hits perfect_ratio zone for all reps", () => {
    const reps = [
      { fill: 1200, center: 0.65, half: 0.1 },
      { fill: 1500, center: 0.80, half: 0.08 }
    ];
    const holds = solveGymHolds(reps);
    assert.equal(holds.length, 2);
    reps.forEach((r, idx) => {
      const ratio = holds[idx] / r.fill;
      assert.ok(Math.abs(ratio - r.center) <= r.half * 0.35);
    });
  });

  await t.test("solveBasketShots achieves swish (aim ~0.5, power ~target)", () => {
    const throwsList = [
      { aimMs: 1000, powerMs: 900, target: 0.52 },
      { aimMs: 1240, powerMs: 1120, target: 0.78 },
      { aimMs: 920, powerMs: 840, target: 0.46 }
    ];
    const shots = solveBasketShots(throwsList);
    assert.equal(shots.length, throwsList.length);
    throwsList.forEach((th, idx) => {
      const aim = triangleWave(th.aimMs, shots[idx].a);
      const power = triangleWave(th.powerMs, shots[idx].p);
      assert.ok(Math.abs(aim - 0.5) <= 0.05, `Aim ${aim} should be within 0.05 of 0.5`);
      assert.ok(Math.abs(power - th.target) <= 0.04, `Power ${power} should be within 0.04 of ${th.target}`);
    });
  });

  await t.test("choosePenaltiKick produces valid corner coordinates and green-zone power", () => {
    for (let i = 0; i < 5; i++) {
      const k = choosePenaltiKick(i);
      assert.ok(k.x >= -1 && k.x <= 1 && Math.abs(k.x) >= 0.7);
      assert.ok(k.y >= 0 && k.y <= 1);
      assert.ok(k.power >= 0.75 && k.power <= 0.94);
    }
  });

  await t.test("chooseBadmintonHit aims opposite to lean with strong power", () => {
    const leans = ["L", "R", "L", "R"];
    const h0 = chooseBadmintonHit(leans, 0);
    const h1 = chooseBadmintonHit(leans, 1);
    assert.ok(h0.x > 0.5, "When opponent leans L, aim right (x > 0.5)");
    assert.ok(h1.x < -0.5, "When opponent leans R, aim left (x < -0.5)");
    assert.ok(h0.power >= 0.75 && h0.power <= 0.95);
  });

  await t.test("computeWaitMs returns realistic non-zero durations", () => {
    assert.ok(computeWaitMs("gym", {}, [800, 900]) >= 2000);
    assert.ok(computeWaitMs("lari", { beats: [2000, 18500] }, []) >= 18000);
    assert.ok(computeWaitMs("renang", { strokes: [{ t: 2000, k: "L" }, { t: 19000, k: "R" }] }, []) >= 19000);
    assert.ok(computeWaitMs("mancing", { casts: [{ biteMs: 3000 }, { biteMs: 4000 }] }, []) >= 7000);
    assert.ok(computeWaitMs("basket", { throws: [{ aimMs: 1000, powerMs: 900 }] }, []) >= 4000);
  });

  await t.test("selectNextMinigame claims unclaimed prize first, respects daily cap, and filters games", () => {
    const withPrize = {
      rewardTodayMilli: 0,
      rewardCapMilli: 3000,
      games: [
        { game: "gym", name: "Angkat beban", projectId: "p1", playsLeft: 3, maxRewardMilli: 1000, prize: { rank: 1, amountMilli: 5000, claimed: false } }
      ]
    };
    const pNext = selectNextMinigame(withPrize, { gym: true });
    assert.equal(pNext.type, "prize");
    assert.equal(pNext.game, "gym");

    const atCap = {
      rewardTodayMilli: 3000,
      rewardCapMilli: 3000,
      games: [
        { game: "basket", name: "Tembakan basket", projectId: "p2", playsLeft: 3, maxRewardMilli: 1000 }
      ]
    };
    assert.equal(selectNextMinigame(atCap, { basket: true }, { stopAtDailyCap: true }).type, "done");
    assert.equal(selectNextMinigame(atCap, { basket: true }, { stopAtDailyCap: false }).type, "play");

    const filtered = {
      rewardTodayMilli: 1000,
      rewardCapMilli: 3000,
      games: [
        { game: "gym", name: "Angkat beban", projectId: "p1", playsLeft: 2, maxRewardMilli: 1000 },
        { game: "lari", name: "Lari 400 m", projectId: "p2", playsLeft: 3, maxRewardMilli: 1000 }
      ]
    };
    const pick = selectNextMinigame(filtered, { gym: false, lari: true });
    assert.equal(pick.type, "play");
    assert.equal(pick.gameInfo.game, "lari");
  });
});
