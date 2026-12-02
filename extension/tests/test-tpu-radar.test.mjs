import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as tpu from "../src/features/tpu/engine.ts";
import { logsHtml } from "../src/features/tpu/hud.ts";
import { runModule } from "./helpers/bundle.mjs";

describe("TPU & Pusaka Mbah Rukmi Radar Engine", () => {
  it("BENDA_TPU contains exactly 12 official objects (7 inside, 5 outside)", () => {
    assert.strictEqual(tpu.BENDA_TPU.length, 12);
    const inside = tpu.BENDA_TPU.filter(b => !b.luar);
    const outside = tpu.BENDA_TPU.filter(b => b.luar);
    assert.strictEqual(inside.length, 7, "Inside house must be 7 objects");
    assert.strictEqual(outside.length, 5, "Outside yard must be 5 objects");

    const expectedInsideIds = ["dipan", "lemari", "peti", "tungku", "gentong", "meja", "bale"];
    const expectedOutsideIds = ["tong", "kayu", "kandang", "lesung", "sumur"];

    for (const id of expectedInsideIds) {
      assert.ok(inside.some(b => b.id === id), `Missing inside object: ${id}`);
    }
    for (const id of expectedOutsideIds) {
      assert.ok(outside.some(b => b.id === id), `Missing outside object: ${id}`);
    }
  });

  it("Bounding boxes and interaction coordinates match game module specs", () => {
    const sumur = tpu.BENDA_TPU.find(b => b.id === "sumur");
    assert.ok(sumur);
    assert.strictEqual(sumur.kotak.x0, 38.55);
    assert.strictEqual(sumur.kotak.x1, 40.45);
    assert.strictEqual(sumur.kotak.y0, 20.55);
    assert.strictEqual(sumur.kotak.y1, 22.45);

    const lemari = tpu.BENDA_TPU.find(b => b.id === "lemari");
    assert.ok(lemari);
    assert.strictEqual(lemari.kotak.x0, 49.55);
    assert.strictEqual(lemari.kotak.x1, 50.3);
  });

  it("distanceToBox accurately computes distance to interactable bounding box", () => {
    const box = { x0: 10, y0: 10, x1: 20, y1: 20 };
    // Inside box
    assert.strictEqual(tpu.distanceToBox(15, 15, box), 0);
    // Directly 2 units above
    assert.strictEqual(tpu.distanceToBox(15, 8, box), 2);
    // Directly 3 units to the right
    assert.strictEqual(tpu.distanceToBox(23, 15, box), 3);
    // Diagonal distance (3, 4 -> 5)
    assert.strictEqual(tpu.distanceToBox(23, 24, box), 5);
  });

  it("checkJamAngker identifies Jam Angker (23:00 - 03:00 WIB) accurately", () => {
    // 23:30 WIB -> Jam Angker
    const d2330 = new Date("2026-11-23T16:30:00Z"); // 16:30 UTC = 23:30 WIB
    const res2330 = tpu.checkJamAngker(d2330);
    assert.strictEqual(res2330.hour, 23);
    assert.strictEqual(res2330.min, 30);
    assert.strictEqual(res2330.isAngker, true);

    // 01:15 WIB -> Jam Angker
    const d0115 = new Date("2026-11-23T18:15:00Z"); // 18:15 UTC = 01:15 WIB
    const res0115 = tpu.checkJamAngker(d0115);
    assert.strictEqual(res0115.hour, 1);
    assert.strictEqual(res0115.isAngker, true);

    // 14:00 WIB -> Bukan Jam Angker
    const d1400 = new Date("2026-11-23T07:00:00Z"); // 07:00 UTC = 14:00 WIB
    const res1400 = tpu.checkJamAngker(d1400);
    assert.strictEqual(res1400.hour, 14);
    assert.strictEqual(res1400.isAngker, false);

    // 22:59 WIB -> Bukan Jam Angker (belum mulai)
    const d2259 = new Date("2026-11-23T15:59:00Z"); // 15:59 UTC = 22:59 WIB
    const res2259 = tpu.checkJamAngker(d2259);
    assert.strictEqual(res2259.hour, 22);
    assert.strictEqual(res2259.isAngker, false);
  });

  it("getOptimalSearchRoute prioritizes logical traversal progression", () => {
    const unsearched = ["gentong", "sumur", "dipan", "tong"];
    const route = tpu.getOptimalSearchRoute([...unsearched]);
    // sumur is first in outside yard, then tong, then dipan, then gentong (inside back kitchen)
    assert.deepStrictEqual(route, ["sumur", "tong", "dipan", "gentong"]);
  });

  it("A* pathfinder navigates from gate through all 12 objects without hitting obstacles or walls", () => {
    const world = tpu.buildTpuWorld();
    assert.strictEqual(world.w, 63);
    assert.strictEqual(world.h, 154);

    // Every standX/standY must be passable and within jarak_geledah (1.1m)
    for (const b of tpu.BENDA_TPU) {
      assert.strictEqual(
        tpu.isTpuPassable(world, b.standX, b.standY, 0.3),
        true,
        `${b.id} stand (${b.standX}, ${b.standY}) must be passable`
      );
      assert.ok(
        tpu.distanceToBox(b.standX, b.standY, b.kotak) <= 1.1,
        `${b.id} stand must be within 1.1m of kotak`
      );
    }

    // Verify full 12-object walking route from gate (31.5, 150.8) sequentially
    const routeIds = tpu.getOptimalSearchRoute(tpu.BENDA_TPU.map(b => b.id));
    let curX = 31.5;
    let curY = 150.8;
    const nav = tpu.createWaypointNavigator();
    for (const id of routeIds) {
      const target = tpu.BENDA_TPU.find(b => b.id === id);
      const res = tpu.findTpuPath(curX, curY, target.standX, target.standY, world);
      assert.strictEqual(res.reachable, true, `Path to ${id} must be reachable`);
      assert.ok(res.points.length >= 2, `Path to ${id} must have waypoints`);

      // Every point along every segment must be collision-free (game radius 0.3m)
      for (let i = 0; i < res.points.length - 1; i++) {
        const a = res.points[i];
        const b = res.points[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(4, Math.ceil(segLen / 0.25));
        for (let s = 1; s < steps; s++) {
          const x = a.x + (b.x - a.x) * (s / steps);
          const y = a.y + (b.y - a.y) * (s / steps);
          assert.strictEqual(
            tpu.isTpuPassable(world, x, y, 0.3),
            true,
            `Path to ${id} collided at (${x.toFixed(2)}, ${y.toFixed(2)})`
          );
        }
      }

      // Also verify the waypoint navigator returns a valid next point
      const wp = nav.next(curX, curY, target);
      assert.ok(typeof wp.x === "number" && typeof wp.y === "number");

      curX = target.standX;
      curY = target.standY;
    }
  });
});

describe("TPU helper murni", () => {
  it("parseTpuPosition menolak detail event yang tidak valid", () => {
    assert.deepStrictEqual(tpu.parseTpuPosition({ x: 1, y: 2, yaw: 0.5 }), { x: 1, y: 2, yaw: 0.5 });
    assert.deepStrictEqual(tpu.parseTpuPosition({ x: 1, y: 2, yaw: "a" }), { x: 1, y: 2, yaw: 0 });
    assert.strictEqual(tpu.parseTpuPosition({ x: "1", y: 2 }), null);
    assert.strictEqual(tpu.parseTpuPosition({ x: NaN, y: 2 }), null);
    assert.strictEqual(tpu.parseTpuPosition(null), null);
  });

  it("nextTargetId, nearestBenda, dan evaluateStuck", () => {
    assert.strictEqual(tpu.nextTargetId(new Set()), "sumur");
    assert.strictEqual(tpu.nextTargetId(new Set(["sumur", "lesung"])), "kandang");
    assert.strictEqual(tpu.nextTargetId(new Set(tpu.BENDA_TPU.map((b) => b.id))), null);

    const near = tpu.nearestBenda(39.5, 20.0, new Set(["sumur"]));
    assert.strictEqual(near.id, "sumur");
    assert.strictEqual(near.sudah, true);
    assert.ok(near.dist <= 1.1);

    assert.strictEqual(tpu.evaluateStuck(0.5, 9999, true), "moved");
    assert.strictEqual(tpu.evaluateStuck(0.1, 3600, false), "nudge");
    assert.strictEqual(tpu.evaluateStuck(0.1, 2000, true), "replan");
    assert.strictEqual(tpu.evaluateStuck(0.1, 2000, false), "wait");
  });

  it("navigator menghitung ulang rute saat target berpindah", () => {
    let calls = 0;
    const nav = tpu.createWaypointNavigator((sx, sy, gx, gy) => {
      calls++;
      return { points: [{ x: sx, y: sy }, { x: gx, y: gy }], reachable: true };
    });
    assert.deepStrictEqual(nav.next(0, 0, { standX: 5, standY: 0 }), { x: 5, y: 0 });
    nav.next(1, 0, { standX: 5, standY: 0 });
    assert.strictEqual(calls, 1);
    nav.next(1, 0, { standX: 5, standY: 3 });
    assert.strictEqual(calls, 2);
    nav.reset();
    assert.strictEqual(nav.hasPath, false);
  });

  it("log HUD di-escape", () => {
    assert.strictEqual(logsHtml([]), "<span>Belum ada aktivitas</span>");
    assert.strictEqual(logsHtml(["<img src=x>"]), "<div>&lt;img src=x&gt;</div>");
  });
});

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

describe("TPU runtime", () => {
  it("start() memasang listener/loop/observer; auto-geledah mode kilat; stop() melepas semuanya", () => {
    let seq = 0;
    const live = new Map();
    const win = fakeTarget();
    const events = [];
    win.dispatchEvent = (ev) => {
      events.push({ type: ev.type, detail: ev.detail });
      for (const fn of [...(win.listeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    };
    const removed = [];
    const appended = [];
    const sub = new Map();
    const el = (sel) => {
      if (!sub.has(sel)) {
        sub.set(sel, {
          ...fakeTarget(), style: {}, dataset: {}, textContent: "", innerHTML: "", hidden: false, isConnected: true,
          offsetWidth: 0, offsetHeight: 0, setAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 350, height: 300 })
        });
      }
      return sub.get(sel);
    };
    const root = {
      ...fakeTarget(), id: "", style: {}, dataset: {}, innerHTML: "", isConnected: true, offsetWidth: 0, offsetHeight: 0,
      setAttribute() {}, querySelector: el, remove() { removed.push(this.id); }, contains: () => false
    };
    const dom = new Set(['[data-testid="jelajah-tpu"], [data-testid="tpu-panel"]']);
    let observers = 0;
    const sandbox = {
      console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
      window: win,
      document: {
        ...fakeTarget(), readyState: "complete", documentElement: {},
        body: { appendChild(c) { appended.push(c); return c; }, style: {} },
        createElement: () => root,
        querySelector: (sel) => (dom.has(sel) ? {} : null)
      },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      MutationObserver: class { observe() { observers++; } disconnect() { observers--; } },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
      setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearInterval: (h) => live.delete(h),
      setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearTimeout: (h) => live.delete(h)
    };
    const stop = runModule("features/tpu/content.ts", sandbox).start();
    assert.deepStrictEqual([...win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort(), ["ks_tpu_data_update", "resize"], "posisi live + jepit HUD saat resize");
    assert.deepStrictEqual([...live.values()].map((t) => t.ms), [100]);
    assert.strictEqual(observers, 1);
    assert.deepStrictEqual(appended, [root]);
    assert.strictEqual(root.style.display, "block", "HUD tampil di halaman TPU");

    // Posisi palsu diabaikan; posisi valid dipakai.
    win.dispatchEvent({ type: "ks_tpu_data_update", detail: { x: "1", y: 2 } });
    win.dispatchEvent({ type: "ks_tpu_data_update", detail: { x: 31.5, y: 150.8, yaw: 0 } });

    el("#ks-btn-auto-geledah").onclick({ preventDefault() {}, stopPropagation() {} });
    const loop = [...live.values()][0].fn;
    loop(); // IDLE -> target sumur
    assert.strictEqual(el("#ks-item-sumur").dataset.state, "target");
    loop(); // terlalu cepat (< 150 ms): tidak ada aksi
    assert.ok(!events.some((e) => e.type === "ks_tpu_teleport"));

    stop();
    assert.strictEqual(win.count(), 0, "listener window dilepas");
    assert.strictEqual(live.size, 0, "loop dihentikan");
    assert.strictEqual(observers, 0, "observer diputus");
    assert.deepStrictEqual(removed, ["ks-tpu-hud-panel"]);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(events.at(-1))), { type: "ks_tpu_set_stick", detail: { turn: 0, forward: 0 } }, "stick dilepas");
  });
});
