import test from "node:test";
import assert from "node:assert/strict";
import * as berburu from "../src/features/berburu/engine.ts";
import { planProgressHtml } from "../src/features/berburu/hud.ts";

const zero = () => berburu.emptyCounts();
const counts = (o) => ({ ...zero(), ...o });
const best = { ...berburu.parseSavedPlan(null) };
const custom = (o) => ({ ...best, mode: "custom", celeng: 0, babi: 0, ayam: 0, tupai: 0, tikus: 0, ...o });

test("parseSavedPlan: planner defaults to Best value; Custom only when chosen", () => {
  assert.equal(berburu.parseSavedPlan(null).mode, "best");
  assert.equal(berburu.parseSavedPlan(JSON.stringify({ celeng: 1, babi: 4 })).mode, "best");
  assert.equal(berburu.parseSavedPlan(JSON.stringify({ mode: "custom" })).mode, "custom");
  assert.equal(berburu.parseSavedPlan(JSON.stringify({ mode: "x" })).mode, "best");
});

test("Best value fills the daily quota by value within per-forest limits", () => {
  const b = berburu.huntBudget(best, { today: zero(), forest: zero(), quota: { hariIni: 0, perHari: 5 } });
  assert.deepEqual(b.remaining, counts({ celeng: 2, babi: 3 }));
  assert.equal(b.total, 5);

  // 2 Celeng already taken here: Celeng is capped, the rest goes to Babi.
  const capped = berburu.huntBudget(best, { today: counts({ celeng: 2 }), forest: counts({ celeng: 2 }), quota: { hariIni: 2, perHari: 5 } });
  assert.deepEqual(capped.remaining, counts({ babi: 3 }));
  assert.deepEqual(capped.plan, counts({ celeng: 2, babi: 3 }));

  // Daily quota from the game wins over the local tally (e.g. hunted on another device).
  const game = berburu.huntBudget(best, { today: zero(), forest: zero(), quota: { hariIni: 4, perHari: 5 } });
  assert.deepEqual(game.remaining, counts({ celeng: 1 }));
});

test("Custom plan subtracts taken animals and carcasses, and respects limits and the daily quota", () => {
  const draft = custom({ celeng: 3, babi: 1, ayam: 2 });
  const b = berburu.huntBudget(draft, { today: zero(), forest: counts({ babi: 1 }), quota: { hariIni: 1, perHari: 5 }, pending: counts({ celeng: 1 }) });
  // Celeng: plan 3 but limit 2, 1 carcass on the ground -> 1 left. Babi done. Ayam 2. Slots: 5-1-1 = 3.
  assert.deepEqual(b.remaining, counts({ celeng: 1, ayam: 2 }));

  const tight = berburu.huntBudget(draft, { today: zero(), forest: zero(), quota: { hariIni: 3, perHari: 5 } });
  assert.deepEqual(tight.remaining, counts({ celeng: 2 }), "cheapest animals are trimmed first");

  const done = berburu.huntBudget(custom({ babi: 1 }), { today: zero(), forest: counts({ babi: 1 }), quota: { hariIni: 1, perHari: 5 } });
  assert.equal(done.total, 0);
  assert.match(done.doneReason, /plan complete/);

  const full = berburu.huntBudget(best, { today: zero(), forest: zero(), quota: { hariIni: 5, perHari: 5 } });
  assert.match(full.doneReason, /Daily quota reached \(5\/5\)/);

  const carcassesUseLastSlots = berburu.huntBudget(best, { today: zero(), forest: zero(), quota: { hariIni: 4, perHari: 5 }, pending: counts({ babi: 1 }) });
  assert.equal(carcassesUseLastSlots.total, 0);
  assert.equal(carcassesUseLastSlots.doneReason, null, "take the carcass first, then the quota stops the hunt");
});

