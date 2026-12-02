import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
await import(path.resolve(__dirname, "../diving-route.js"));
const R = globalThis.__KS_DIVING_ROUTE;

function shell(i, x, z, d, kategori) {
  return { i, x, z, d, kategori };
}

const startPos = { x: 0, z: -26, d: 0.9 };

test("diving-route: mode 'langka' hanya memilih kerang 300 dan mengoptimalkan rute", () => {
  const shells = [
    shell(1, 0, -50, 20, "biasa"),
    shell(2, 200, -450, 45, "langka"),
    shell(3, 10, -400, 42, "langka"),
    shell(4, 15, -410, 44, "langka"),
    shell(5, 5, -30, 6, "kosong")
  ];
  const res = R.planRoute({ mode: "langka", startPos, shells });
  assert.equal(res.order.length, 3);
  assert.ok(res.order.every((k) => k.kategori === "langka"));
  // Dari z=-26, harus ke cluster (10,-400) & (15,-410) dulu sebelum ke (200,-450)
  assert.equal(res.order[2].i, 2);
});

test("diving-route: mode 'prioritas_300' mendahulukan semua kerang 300 sebelum kerang 100", () => {
  const shells = [
    shell(1, 0, -60, 22, "biasa"),     // dekat start, tapi 100 koin
    shell(2, 20, -450, 45, "langka"),  // jauh, tapi 300 koin
    shell(3, 30, -440, 46, "langka"),  // 300 koin
    shell(4, 35, -420, 25, "biasa"),   // 100 koin dekat cluster langka
    shell(5, 0, -35, 8, "kosong")      // kosong tidak boleh ikut
  ];
  const res = R.planRoute({ mode: "prioritas_300", startPos, shells });
  assert.equal(res.order.length, 4);
  assert.equal(res.order[0].kategori, "langka");
  assert.equal(res.order[1].kategori, "langka");
  assert.equal(res.order[2].kategori, "biasa");
  assert.equal(res.order[3].kategori, "biasa");
  // Setelah selesai di area langka (~z=-440..450), kerang biasa terdekat adalah #4 (-420), baru #1 (-60)
  assert.equal(res.order[2].i, 4);
  assert.equal(res.order[3].i, 1);
});

test("diving-route: mode 'potensial' mengambil 100 & 300 dengan jarak total <= greedy", () => {
  const shells = [
    shell(1, 0, -100, 22, "biasa"),
    shell(2, 100, -100, 24, "biasa"),
    shell(3, 100, -300, 42, "langka"),
    shell(4, 0, -300, 44, "langka"),
    shell(5, 5, -40, 5, "kosong")
  ];
  const res = R.planRoute({ mode: "potensial", startPos, shells });
  assert.equal(res.order.length, 4);
  assert.ok(res.order.every((k) => k.kategori === "biasa" || k.kategori === "langka"));
  // Bandingkan dengan urutan buruk [1, 3, 2, 4] (menyilang diagonal)
  const badDist = R.pathDistance(startPos, [shells[0], shells[2], shells[1], shells[3]]);
  assert.ok(res.totalDist < badDist, `totalDist (${res.totalDist}) harus lebih pendek dari rute silang (${badDist})`);
});

test("diving-route: mode 'all' mengikutkan semua kategori termasuk kosong", () => {
  const shells = [
    shell(1, 0, -40, 6, "kosong"),
    shell(2, 0, -120, 22, "biasa"),
    shell(3, 0, -420, 45, "langka")
  ];
  const res = R.planRoute({ mode: "all", startPos, shells });
  assert.deepEqual(res.order.map((k) => k.i), [1, 2, 3]);
});

test("diving-route: planPath3D dan buildRoutePoints3D memutari batuBesar", () => {
  const rocks = [
    { x: 0, y: -15, z: -120, r: 10 },
    { x: -12, y: -15, z: -120, r: 8 }
  ];
  const floorFn = () => -30;
  const start = { x: 0, y: -15, z: -90 };
  const goal = { x: 0, y: -15, z: -150 };

  const path = R.planPath3D({ start, goal, rocks, floorFn });
  assert.equal(path.reachable, true);
  assert.ok(path.points.length >= 3, "Jalur harus berbelok memutari batu");
  for (let i = 0; i < path.points.length - 1; i++) {
    const a = path.points[i];
    const b = path.points[i + 1];
    for (let t = 0; t <= 10; t++) {
      const x = a.x + (b.x - a.x) * (t / 10);
      const y = a.y + (b.y - a.y) * (t / 10);
      const z = a.z + (b.z - a.z) * (t / 10);
      for (const rk of rocks) {
        assert.ok(Math.hypot(x - rk.x, y - rk.y, z - rk.z) >= rk.r + 0.45, "Jalur tidak boleh menembus batu");
      }
    }
  }

  const pts3D = R.buildRoutePoints3D({
    playerPos: start,
    shellTarget: { i: 7, x: 0, z: -150, d: 15 },
    rocks,
    floorFn
  });
  assert.ok(pts3D.length >= 3, "buildRoutePoints3D harus menyertakan waypoint pemutar batu");
});

test("diving-route: computePearlProbabilities menghitung peluang 300 dan 100 dengan benar", () => {
  const est = R.computePearlProbabilities({
    langkaAvailable: 20,
    biasaAvailable: 37,
    mutiara: null
  });
  assert.equal(est.prob300Pct, 10);
  assert.equal(est.prob100Pct, 13.5);
  assert.equal(est.serverRemaining, null);

  const liveEmpty = R.computePearlProbabilities({
    langkaAvailable: 19,
    biasaAvailable: 37,
    mutiara: { perHari: 7, ketemu: 7, langka: { perHari: 2 } }
  });
  assert.equal(liveEmpty.serverRemaining, 0);
  assert.equal(liveEmpty.prob300Pct, 0);
  assert.equal(liveEmpty.prob100Pct, 0);

  const livePartial = R.computePearlProbabilities({
    langkaAvailable: 10,
    biasaAvailable: 20,
    mutiara: { perHari: 7, ketemu: 6, langka: { perHari: 2 } }
  });
  assert.equal(livePartial.serverRemaining, 1);
  assert.equal(livePartial.prob300Pct, 10);
  assert.equal(livePartial.prob100Pct, 5);
});

test("diving-route: estimateRouteEtaSeconds menghitung estimasi selesai dinamis sesuai kecepatan", () => {
  const eta1x = R.estimateRouteEtaSeconds({
    totalDist: 1000,
    shellCount: 10,
    swimSpeedMult: 1,
    avgDepth: 30
  });
  const eta3x = R.estimateRouteEtaSeconds({
    totalDist: 1000,
    shellCount: 10,
    swimSpeedMult: 3,
    avgDepth: 30
  });
  assert.ok(eta1x.seconds > eta3x.seconds, "Kecepatan 3x harus lebih cepat selesai daripada 1x");
  assert.match(eta1x.text, /m/);
  assert.ok(eta3x.effectiveSpeedMps > eta1x.effectiveSpeedMps);

  const empty = R.estimateRouteEtaSeconds({ totalDist: 0, shellCount: 0 });
  assert.equal(empty.seconds, 0);
  assert.equal(empty.text, "0d");
});
