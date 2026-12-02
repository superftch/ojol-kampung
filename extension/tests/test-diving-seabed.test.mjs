import test from "node:test";
import assert from "node:assert/strict";
import { KERANG_CONFIG, LAUT, describeShell, generateKerangFallback, getDepth, getTodayWIB, makeRng } from "../src/features/diving/seabed.ts";

// Nilai acuan direkam dari implementasi lama content script diving sebelum dipindah ke seabed.ts
// (dibandingkan identik untuk 4 tanggal & 2000 titik kedalaman). Layout cadangan harus tetap sama
// agar daftar kerang, kategori mutiara, dan aturan lewati harian tidak bergeser.
test("seabed: layout kerang cadangan deterministik & sama dengan versi sebelumnya", () => {
  const list = generateKerangFallback("2026-12-03");
  assert.equal(list.length, KERANG_CONFIG.jumlah);
  assert.deepEqual(list[0], { i: 0, x: -281.4, z: -144.4, d: 7.4, putar: 5.54, besar: 1.34, kategori: "kosong", labelKategori: "Cetek (<18m) - Pasti Kosong", badgeColor: "#718096" });
  assert.deepEqual({ x: list[71].x, z: list[71].z, d: list[71].d }, { x: -28.5, z: -199, d: 12 });
  assert.equal(list.filter((k) => k.kategori === "langka").length, 11);
  assert.equal(list.filter((k) => k.kategori === "biasa").length, 43);
  assert.deepEqual(generateKerangFallback("2026-12-03"), list, "hari sama, hasil sama");
  assert.notDeepEqual(generateKerangFallback("2026-12-04")[0], list[0]);

  for (const k of list) {
    assert.ok(k.x > LAUT.x0 && k.x < LAUT.x1 && k.z > LAUT.z0 && k.z < LAUT.z1);
    assert.ok(k.d >= KERANG_CONFIG.dalam_min);
    assert.ok(Math.hypot(k.x - LAUT.masuk.x, k.z - LAUT.masuk.z) >= 40, "jauh dari titik masuk");
  }
  for (let a = 0; a < list.length; a++) {
    for (let b = a + 1; b < list.length; b++) {
      assert.ok(Math.hypot(list[a].x - list[b].x, list[a].z - list[b].z) >= KERANG_CONFIG.jarak_min - 0.2);
    }
  }
});

test("seabed: kedalaman, kategori mutiara, RNG, dan tanggal WIB", () => {
  assert.ok(getDepth(0, -10) < 3, "pantai dangkal");
  assert.ok(getDepth(0, -600) > 30, "laut dalam");
  assert.ok(getDepth(0, -500) > getDepth(0, -400), "palung di sekitar z -505");
  assert.equal(describeShell({ i: 1, x: 0, z: 0, d: 40 }).kategori, "langka");
  assert.equal(describeShell({ i: 1, x: 0, z: 0, d: 18 }).kategori, "biasa");
  assert.equal(describeShell({ i: 1, x: 0, z: 0, d: 17.9 }).kategori, "kosong");
  const r1 = makeRng("x"); const r2 = makeRng("x");
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  assert.equal(getTodayWIB(Date.UTC(2026, 11, 2, 17, 0)), "2026-12-03", "17:00 UTC = 00:00 WIB");
  assert.equal(getTodayWIB(Date.UTC(2026, 11, 2, 16, 59)), "2026-12-02");
});