test("Auto-hunt skips animals whose limit is reached and stops when the plan is done", () => {
  const st = { peluru: 5, kokang: null, teropong: true, bidik: 1, suara: 0 };
  const celeng = { i: 1, jenis: "celeng", nama: "Celeng", x: 0, z: 20, dist: 20, hidup: true, los: true, energiSampai: 1, energiKepala: 0.3, keadaan: "tenang" };
  const babi = { i: 2, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 30, dist: 30, hidup: true, los: true, energiSampai: 1, energiKepala: 0.3, keadaan: "tenang" };
  const snap = { ready: true, state: st, me: { x: 0, z: 0, v: 0 }, animals: [celeng, babi] };
  const quota = { hariIni: 2, perHari: 5 };

  const noBudget = berburu.decideAutoHuntAction(snap, "all", null, { quota });
  assert.equal(noBudget.target?.i, 1, "without a planner Celeng (higher value) is chosen");

  const budget = berburu.huntBudget(best, { today: counts({ celeng: 2 }), forest: counts({ celeng: 2 }), quota });
  const d = berburu.decideAutoHuntAction(snap, "all", null, { quota, budget });
  assert.equal(d.target?.i, 2, "Celeng is at its limit: hunt Babi instead");

  const onlyCeleng = berburu.decideAutoHuntAction({ ...snap, animals: [celeng] }, "all", null, { quota, budget });
  assert.equal(onlyCeleng.type, "idle");

  const doneBudget = berburu.huntBudget(custom({ celeng: 2 }), { today: counts({ celeng: 2 }), forest: counts({ celeng: 2 }), quota });
  const stop = berburu.decideAutoHuntAction(snap, "all", null, { quota, budget: doneBudget });
  assert.equal(stop.type, "stop");
  assert.match(stop.reason, /plan complete/);
});

test("Hunt tally: daily counts reset per WIB day, forest counts per forest visit, junk storage ignored", () => {
  const now = Date.UTC(2026, 11, 5, 18, 0); // 01:00 WIB on 6 Dec
  const day = berburu.wibDayKey(now);
  assert.equal(day, "2026-12-06");
  let t = berburu.parseHuntTally("{bad", day, "h1", now);
  assert.deepEqual(t.today, zero());
  t = berburu.recordTake(t, "celeng", true);
  t = berburu.recordTake(t, "babi", false);
  assert.deepEqual(t.today, counts({ celeng: 1 }));
  assert.deepEqual(t.forest, counts({ celeng: 1, babi: 1 }));

  const raw = JSON.stringify(t);
  assert.deepEqual(berburu.parseHuntTally(raw, day, "", now + 1000).forest, t.forest, "forest unknown yet: keep it");
  assert.deepEqual(berburu.parseHuntTally(raw, day, "h1", now + 1000).forest, t.forest);
  const newForest = berburu.parseHuntTally(raw, day, "h2", now + 1000);
  assert.deepEqual(newForest.forest, zero());
  assert.deepEqual(newForest.today, t.today);

  // Midnight while still in the same forest: daily counts reset, the forest limit does not.
  const nextDay = berburu.parseHuntTally(raw, "2026-12-07", "h1", now + 60_000);
  assert.deepEqual(nextDay.today, zero());
  assert.deepEqual(nextDay.forest, t.forest);
  // Away longer than the permit: a new visit.
  assert.deepEqual(berburu.parseHuntTally(raw, day, "h1", now + 61 * 60_000).forest, zero());

  assert.deepEqual(berburu.parseHuntTally(JSON.stringify({ day, today: { celeng: -3, babi: "x", __proto__: 1 } }), day, "", now).today, zero());
  assert.equal(berburu.forestKeyOf(berburu.parseBerburuSnapshot({ ready: true, hutan: { id: "rimba", masuk: 1733400000, luas_m: 300 } })), "rimba", "forest key ignores masuk");
  assert.equal(berburu.forestKeyOf(berburu.parseBerburuSnapshot({ ready: true, hutan: { id: { x: 1 } } })), "");
});

