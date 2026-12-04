import test from "node:test";
import assert from "node:assert/strict";
import { createIslandTravel, resetTravelForTests } from "../src/shared/island-travel.ts";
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
