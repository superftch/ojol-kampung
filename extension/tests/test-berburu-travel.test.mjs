import test from "node:test";
import assert from "node:assert/strict";
import * as travel from "../src/features/berburu/travel.ts";
import { createForestTravel, errorMessage, resetTravelForTests } from "../src/features/berburu/notice.ts";
import * as berburu from "../src/features/berburu/engine.ts";
import { planSummaryHtml } from "../src/features/berburu/hud.ts";

test("forest status and transit tariff parsing (untrusted server data)", () => {
  assert.deepEqual(travel.parseForestStatus({ hariIni: 3, perHari: 5, kuota: { "babi-hutan": 2, celeng: 0 }, diTempat: false }),
    { hariIni: 3, perHari: 5, sisaCeleng: 0, sisaBabi: 2, diTempat: false, sesi: null });
  assert.deepEqual(travel.parseForestStatus({ hariIni: "3", kuota: null }),
    { hariIni: null, perHari: null, sisaCeleng: null, sisaBabi: null, diTempat: null, sesi: null });
  const st = travel.parseForestStatus({ sesi: { hutan: "buru-curug", hangus: "2026-12-05T10:00:00.000Z" } });
  const t0 = Date.parse("2026-12-05T09:00:00.000Z");
  assert.equal(travel.permitActive(st, "buru-curug", t0), true, "paid permit for this forest still valid");
  assert.equal(travel.permitActive(st, "buru-seberang", t0), false, "permit for another forest");
  assert.equal(travel.permitActive(st, "buru-curug", t0 + 2 * 3600_000), false, "expired");
  assert.equal(travel.parseForestStatus(null), null);
  assert.equal(travel.parseTarif({ tarif: 0, kades: true }, "kapal"), 0);
  assert.equal(travel.parseTarif({ tarif: "x" }, "pesawat"), 5);
  assert.equal(travel.parseTarif(null, "kapal"), 2);
  assert.deepEqual(travel.travelRoute("kapal", "pulau-seberang"), { from: "pantai", to: "pulau-seberang" });
  assert.deepEqual(travel.travelRoute("pesawat", "pulau-seberang"), { from: "sebelah", to: "pulau-seberang" });
  assert.deepEqual(travel.travelRoute("kapal", "kampung-sebelah"), { from: "pulau-seberang", to: "pantai" });
  assert.equal(travel.forestFromSearch("?hutan=buru-seberang")?.desa, "pulau-seberang");
  assert.equal(travel.forestFromSearch("?hutan=constructor"), null);
});

test.beforeEach(() => resetTravelForTests());

function fakeDeps({ here = false, arriveAfter = 1, postError = null, netError = false } = {}) {
  const calls = [];
  let checks = 0;
  let posted = false;
  return {
    calls,
    deps: {
      async get(path) {
        calls.push(["GET", path]);
        if (path.startsWith("/api/berburu")) {
          checks++;
          return { hariIni: 0, perHari: 5, kuota: {}, diTempat: here || (posted && checks > arriveAfter) };
        }
        return { tarif: path === "/api/kapal" ? 2 : 5 };
      },
      async post(path, body) {
        calls.push(["POST", path, body]);
        if (netError) throw new Error("Failed to fetch");
        if (postError) throw Object.assign(new Error("HTTP 400"), { data: { error: { message: postError } } });
        posted = true;
        return { until: "x" };
      },
      navigate(path) { calls.push(["NAV", path]); },
      uuid: () => "rid-1",
      sleep: async () => {}
    }
  };
}

test("Go to forest: already there navigates straight away, no ticket", async () => {
  const { deps, calls } = fakeDeps({ here: true });
  const t = createForestTravel(deps, () => {});
  await t.choose("buru-curug");
  assert.deepEqual(calls.at(-1), ["NAV", "/berburu?hutan=buru-curug"]);
  assert.ok(!calls.some((c) => c[0] === "POST"));
});

test("Go to forest on the island: offer first, buy only after accept, then open the forest on arrival", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 2 });
  const states = [];
  const t = createForestTravel(deps, (s) => states.push(s.kind), { pollMs: 1, maxWaitMs: 50 });
  await t.choose("buru-seberang");
  assert.equal(t.state.kind, "offer");
  assert.deepEqual(t.state.tarif, { kapal: 2, pesawat: 5 });
  assert.ok(!calls.some((c) => c[0] === "POST"), "no purchase before the user accepts");

  await t.accept("kapal");
  assert.deepEqual(calls.find((c) => c[0] === "POST"), ["POST", "/api/kapal", { from: "pantai", to: "pulau-seberang", rid: "rid-1" }]);
  assert.deepEqual(calls.at(-1), ["NAV", "/berburu?hutan=buru-seberang"]);
  assert.deepEqual(states, ["checking", "offer", "travelling", "arrived"]);
});

