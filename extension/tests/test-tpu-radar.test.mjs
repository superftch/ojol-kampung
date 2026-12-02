import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tpuModulePath = path.resolve(__dirname, "../src/features/tpu/content.js");

// Import modul tpu.js via dynamic ESM import
const tpu = (await import(tpuModulePath)).default;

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

      // Also verify getNextWaypoint returns a valid next point
      const wp = tpu.getNextWaypoint(curX, curY, target);
      assert.ok(typeof wp.x === "number" && typeof wp.y === "number");

      curX = target.standX;
      curY = target.standY;
    }
  });
});
