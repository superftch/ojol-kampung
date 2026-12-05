import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";

function makeBridgeEnv() {
  const listeners = new Map();
  const dispatched = [];
  const selectCalls = [];
  const pickCalls = [];
  const centerCalls = [];

  const el = {
    __reactFiber$test: {
      memoizedProps: {},
      return: {
        memoizedProps: {
          onSelect: (plotId, coords) => selectCalls.push({ plotId, coords }),
          onPickBusiness: (catalogId) => pickCalls.push(catalogId)
        },
        return: null
      }
    }
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const windowObj = {
    addEventListener(type, fn) {
      const arr = listeners.get(type) ?? [];
      arr.push(fn);
      listeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) ?? [];
      listeners.set(type, arr.filter((x) => x !== fn));
    },
    dispatchEvent(ev) {
      dispatched.push(ev);
      for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    }
  };

  const sandbox = {
    window: windowObj,
    CustomEvent: FakeCustomEvent,
    document: {
      querySelector: (sel) => (sel.includes("Peta kampung") || sel === "canvas" ? el : null)
    },
    location: { pathname: "/kampung" }
  };

  return { sandbox, listeners, dispatched, selectCalls, pickCalls, centerCalls, el };
}

test("installUsahaNavigation dispatches onSelect / onPickBusiness via fiber and falls back to village.centerOn", async () => {
  const env = makeBridgeEnv();
  const lifecycle = await import("../src/shared/lifecycle.ts");
  const mod = runModule("features/game-bridge/usaha.ts", env.sandbox);
  const globals = runModule("features/game-bridge/globals.ts", env.sandbox);

  const life = lifecycle.createLifecycle();
  mod.installUsahaNavigation(life);

  env.sandbox.window.dispatchEvent(
    new env.sandbox.CustomEvent("ks_usaha_nav_request", {
      detail: { id: "1", kind: "location", plotId: "K40-U01", x: 42, y: -15 }
    })
  );
  assert.deepEqual(JSON.parse(JSON.stringify(env.selectCalls)), [{ plotId: "K40-U01", coords: { x: 42, y: -15 } }]);
  assert.equal(env.dispatched.at(-1)?.type, "ks_usaha_nav_result");
  assert.equal(env.dispatched.at(-1)?.detail?.ok, true);
  assert.equal(env.dispatched.at(-1)?.detail?.mode, "select");

  env.sandbox.window.dispatchEvent(
    new env.sandbox.CustomEvent("ks_usaha_nav_request", {
      detail: { id: "2", kind: "pick_business", catalogId: "toko-pancing" }
    })
  );
  assert.deepEqual(JSON.parse(JSON.stringify(env.pickCalls)), ["toko-pancing"]);
  assert.equal(env.dispatched.at(-1)?.detail?.ok, true);

  // Fallback ke village.centerOn bila fiber callback tidak ditemukan
  env.el.__reactFiber$test.return.memoizedProps = {};
  globals.setInstance("village", {
    centerOn: (x, y) => env.centerCalls.push({ x, y })
  });
  env.sandbox.window.dispatchEvent(
    new env.sandbox.CustomEvent("ks_usaha_nav_request", {
      detail: { id: "3", kind: "location", plotId: "P17-D04", x: 113, y: -23 }
    })
  );
  assert.deepEqual(JSON.parse(JSON.stringify(env.centerCalls)), [{ x: 113, y: -23 }]);
  assert.equal(env.dispatched.at(-1)?.detail?.ok, true);
  assert.equal(env.dispatched.at(-1)?.detail?.mode, "center");

  life.dispose();
  assert.equal((env.listeners.get("ks_usaha_nav_request") ?? []).length, 0);
});

test("installUsahaNavigation falls back to world.plots + onSelect when onPickBusiness is not mounted", async () => {
  const env = makeBridgeEnv();
  env.el.__reactFiber$test.return.memoizedProps = {
    onSelect: (plotId, coords) => env.selectCalls.push({ plotId, coords }),
    me: { home: { x: 10, y: 10 } },
    world: {
      plots: [
        { id: "A01-U01", k: "U", s: "O", x: 12, y: 10 },
        { id: "B02-U02", k: "U", s: "A", x: 15, y: 12 },
        { id: "C03-U03", k: "U", s: "A", x: 90, y: 90 },
        { id: "P17-D01", k: "U", s: "A", x: 113, y: -23 }
      ]
    }
  };
  const lifecycle = await import("../src/shared/lifecycle.ts");
  const mod = runModule("features/game-bridge/usaha.ts", env.sandbox);
  const life = lifecycle.createLifecycle();
  mod.installUsahaNavigation(life);

  env.sandbox.window.dispatchEvent(
    new env.sandbox.CustomEvent("ks_usaha_nav_request", {
      detail: { id: "4", kind: "pick_business", catalogId: "warung", footprint: { w: 1, h: 1 } }
    })
  );
  assert.deepEqual(JSON.parse(JSON.stringify(env.selectCalls)), [{ plotId: "B02-U02", coords: { x: 15, y: 12 } }]);
  assert.equal(env.dispatched.at(-1)?.detail?.ok, true);
  assert.equal(env.dispatched.at(-1)?.detail?.plotId, "B02-U02");

  env.sandbox.window.dispatchEvent(
    new env.sandbox.CustomEvent("ks_usaha_nav_request", {
      detail: { id: "5", kind: "pick_business", catalogId: "kapal-nelayan", footprint: { w: 1, h: 1 }, zone: "dermaga" }
    })
  );
  assert.deepEqual(JSON.parse(JSON.stringify(env.selectCalls.at(-1))), { plotId: "P17-D01", coords: { x: 113, y: -23 } });

  life.dispose();
});