test("Go to forest: cancel never buys; server errors are shown", async () => {
  const a = fakeDeps();
  const t = createForestTravel(a.deps, () => {});
  await t.choose("buru-seberang");
  t.cancel();
  await t.accept("pesawat");
  assert.ok(!a.calls.some((c) => c[0] === "POST"));

  const b = fakeDeps({ postError: "Koinmu kurang." });
  const t2 = createForestTravel(b.deps, () => {});
  await t2.choose("buru-seberang");
  await t2.accept("pesawat");
  assert.equal(t2.state.kind, "error");
  assert.match(t2.state.message, /Couldn't travel\. Koinmu kurang\./);
  assert.ok(!b.calls.some((c) => c[0] === "NAV"));
  assert.equal(errorMessage({ data: { error: "x".repeat(500) } }).length, 200);
});

test("Planner uses the server's remaining Celeng/Babi for this forest and the strictest limit wins", () => {
  const zero = berburu.emptyCounts();
  const best = berburu.parseSavedPlan(null);
  const b = berburu.huntBudget(best, { today: zero, forest: zero, quota: { hariIni: 0, perHari: 5 }, forestLeft: { celeng: 0, babi: 2 } });
  assert.deepEqual(b.remaining, { ...zero, babi: 2, ayam: 3 });
  assert.equal(b.capped.celeng, true);
  // Server says 2 Celeng left but the local tally already has 2 here: stay at 0.
  const strict = berburu.huntBudget(best, { today: zero, forest: { ...zero, celeng: 2 }, quota: { hariIni: 2, perHari: 5 }, forestLeft: { celeng: 2 } });
  assert.equal(strict.remaining.celeng, 0);
});

test("Planner defaults to Best value and the estimate lists the planned animals", () => {
  assert.equal(berburu.parseSavedPlan(JSON.stringify({ celeng: 1, babi: 4 })).mode, "best");
  assert.equal(berburu.parseSavedPlan(JSON.stringify({ mode: "custom" })).mode, "custom");
  const html = planSummaryHtml(berburu.planHunting({ celeng: 2, babi: 3, pakaiIzin: true }));
  assert.match(html, /Sell value · 5 animals/);
  assert.match(planSummaryHtml(berburu.planHunting({ pakaiIzin: true })), /Nothing left to hunt today\./);
});

test("Ticket is bought at most once even with two views / double clicks", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 1 });
  const a = createForestTravel(deps, () => {}, { pollMs: 1, maxWaitMs: 20 });
  const b = createForestTravel(deps, () => {}, { pollMs: 1, maxWaitMs: 20 });
  await a.choose("buru-seberang");
  await b.choose("buru-seberang");
  await Promise.all([a.accept("kapal"), a.accept("kapal"), b.accept("pesawat")]);
  assert.equal(calls.filter((c) => c[0] === "POST").length, 1);
});

test("Polling stops once the view is gone", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 1000 });
  let alive = true;
  const t = createForestTravel({ ...deps, alive: () => alive, sleep: async () => { alive = false; } }, () => {}, { pollMs: 1, maxWaitMs: 1000 });
  await t.choose("buru-seberang");
  await t.accept("kapal");
  assert.ok(calls.filter((c) => c[1]?.startsWith?.("/api/berburu")).length <= 3);
  assert.ok(!calls.some((c) => c[0] === "NAV"));
});

