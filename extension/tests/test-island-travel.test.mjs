import test from "node:test";
import assert from "node:assert/strict";
import {
  ISLAND_HARBOUR, buildStayMarker, createIslandTravel, homePlotId, resetTravelForTests, validIslandMarker
} from "../src/shared/island-travel.ts";
import { DIVING_DESTINATION } from "../src/features/diving/travel.ts";
import { FOREST_DESTINATIONS } from "../src/features/berburu/travel.ts";

test.beforeEach(() => resetTravelForTests());

function fakeDeps({ diPulau = false, arriveAfter = 1 } = {}) {
  const calls = [];
  let posted = false;
  let checks = 0;
  return {
    calls,
    deps: {
      async get(path) {
        calls.push(["GET", path]);
        if (path === "/api/diving") { checks++; return { aktif: true, diPulau: diPulau || (posted && checks > arriveAfter) }; }
        if (path.startsWith("/api/berburu")) return { diTempat: path.endsWith("buru-seberang") ? diPulau : !diPulau };
        return { tarif: path === "/api/kapal" ? 2 : 5 };
      },
      async post(path, body) { calls.push(["POST", path, body]); posted = true; return { until: "x" }; },
      navigate(path) { calls.push(["NAV", path]); },
      uuid: () => "rid-1",
      sleep: async () => {}
    }
  };
}

test("Diving: already on Pulau Seberang opens /diving without a boat or plane", async () => {
  const { deps, calls } = fakeDeps({ diPulau: true });
  const t = createIslandTravel([DIVING_DESTINATION], deps, () => {});
  await t.choose("diving");
  assert.deepEqual(calls, [["GET", "/api/diving"], ["NAV", "/diving"]]);
});

test("Diving: on the mainland offers a ticket, sails only after accept, opens /diving on arrival", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 2 });
  const t = createIslandTravel([DIVING_DESTINATION], deps, () => {}, { pollMs: 1, maxWaitMs: 50 });
  await t.choose("diving");
  assert.equal(t.state.kind, "offer");
  assert.ok(!calls.some((c) => c[0] === "POST"));
  await t.accept("pesawat");
  assert.deepEqual(calls.find((c) => c[0] === "POST"), ["POST", "/api/pesawat", { from: "sebelah", to: "pulau-seberang", rid: "rid-1" }]);
  assert.deepEqual(calls.at(-1), ["NAV", "/diving"]);
});

test("Diving: missing diPulau is an error, never a ticket offer", async () => {
  const calls = [];
  const deps = { ...fakeDeps().deps, async get(path) { calls.push(path); return { aktif: true }; } };
  const t = createIslandTravel([DIVING_DESTINATION], deps, () => {});
  await t.choose("diving");
  assert.equal(t.state.kind, "error");
  assert.deepEqual(calls, ["/api/diving"]);
});

test("Berburu: on Pulau Seberang the island forest opens directly; the mainland forest offers the way back", async () => {
  const { deps, calls } = fakeDeps({ diPulau: true });
  const t = createIslandTravel(FOREST_DESTINATIONS, deps, () => {});
  await t.choose("buru-seberang");
  assert.deepEqual(calls.at(-1), ["NAV", "/berburu?hutan=buru-seberang"]);
  assert.ok(!calls.some((c) => c[0] === "POST"));
  const back = createIslandTravel(FOREST_DESTINATIONS, deps, () => {});
  await back.choose("buru-curug");
  assert.equal(back.state.kind, "offer");
  await back.accept("kapal");
  assert.deepEqual(calls.find((c) => c[0] === "POST")?.[2], { from: "pulau-seberang", to: "pantai", rid: "rid-1" });
});

test("A paid trip to Pulau Seberang is shared: Diving waits instead of offering a second ticket", async () => {
  const forest = fakeDeps({ arriveAfter: 1000 });
  let alive = true;
  const t = createIslandTravel(FOREST_DESTINATIONS, { ...forest.deps, alive: () => alive, sleep: async () => { alive = false; } }, () => {}, { pollMs: 1, maxWaitMs: 1000 });
  await t.choose("buru-seberang");
  await t.accept("kapal");
  assert.equal(forest.calls.filter((c) => c[0] === "POST").length, 1);

  const diving = fakeDeps({ arriveAfter: 1000 });
  const d = createIslandTravel([DIVING_DESTINATION], diving.deps, () => {}, { pollMs: 1, maxWaitMs: 2 });
  await d.choose("diving");
  assert.ok(!diving.calls.some((c) => c[0] === "POST" || c[1] === "/api/kapal"), "no second ticket");
  assert.equal(d.state.kind, "slow");
});