test("Take tracker counts a carcass once, only after the take prompt is gone", () => {
  const tr = berburu.createTakeTracker(20000);
  const carcass = { i: 4, jenis: "babi-hutan", hidup: false, dist: 1 };
  const other = { i: 5, jenis: "ayam-hutan", hidup: true, dist: 30 };
  assert.deepEqual(tr.observe({ ready: true, state: { ambil: { i: 4 } }, animals: [carcass, other] }, 0), []);
  assert.deepEqual(tr.observe({ ready: true, state: { ambil: { i: 4 } }, animals: [] }, 50), [], "empty list while the prompt shows is not a take");
  assert.deepEqual(tr.observe({ ready: false }, 100), [], "not-ready snapshots are ignored");
  assert.deepEqual(tr.observe({ ready: true, state: { ambil: null }, animals: [other] }, 200), ["babi"]);
  assert.deepEqual(tr.observe({ ready: true, state: { ambil: null }, animals: [other] }, 300), [], "counted once");
  // Same carcass reappears and is prompted again: never counted twice.
  tr.observe({ ready: true, state: { ambil: { i: 4 } }, animals: [carcass] }, 400);
  assert.deepEqual(tr.observe({ ready: true, state: {}, animals: [] }, 500), []);

  // Prompt without id: nearest carcass within 4 m.
  const c2 = { i: 9, jenis: "celeng", hidup: false, dist: 2 };
  tr.observe({ ready: true, state: { ambil: {} }, animals: [c2] }, 1000);
  // Prompt seen long ago: carcass vanishing later is not attributed.
  assert.deepEqual(tr.observe({ ready: true, state: {}, animals: [] }, 30000), []);
});

test("Codex review scenarios: lagging HUD, practice, filter conflicts, huge counts", () => {
  // HUD still shows 4/5 right after the last take: the local tally keeps the slot reserved.
  const lag = berburu.huntBudget(best, { today: counts({ celeng: 2, babi: 3 }), forest: counts({ celeng: 2, babi: 3 }), quota: { hariIni: 4, perHari: 5 } });
  assert.equal(lag.total, 0);
  assert.match(lag.doneReason, /Daily quota reached \(5\/5\)/);

  // Practice after a full permitted day still hunts (per-visit limit only).
  const practice = berburu.huntBudget(best, { today: counts({ babi: 5 }), forest: zero(), quota: null, practice: true });
  assert.deepEqual(practice.remaining, counts({ celeng: 2, babi: 3 }));
  const unreadable = berburu.huntBudget(best, { today: counts({ babi: 5 }), forest: zero(), quota: null });
  assert.equal(unreadable.total, 0, "quota chip unreadable on a real hunt: stay conservative");

  // Filter Babi with one slot left: Best value gives the slot to Babi instead of idling on Celeng.
  const filtered = berburu.huntBudget(best, { today: zero(), forest: zero(), quota: { hariIni: 4, perHari: 5 }, filterMode: "babi" });
  assert.deepEqual(filtered.remaining, counts({ babi: 1 }));
  // Custom plan with nothing for the filter: stop with a clear reason.
  const conflict = berburu.huntBudget(custom({ celeng: 2 }), { today: zero(), forest: zero(), quota: { hariIni: 0, perHari: 5 }, filterMode: "ayam" });
  assert.equal(conflict.total, 0);
  assert.match(conflict.doneReason, /animal filter/);

  // Huge stored counts are clamped instead of crashing the estimate.
  const huge = berburu.parseSavedPlan(JSON.stringify({ celeng: 4294967296 }));
  assert.equal(huge.celeng, berburu.MAX_PLAN_COUNT);
  assert.doesNotThrow(() => berburu.planHunting({ celeng: 4294967296 }));
});

test("Progress line shows today's quota and per-animal limits in text", () => {
  const forest = counts({ celeng: 2, babi: 1 });
  const budget = berburu.huntBudget(best, { today: forest, forest, quota: { hariIni: 3, perHari: 5 } });
  const html = planProgressHtml(forest, forest, { hariIni: 3, perHari: 5 }, budget);
  assert.match(html, /Daily quota · 2 left to hunt<\/span>\s*<span class="kp-meter__value">3\/5</);
  assert.match(html, /<dt>Celeng<\/dt><dd class="ks-hud__tone-ok">2 of 2 · done<\/dd>/);
  assert.match(html, /<dt>Babi hutan<\/dt><dd>1 of 3 caught<\/dd>/);
});

