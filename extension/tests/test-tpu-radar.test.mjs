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

  it("peta mengikuti modul 437156 live: pos jaga utuh, cungkup menyusut 0.9 m", () => {
    const world = tpu.buildTpuWorld();
    // Pos jaga {38,146.2,42.6,150.2} masuk kisi tanpa susut (bundle live 2026-12-03).
    assert.strictEqual(tpu.isTpuPassable(world, 38.2, 146.4, 0), false);
    assert.strictEqual(tpu.isTpuPassable(world, 42.4, 150.0, 0), false);
    // Cungkup {10.2,115.9,13.8,120.1} menyusut 0.9 m: tepinya bisa dilewati, intinya tidak.
    assert.strictEqual(tpu.isTpuPassable(world, 10.4, 116.1, 0), true);
    assert.strictEqual(tpu.isTpuPassable(world, 12, 118, 0), false);
  });

  it("titik berdiri tiap benda membuat game memilih benda itu (terdekat dalam jarak_geledah 1.1 m)", () => {
    for (const b of tpu.BENDA_TPU) {
      const terdekat = tpu.BENDA_TPU
        .map((o) => ({ id: o.id, d: tpu.distanceToBox(b.standX, b.standY, o.kotak) }))
        .filter((o) => o.d <= 1.1)
        .sort((x, y) => x.d - y.d)[0];
      assert.strictEqual(terdekat?.id, b.id, `stand ${b.id} memilih ${terdekat?.id}`);
    }
  });

  /**
   * Port step() scene 3vnvj5vtantkf.js (bundle live 2026-12-03): belok halus, 1.85 m/s, geser per sumbu
   * dengan E(margin 0.3); kamera ikut arah jalan 1.6 rad/s kecuali ikutAt ditahan (bridge menahannya).
   * Kembalikan jumlah frame "menabrak" (gerak penuh ditolak E) dan apakah tiba di ke-12 benda.
   */
  function simulasiJalan({ kameraIkut }) {
    const world = tpu.buildTpuWorld();
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const me = { x: world.gerbang.x, y: world.h - 3.2, h: Math.PI, v: 0 };
    let yaw = Math.PI;
    const dt = 1 / 60;
    const nav = tpu.createWaypointNavigator();
    const hasil = [];
    for (const id of tpu.getOptimalSearchRoute(tpu.BENDA_TPU.map((b) => b.id))) {
      const target = tpu.BENDA_TPU.find((b) => b.id === id);
      nav.reset();
      let stick = { sx: 0, sy: 0 };
      let arrived = false;
      let tabrak = 0;
      // Posisi & yaw yang dilihat content script tertinggal satu tick bridge (50 ms).
      let lihat = { x: me.x, y: me.y, yaw };
      for (let frame = 0; frame < 60 * 180 && !arrived; frame++) {
        if (frame % 3 === 0) lihat = { x: me.x, y: me.y, yaw };
        if (frame % 6 === 0) {
          if (tpu.arrivedAt(lihat.x, lihat.y, target)) { arrived = true; break; }
          const wp = nav.next(lihat.x, lihat.y, target);
          const s = tpu.calculateStick(wp.x, wp.y, lihat.x, lihat.y, lihat.yaw);
          stick = { sx: s.sx, sy: s.sy };
        }
        const r = Math.min(1, Math.hypot(stick.sx, stick.sy));
        let l = 0;
        if (r > 0.08) {
          me.h += wrap(yaw - Math.atan2(stick.sx, stick.sy) - me.h) * Math.min(1, 10 * dt);
          l = 1.85 * r;
        }
        me.v += (l - me.v) * Math.min(1, 6 * dt);
        if (me.v > 0.02) {
          const ax = Math.sin(me.h) * me.v * dt;
          const ay = Math.cos(me.h) * me.v * dt;
          if (tpu.isTpuPassable(world, me.x + ax, me.y + ay)) { me.x += ax; me.y += ay; }
          else {
            tabrak++;
            if (tpu.isTpuPassable(world, me.x + ax, me.y)) me.x += ax;
            else if (tpu.isTpuPassable(world, me.x, me.y + ay)) me.y += ay;
            else me.v *= 0.5;
          }
        }
        if (kameraIkut && me.v > 0.3) {
          const a = wrap(me.h - yaw);
          if (Math.abs(a) < 2.4) yaw += a * Math.min(1, 1.6 * dt);
        }
      }
      // Aturan game: benda terdekat dengan jarak <= jarak_geledah 1.1 m.
      const pilihan = tpu.BENDA_TPU
        .map((o) => ({ id: o.id, d: tpu.distanceToBox(me.x, me.y, o.kotak) }))
        .filter((o) => o.d <= 1.1)
        .sort((x, y) => x.d - y.d)[0];
      hasil.push({ id, arrived, tabrak, pilihan: pilihan?.id, x: me.x, y: me.y });
    }
    return hasil;
  }

  for (const kameraIkut of [false, true]) {
    it(`simulasi fisika step() game (kamera ikut: ${kameraIkut}): ke-12 benda tanpa menabrak tembok/nisan`, () => {
      for (const h of simulasiJalan({ kameraIkut })) {
        assert.ok(h.arrived, `tidak sampai ke ${h.id}; berhenti di (${h.x.toFixed(2)}, ${h.y.toFixed(2)})`);
        assert.strictEqual(h.pilihan, h.id, `tiba dekat ${h.id} tapi game memilih ${h.pilihan}`);
        // Toleransi kecil: gesekan sesaat di ujung lengkungan, bukan menempel ke tembok.
        assert.ok(h.tabrak <= 6, `menabrak rintangan ${h.tabrak} frame menuju ${h.id}`);
      }
    });
  }

  it("navigator tidak pernah memberi waypoint yang terhalang tembok/nisan dari posisi pemain", () => {
    const world = tpu.buildTpuWorld();
    const nav = tpu.createWaypointNavigator();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let dicek = 0;
    for (let i = 0; i < 400; i++) {
      const px = 1 + rnd() * 61;
      const py = 1 + rnd() * 152;
      if (!tpu.isTpuPassable(world, px, py)) continue;
      const target = tpu.BENDA_TPU[i % tpu.BENDA_TPU.length];
      nav.reset();
      const wp = nav.next(px, py, target);
      if (Math.hypot(wp.x - px, wp.y - py) < 0.05) continue;
      dicek++;
      assert.ok(tpu.hasTpuClearLine(world, px, py, wp.x, wp.y, 0.3),
        `waypoint (${wp.x.toFixed(2)}, ${wp.y.toFixed(2)}) terhalang dari (${px.toFixed(2)}, ${py.toFixed(2)})`);
    }
    assert.ok(dicek > 100);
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
