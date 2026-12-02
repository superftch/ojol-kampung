import test from "node:test";
import assert from "node:assert/strict";

import {
  NO_DRAG_SELECTOR, clampDimension, clampPosition, exceedsDragThreshold, parseSavedPosition, parseSavedSize
} from "../src/shared/draggable.ts";

const FULL_HD = { width: 1920, height: 1080 };

test("Draggable HUD (shared/draggable.ts) - posisi, batas layar, dan data tersimpan", async (t) => {
  await t.test("posisi di dalam viewport tidak diubah", () => {
    assert.deepEqual(clampPosition(150, 175, 300, 400, FULL_HD), { left: 150, top: 175 });
  });

  await t.test("koordinat negatif dijepit ke 0", () => {
    assert.deepEqual(clampPosition(-150, -100, 330, 500, FULL_HD), { left: 0, top: 0 });
  });

  await t.test("tepi kanan/bawah dijepit ke viewport - ukuran elemen", () => {
    assert.deepEqual(clampPosition(900, 800, 300, 200, { width: 1000, height: 800 }), { left: 700, top: 600 });
  });

  await t.test("elemen lebih besar dari viewport menempel di 0", () => {
    assert.deepEqual(clampPosition(50, 50, 1200, 900, { width: 1000, height: 800 }), { left: 0, top: 0 });
  });

  await t.test("margin (HUD futsal 4px) menjaga jarak dari tepi seperti versi lama futsal", () => {
    const view = { width: 1000, height: 800 };
    assert.deepEqual(clampPosition(-50, -50, 280, 300, view, 4), { left: 4, top: 4 });
    assert.deepEqual(clampPosition(990, 790, 280, 300, view, 4), { left: 716, top: 496 });
    assert.deepEqual(clampPosition(100, 100, 280, 300, view, 4), { left: 100, top: 100 });
    assert.deepEqual(clampPosition(100, 100, 1200, 900, view, 4), { left: 4, top: 4 }, "lebih besar dari viewport");
  });

  await t.test("posisi tersimpan: valid dipulihkan, rusak/asing diabaikan", () => {
    const saved = parseSavedPosition(JSON.stringify({ left: 3000, top: 2000, extra: 1 }));
    assert.deepEqual(saved, { left: 3000, top: 2000 });
    assert.deepEqual(clampPosition(saved.left, saved.top, 290, 450, FULL_HD), { left: 1630, top: 630 });
    assert.equal(parseSavedPosition(null), null);
    assert.equal(parseSavedPosition("{bukan json"), null);
    assert.equal(parseSavedPosition("null"), null);
    assert.equal(parseSavedPosition(JSON.stringify({ left: "10", top: 5 })), null);
  });

  await t.test("ukuran tersimpan hanya mengambil angka", () => {
    assert.deepEqual(parseSavedSize(JSON.stringify({ width: 400, height: "x" })), { width: 400 });
    assert.deepEqual(parseSavedSize(JSON.stringify({ width: 400, height: 500 })), { width: 400, height: 500 });
    assert.equal(parseSavedSize("rusak"), null);
  });

  await t.test("dimensi dijepit ke [min, viewport - 16]", () => {
    assert.equal(clampDimension(100, 320, 1920), 320);
    assert.equal(clampDimension(5000, 320, 1920), 1904);
    assert.equal(clampDimension(400.6, 320, 1920), 401);
    assert.equal(clampDimension(400, 320, 200), 320, "viewport sempit: tetap minimal");
  });

  await t.test("ambang drag 3px meredam klik tak sengaja", () => {
    assert.equal(exceedsDragThreshold(1, 1), false);
    assert.equal(exceedsDragThreshold(2, 2), false, "hypot(2,2) = 2.82");
    assert.equal(exceedsDragThreshold(4, 0), true);
    assert.equal(exceedsDragThreshold(0, -5), true);
  });

  await t.test("elemen interaktif di handle tidak memulai drag", () => {
    for (const sel of ["button", "input", "select", "textarea", "a", "[data-no-drag]"]) {
      assert.ok(NO_DRAG_SELECTOR.split(", ").includes(sel), sel);
    }
  });
});