test("Custom planner inputs follow hunting rules (per-forest limits and today's slots)", () => {
  const zero = berburu.emptyCounts();
  const draft = { ...berburu.parseSavedPlan(null), mode: "custom", celeng: 5, babi: 5, ayam: 5, tupai: 5, tikus: 5 };
  const fresh = { today: zero, forest: zero, quota: { hariIni: 0, perHari: 5 } };
  assert.equal(berburu.customMax({ ...draft, babi: 0, ayam: 0 }, fresh, "celeng"), 2, "Celeng: forest limit 2");
  assert.equal(berburu.customMax({ ...draft, babi: 0, ayam: 0 }, { ...fresh, forestLeft: { celeng: 1 } }, "celeng"), 1, "server says 1 Celeng left");
  assert.equal(berburu.customMax({ ...draft, celeng: 2, ayam: 0 }, fresh, "babi"), 3, "5 slots − 2 Celeng = 3 Babi");
  assert.equal(berburu.customMax(draft, fresh, "tupai"), 0, "pests are not planned");
  const b = berburu.huntBudget(draft, fresh);
  assert.equal(b.total, 5, "all-5 draft never exceeds today's 5 slots");
  assert.deepEqual(b.remaining, { ...zero, celeng: 2, babi: 3 });
  const full = berburu.huntBudget(draft, { ...fresh, quota: { hariIni: 5, perHari: 5 } });
  const html = planSummaryHtml(berburu.planHunting({ ...draft, ...full.plan }), { notice: full.doneReason });
  assert.match(html, /Daily quota reached \(5\/5\)/);
  assert.doesNotMatch(html, /Choose at least 1 target animal|Estimated profit/);
  assert.match(planSummaryHtml(berburu.planHunting({ celeng: 1, pakaiIzin: false }), { permitActive: true }), /<dt>Permit<\/dt><dd>Paid<\/dd>/);
});

test("A paid trip survives a remounted view: the new view waits instead of offering a second ticket", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 1000 });
  let alive = true;
  const first = createForestTravel({ ...deps, alive: () => alive, sleep: async () => { alive = false; } }, () => {}, { pollMs: 1, maxWaitMs: 1000 });
  await first.choose("buru-seberang");
  await first.accept("kapal");
  assert.equal(calls.filter((c) => c[0] === "POST").length, 1);

  const fresh = fakeDeps({ here: false });
  let checks = 0;
  const second = createForestTravel({ ...fresh.deps, sleep: async () => { checks++; } }, () => {}, { pollMs: 1, maxWaitMs: 3 });
  await second.choose("buru-seberang");
  assert.ok(!fresh.calls.some((c) => c[0] === "POST"), "no second purchase");
  assert.ok(!fresh.calls.some((c) => c[1] === "/api/kapal" || c[1] === "/api/pesawat"), "no new ticket offer");
  assert.equal(second.state.kind, "slow");
  assert.ok(checks > 0);
});

test("Lost POST response keeps the trip lock; a server rejection releases it", async () => {
  const lost = fakeDeps({ netError: true });
  const t = createForestTravel(lost.deps, () => {}, { pollMs: 1, maxWaitMs: 2 });
  await t.choose("buru-seberang");
  await t.accept("kapal");
  assert.equal(t.state.kind, "error");
  const again = fakeDeps();
  const t2 = createForestTravel(again.deps, () => {}, { pollMs: 1, maxWaitMs: 2 });
  await t2.choose("buru-seberang");
  assert.notEqual(t2.state.kind, "offer", "ticket may already be bought: do not offer another");

  resetTravelForTests();
  const rejected = fakeDeps({ postError: "Koinmu kurang." });
  const t3 = createForestTravel(rejected.deps, () => {});
  await t3.choose("buru-seberang");
  await t3.accept("kapal");
  const t4 = createForestTravel(fakeDeps().deps, () => {});
  await t4.choose("buru-seberang");
  assert.equal(t4.state.kind, "offer");
});

test("Arrival needs an explicit diTempat from the server", async () => {
  const calls = [];
  const deps = {
    async get(path) { calls.push(path); return path.startsWith("/api/berburu") ? { hariIni: 0 } : { tarif: 2 }; },
    async post() { throw new Error("must not buy"); },
    navigate(path) { calls.push(`NAV ${path}`); },
    uuid: () => "rid",
    sleep: async () => {}
  };
  const t = createForestTravel(deps, () => {});
  await t.choose("buru-seberang");
  assert.equal(t.state.kind, "error");
  assert.ok(!calls.some((c) => c.startsWith("NAV")));
  assert.ok(!calls.includes("/api/kapal"), "no ticket offer without a confirmed location");
});

test("No requests after the view is gone mid-check", async () => {
  const calls = [];
  let alive = true;
  const deps = {
    async get(path) { calls.push(path); alive = false; return { diTempat: false }; },
    async post() { calls.push("POST"); },
    navigate() { calls.push("NAV"); },
    uuid: () => "rid",
    sleep: async () => {},
    alive: () => alive
  };
  await createForestTravel(deps, () => {}).choose("buru-seberang");
  assert.deepEqual(calls, ["/api/berburu?hutan=buru-seberang"]);
});
