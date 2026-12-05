import test from "node:test";
import assert from "node:assert/strict";
import {
  buildObstacleGrid,
  findForestPath,
  regionAt,
  distanceToRegion,
  segmentCost
} from "../src/features/berburu/nav.ts";
import {
  parseHutanTerrain,
  riverCenterX,
  terrainWalkable,
  waterDepth,
  walkCostPerMeter,
  DALAM_BASAH_M
} from "../src/features/berburu/terrain.ts";
import { decideAutoHuntAction, selectBestTarget, parseAnimal } from "../src/features/berburu/engine.ts";

// Konfigurasi Hutan Buru Seberang dari bundle client (03jganljhkjrv.js, 3 Des 2026).
const SEBERANG = parseHutanTerrain({
  id: "buru-seberang",
  luas_m: { w: 260, h: 520 },
  masuk: { x: 12, z: 220, hadap: 1.5708 },
  benih: 9203,
  sungai: { tengah: 150, ayun: 46, panjang: 150, lebar: 7 },
  kubangan: [{ x: 60, z: 96, r: 7 }, { x: 214, z: 402, r: 8 }]
});
const pass = (x, z) => terrainWalkable(SEBERANG, x, z);
const cost = (x, z) => walkCostPerMeter(SEBERANG, x, z);

test("terrain: inti sungai tidak bisa dilewati, tepi dangkal bisa tapi mahal", () => {
  assert.ok(SEBERANG);
  for (const z of [10, 120, 220, 333, 510]) {
    const cx = riverCenterX(SEBERANG, z);
    assert.equal(pass(cx, z), false, `inti sungai z=${z} harus terblokir`);
    assert.ok(waterDepth(SEBERANG, cx, z) >= 0.75);
  }
  // Tepi: basah (diAir) tapi masih bisa diinjak, biaya > 2 (laju ×0.6, suara ×1.45).
  const z = 220;
  let shallow = null;
  for (let off = 3; off < 12; off += 0.1) {
    const x = riverCenterX(SEBERANG, z) - off;
    if (pass(x, z) && waterDepth(SEBERANG, x, z) > DALAM_BASAH_M) { shallow = x; break; }
  }
  assert.ok(shallow != null, "ada pita air dangkal yang bisa diinjak");
  assert.ok(cost(shallow, z) > 2.3);
  assert.ok(cost(40, 220) >= 1 && cost(40, 220) < 1.1);
  assert.equal(parseHutanTerrain({ luas_m: { w: 1 } }), null);
});

