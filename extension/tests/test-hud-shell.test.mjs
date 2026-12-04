import test from "node:test";
import assert from "node:assert/strict";

import { DOCK_LAYOUT, layoutDock } from "../src/shared/hud-dock.ts";
import { logsHtml, minimizeStorageKey, parseMinimized, planLogUpdate } from "../src/shared/hud-shell.ts";

test("Dock HUD (shared/hud-dock.ts) - susunan bertumpuk tanpa tumpang tindih", async (t) => {
  await t.test("HUD disusun dari atas dengan jarak tetap", () => {
    const slots = layoutDock([{ width: 334, height: 300 }, { width: 336, height: 200 }], 1080);
    assert.deepEqual(slots, [{ top: 76, offset: 0 }, { top: 76 + 300 + DOCK_LAYOUT.gap, offset: 0 }]);
  });

  await t.test("HUD tersembunyi (tinggi 0) tidak memakan tempat", () => {
    const slots = layoutDock([{ width: 334, height: 0 }, { width: 288, height: 250 }], 1080);
    assert.deepEqual(slots, [null, { top: 76, offset: 0 }]);
  });

  await t.test("kolom penuh: HUD berikutnya pindah ke kolom baru selebar kolom sebelumnya", () => {
    const slots = layoutDock([{ width: 334, height: 500 }, { width: 300, height: 400 }], 720);
    assert.equal(slots[0].offset, 0);
    assert.deepEqual(slots[1], { top: 76, offset: 334 + DOCK_LAYOUT.gap });
  });

  await t.test("HUD pertama tetap di kolom pertama walau lebih tinggi dari layar", () => {
    assert.deepEqual(layoutDock([{ width: 300, height: 5000 }], 720), [{ top: 76, offset: 0 }]);
  });

  await t.test("jarak atas mengecil di layar pendek (18% tinggi)", () => {
    assert.equal(layoutDock([{ width: 300, height: 100 }], 300)[0].top, 54);
  });
});

test("Shell HUD (shared/hud-shell.ts) - status lipat & log bertahap", async (t) => {
  await t.test("status lipat: hanya '1' yang berarti terlipat", () => {
    assert.equal(parseMinimized("1"), true);
    for (const raw of [null, "0", "true", "", "{}"]) assert.equal(parseMinimized(raw), false, String(raw));
    assert.equal(minimizeStorageKey("ks_hud_pos_ojol"), "ks_hud_pos_ojol__min");
  });

  await t.test("log sama persis: tidak ada render", () => {
    assert.deepEqual(planLogUpdate(["b", "a"], ["b", "a"]), { kind: "same" });
  });

  await t.test("log baru di depan: tambah di depan saja", () => {
    assert.deepEqual(planLogUpdate(["b", "a"], ["d", "c", "b", "a"]), { kind: "prepend", added: 2, removeTail: 0 });
  });

  await t.test("log penuh: tambah di depan dan pangkas belakang", () => {
    assert.deepEqual(planLogUpdate(["c", "b", "a"], ["d", "c", "b"]), { kind: "prepend", added: 1, removeTail: 1 });
  });

  await t.test("log diganti total atau dikosongkan: render ulang", () => {
    assert.deepEqual(planLogUpdate(["b", "a"], ["x", "y"]), { kind: "full" });
    assert.deepEqual(planLogUpdate(["b", "a"], []), { kind: "full" });
    assert.deepEqual(planLogUpdate([], ["a"]), { kind: "full" });
  });

  await t.test("HTML log selalu di-escape; teks kosong opsional", () => {
    assert.equal(logsHtml(["<img src=x>"]), '<div class="kp-log-row"><span>&lt;img src=x&gt;</span></div>');
    assert.equal(logsHtml([], "<b>kosong</b>"), "<span>&lt;b&gt;kosong&lt;/b&gt;</span>");
    assert.equal(logsHtml([]), "");
  });
});