test("Forest quota from the server is shared by all players: it limits hunting but is not counted as your catch", () => {
  const zero = berburu.emptyCounts();
  const best = berburu.parseSavedPlan(null);
  // Today 3/5, other players already emptied Celeng and Babi in this forest.
  const b = berburu.huntBudget(best, { today: { ...zero, ayam: 3 }, forest: zero, quota: { hariIni: 3, perHari: 5 }, forestLeft: { celeng: 0, babi: 0 } });
  assert.deepEqual(b.remaining, { ...zero, ayam: 2 });
  assert.deepEqual(b.plan, { ...zero, ayam: 2 }, "plan target never exceeds the daily slots left");
  assert.equal(b.capped.celeng && b.capped.babi, true);
  const html = planProgressHtml(zero, { ...zero, ayam: 3 }, { hariIni: 3, perHari: 5 }, b);
  assert.match(html, /kp-meter__value">3\/5</);
  assert.match(html, /<dt>Celeng<\/dt><dd class="ks-hud__tone-warn">None left in forest<\/dd>/, "status in text, not only colour");
  assert.match(html, /<dt>Ayam hutan<\/dt><dd>0 of 2 caught<\/dd>/);
  assert.doesNotMatch(html, /2 of 2|5 of 5/, "shared forest quota is not shown as your own catch");
});

test("Daily quota holds local takes until the game's hariIni catches up", () => {
  let sync = { day: "2026-12-05", seen: null, pending: 0 };
  sync = berburu.syncDailyQuota(sync, "2026-12-05", 4);
  sync = berburu.syncDailyQuota(sync, "2026-12-05", 4, 1); // 5th take, HUD still 4/5
  assert.deepEqual(berburu.confirmedQuota({ hariIni: 4, perHari: 5 }, sync), { hariIni: 5, perHari: 5 });
  assert.equal(berburu.dailyLeftOf({ today: berburu.emptyCounts(), forest: berburu.emptyCounts(), quota: berburu.confirmedQuota({ hariIni: 4, perHari: 5 }, sync) }), 0);
  // A stale lower reading the same day is ignored; the game catching up clears the pending take.
  sync = berburu.syncDailyQuota(sync, "2026-12-05", 3);
  assert.equal(berburu.confirmedQuota({ hariIni: 3, perHari: 5 }, sync).hariIni, 5);
  sync = berburu.syncDailyQuota(sync, "2026-12-05", 5);
  assert.equal(sync.pending, 0);
  // New WIB day resets.
  sync = berburu.syncDailyQuota(sync, "2026-12-06", 0);
  assert.deepEqual(berburu.confirmedQuota({ hariIni: 0, perHari: 5 }, sync), { hariIni: 0, perHari: 5 });
});

test("Custom max follows the animal filter, like the budget", () => {
  const zero = berburu.emptyCounts();
  const draft = { ...berburu.parseSavedPlan(null), mode: "custom", celeng: 2, babi: 3, ayam: 0 };
  const progress = { today: zero, forest: zero, quota: { hariIni: 0, perHari: 5 }, filterMode: "ayam" };
  assert.equal(berburu.customMax(draft, progress, "ayam"), 5);
  assert.equal(berburu.customMax(draft, { ...progress, filterMode: "all" }, "ayam"), 0);
});

test("Saved plans with spare ammo fall back to one bullet per animal", () => {
  const plan = berburu.parseSavedPlan(JSON.stringify({ mode: "custom", celeng: 2, peluruPerSatwa: 2 }));
  assert.equal(plan.peluruPerSatwa, 1);
  assert.equal(berburu.planHunting({ ...plan, babi: 0, ayam: 0 }).estimasiPeluru, 2);
});