test("nav: sungai membelah hutan → satwa di seberang tidak terjangkau, jalur berhenti di tepi", () => {
  const nav = buildObstacleGrid(260, 520, 2, pass, cost);
  const me = { x: 12, z: 220 };
  const across = { x: 240, z: 220 };
  assert.notEqual(regionAt(nav, me.x, me.z), regionAt(nav, across.x, across.z));

  const res = findForestPath(nav, me.x, me.z, across.x, across.z, pass);
  assert.equal(res.reachable, false);
  assert.ok(res.shortfall > 10);
  const end = res.points[res.points.length - 1];
  assert.ok(end.x < riverCenterX(SEBERANG, end.z), "ujung jalur di tepi barat (sisi warga)");
  for (let i = 0; i < res.points.length - 1; i++) {
    const a = res.points[i];
    const b = res.points[i + 1];
    for (let t = 0; t <= 40; t++) {
      const x = a.x + (b.x - a.x) * (t / 40);
      const z = a.z + (b.z - a.z) * (t / 40);
      assert.ok(pass(x, z) || t === 0, `segmen menembus air dalam di (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }
  const dist = distanceToRegion(nav, regionAt(nav, me.x, me.z));
  const gx = Math.floor(across.x / 2);
  const gz = Math.floor(across.z / 2);
  assert.ok(Math.abs(dist[gz * nav.cols + gx] - res.shortfall) < 6, "jarak wilayah ≈ shortfall jalur");
});

test("nav: jalur berbobot tidak menyusuri air dangkal bila ada tanah kering", () => {
  const nav = buildObstacleGrid(260, 520, 2, pass, cost);
  // Dua titik di tepi barat sungai, sejajar alur sungai.
  const zA = 200;
  const zB = 260;
  const xA = riverCenterX(SEBERANG, zA) - 9;
  const xB = riverCenterX(SEBERANG, zB) - 9;
  const res = findForestPath(nav, xA, zA, xB, zB, pass);
  assert.equal(res.reachable, true);
  let wetLen = 0;
  let total = 0;
  for (let i = 0; i < res.points.length - 1; i++) {
    const a = res.points[i];
    const b = res.points[i + 1];
    total += segmentCost(nav, a.x, a.z, b.x, b.z, null);
    const n = 50;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < n; t++) {
      const x = a.x + (b.x - a.x) * ((t + 0.5) / n);
      const z = a.z + (b.z - a.z) * ((t + 0.5) / n);
      if (waterDepth(SEBERANG, x, z) > DALAM_BASAH_M) wetLen += len / n;
    }
  }
  assert.ok(wetLen < 3, `jalur basah ${wetLen.toFixed(1)} m`);
  // Penghalusan tidak membuat jalur lebih mahal dari garis lurus yang dangkal.
  const straight = segmentCost(nav, xA, zA, xB, zB, null);
  if (Number.isFinite(straight)) assert.ok(total <= straight + 1);
});

test("engine: satwa di seberang sungai tidak dikejar/diambil, tidak dianggap ancaman", () => {
  const me = { x: 100, z: 220 };
  const base = { hidup: true, los: false, keadaan: "tenang", energiKepala: 0.3, energiSampai: 1 };
  const far = parseAnimal({ ...base, i: 1, jenis: "celeng", nama: "Celeng", x: 240, z: 220, dist: 140, reachable: false, reachDist: 120 });
  const near = parseAnimal({ ...base, i: 2, jenis: "babi-hutan", nama: "Babi", x: 160, z: 260, dist: 70, reachable: true, reachDist: 0 });
  assert.equal(far.reachable, false);
  assert.equal(far.reachDist, 120);
  assert.equal(selectBestTarget([far, near], "all")?.i, 2);
  assert.equal(selectBestTarget([far], "all"), null);
  // Tepi terdekat dalam jarak tembak, bahkan sudah bisa ditembak → tetap dilewati (bangkai tak bisa diambil).
  const bankShot = { ...far, reachDist: 10 };
  assert.equal(selectBestTarget([bankShot], "all"), null);
  const shootableAcross = { ...far, los: true, dist: 20, reachDist: 5, keadaan: "tenang" };
  assert.equal(selectBestTarget([shootableAcross], "all"), null);
  assert.equal(selectBestTarget([shootableAcross], "all", 1), null);

  const snap = (animals) => ({ ready: true, me, hutan: { luas_m: { w: 260, h: 520 } }, state: { peluru: 10 }, animals });
  // Hanya ada satwa seberang (walau dalam jarak tembak): diam dengan alasan jelas, tidak membidik/jalan ke tepi.
  const d0 = decideAutoHuntAction(snap([shootableAcross]), "all");
  assert.equal(d0.type, "idle");
  assert.match(d0.reason, /across the river/);
  const corpse = { ...far, i: 3, hidup: false };
  const d1 = decideAutoHuntAction(snap([corpse]), "all");
  assert.notEqual(d1.type === "walk" && d1.intent, "corpse");
  const charging = { ...far, i: 4, keadaan: "seruduk", dist: 8, reachDist: 200 };
  const d2 = decideAutoHuntAction(snap([charging]), "all");
  assert.notEqual(d2.type, "dodge");
  assert.ok(!(d2.type === "walk" && d2.intent === "danger"));
});