test("A stale offer re-checks the location before buying (no second ticket after arriving another way)", async () => {
  let diPulau = false;
  const calls = [];
  const deps = {
    async get(path) { calls.push(path); return path === "/api/diving" ? { diPulau } : { tarif: 2 }; },
    async post() { calls.push("POST"); },
    navigate(path) { calls.push(`NAV ${path}`); },
    uuid: () => "rid", sleep: async () => {}
  };
  const t = createIslandTravel([DIVING_DESTINATION], deps, () => {});
  await t.choose("diving");
  assert.equal(t.state.kind, "offer");
  diPulau = true;
  await t.accept("kapal");
  assert.ok(!calls.includes("POST"));
  assert.equal(calls.at(-1), "NAV /diving");
});

test("A 5xx purchase response keeps the trip lock; a 4xx releases it", async () => {
  const mk = (status) => ({ ...fakeDeps().deps, async post() { throw Object.assign(new Error("x"), { status, data: { error: "x" } }); } });
  const a = createIslandTravel([DIVING_DESTINATION], mk(502), () => {}, { pollMs: 1, maxWaitMs: 2 });
  await a.choose("diving");
  await a.accept("kapal");
  const after5xx = createIslandTravel([DIVING_DESTINATION], fakeDeps().deps, () => {}, { pollMs: 1, maxWaitMs: 2 });
  await after5xx.choose("diving");
  assert.notEqual(after5xx.state.kind, "offer");

  resetTravelForTests();
  const b = createIslandTravel([DIVING_DESTINATION], mk(400), () => {});
  await b.choose("diving");
  await b.accept("kapal");
  const after4xx = createIslandTravel([DIVING_DESTINATION], fakeDeps().deps, () => {});
  await after4xx.choose("diving");
  assert.equal(after4xx.state.kind, "offer");
});

test("Stay: arrived() runs after a paid trip lands, before the page opens", async () => {
  const { deps, calls } = fakeDeps({ arriveAfter: 2 });
  const t = createIslandTravel([DIVING_DESTINATION], { ...deps, arrived: (dest) => { calls.push(["ARRIVED", dest.id]); } }, () => {}, { pollMs: 1, maxWaitMs: 50 });
  await t.choose("diving");
  await t.accept("kapal");
  assert.deepEqual(calls.slice(-2), [["ARRIVED", "diving"], ["NAV", "/diving"]]);
});

test("Stay: no arrived() when already on the island, and a failing arrived() still opens the page", async () => {
  const here = fakeDeps({ diPulau: true });
  let called = false;
  await createIslandTravel([DIVING_DESTINATION], { ...here.deps, arrived: () => { called = true; } }, () => {}).choose("diving");
  assert.equal(called, false);
  assert.deepEqual(here.calls.at(-1), ["NAV", "/diving"]);

  const trip = fakeDeps({ arriveAfter: 1 });
  const t = createIslandTravel([DIVING_DESTINATION], { ...trip.deps, arrived: async () => { throw new Error("no me"); } }, () => {}, { pollMs: 1, maxWaitMs: 50 });
  await t.choose("diving");
  await t.accept("pesawat");
  assert.deepEqual(trip.calls.at(-1), ["NAV", "/diving"]);
});

test("Stay marker copies the game's arrival target at the Pulau Seberang harbour", () => {
  const m = buildStayMarker("P1-R01", 1000);
  assert.equal(m.plot, "P1-R01");
  assert.equal(m.until, 1000 + 6 * 60 * 60 * 1000);
  assert.deepEqual(m.t.door, ISLAND_HARBOUR);
  assert.equal(m.t.place, "pelabuhan:pulau-seberang");
  assert.deepEqual(m.t.open, { kind: "jalan", id: "pelabuhan:pulau-seberang" });
  const raw = JSON.stringify(m);
  assert.equal(validIslandMarker(raw, "P1-R01", 2000), true);
  assert.equal(validIslandMarker(raw, "P1-R01", m.until + 1), false, "expired marker is overwritten");
  assert.equal(validIslandMarker(raw, "P9-R09", 2000), false, "another account's marker is overwritten");
  assert.equal(validIslandMarker(JSON.stringify({ ...m, t: { door: { x: 120, y: 40 } } }), "P1-R01", 2000), false);
  assert.equal(validIslandMarker(JSON.stringify({ ...m, t: { door: { x: 1500, y: 40 } } }), "P1-R01", 2000), false, "outside the island box");
  assert.equal(validIslandMarker(null, "P1-R01", 2000), false);
  assert.equal(validIslandMarker("{bad", "P1-R01", 2000), false);
  assert.equal(homePlotId({ home: { plotId: "G46-R02" } }), "G46-R02");
  assert.equal(homePlotId({ home: null }), null);
  assert.equal(homePlotId({ home: { plotId: 42 } }), 42);
  assert.equal(homePlotId({ home: { plotId: "" } }), null);
  assert.equal(homePlotId(null), null);
});
