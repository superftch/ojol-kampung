import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const R = (await import(path.resolve(__dirname, "../src/features/diving/route.ts"))).default;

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

test("diving-route: computePearlProbabilities menghitung peluang 300 dan 100 dengan jadwal spawn WIB", () => {
  // 22:30 WIB (15:30 UTC) -> semua jendela spawn hari ini sudah lewat (2 langka, 5 biasa)
  const nightMs = Date.UTC(2026, 11, 2, 15, 30, 0);
  const est = R.computePearlProbabilities({
    langkaAvailable: 20,
    biasaAvailable: 37,
    mutiara: null,
    nowMs: nightMs
  });
  assert.equal(est.prob300Pct, 10);
  assert.equal(est.prob100Pct, 13.5);
  assert.equal(est.serverRemaining, null);

  // 05:00 WIB (22:00 UTC sehari sebelumnya) -> belum ada jendela spawn yang mulai -> 0%
  const earlyMs = Date.UTC(2026, 11, 1, 22, 0, 0);
  const early = R.computePearlProbabilities({
    langkaAvailable: 20,
    biasaAvailable: 37,
    mutiara: { perHari: 7, ketemu: 0, langka: { perHari: 2 } },
    nowMs: earlyMs
  });
  assert.equal(early.prob300Pct, 0);
  assert.equal(early.prob100Pct, 0);

  const liveEmpty = R.computePearlProbabilities({
    langkaAvailable: 19,
    biasaAvailable: 37,
    mutiara: { perHari: 7, ketemu: 7, langka: { perHari: 2 } },
    nowMs: nightMs
  });
  assert.equal(liveEmpty.serverRemaining, 0);
  assert.equal(liveEmpty.prob300Pct, 0);
  assert.equal(liveEmpty.prob100Pct, 0);

  const livePartial = R.computePearlProbabilities({
    langkaAvailable: 10,
    biasaAvailable: 20,
    mutiara: { perHari: 7, ketemu: 6, langka: { perHari: 2 } },
    nowMs: nightMs
  });
  assert.equal(livePartial.serverRemaining, 1);
  // 6 temuan server tanpa tracker: 1 mutiara tersisa, dibagi 2:5 menurut kategori yang sudah spawn.
  assert.equal(livePartial.estLangka, 0.29);
  assert.equal(livePartial.estBiasa, 0.71);
  assert.equal(livePartial.prob300Pct, 2.9);
  assert.equal(livePartial.prob100Pct, 3.6);

  // Tracker mencatat 2 mutiara 300 sudah ditemukan oleh user -> peluang 300 menjadi 0%
  const withTracker = R.computePearlProbabilities({
    langkaAvailable: 10,
    biasaAvailable: 20,
    mutiara: { perHari: 7, ketemu: 3, langka: { perHari: 2 } },
    trackerStats: { langkaFound: 2, biasaFound: 1 },
    nowMs: nightMs
  });
  assert.equal(withTracker.estLangka, 0);
  assert.equal(withTracker.prob300Pct, 0);
  assert.equal(withTracker.estBiasa, 4);
  assert.equal(withTracker.prob100Pct, 20);
  assert.equal(withTracker.trackerTrusted, true);
});

test("diving-route: computePearlProbabilities memakai jumlah server bila tracker tercemar atau kosong", () => {
  // 08:25 WIB: jendela biasa 06–10 terbuka 60%, langka 07–14 terbuka 20%; server: 1 ditemukan.
  const morningMs = Date.UTC(2026, 11, 5, 1, 25, 0);
  const pearls = Array.from({ length: 18 }, (_, i) => ({ langka: i >= 15 && i < 17, username: "x", shellIndex: String(i), jamWib: "08:20:00" }));
  const polluted = R.computePearlProbabilities({
    langkaAvailable: 15,
    biasaAvailable: 31,
    mutiara: { perHari: 7, ketemu: 1, langka: { perHari: 2 } },
    trackerStats: { langkaFound: 2, biasaFound: 16, pearlsFound: pearls },
    nowMs: morningMs
  });
  assert.equal(polluted.trackerTrusted, false);
  assert.equal(polluted.serverFound, 1);
  assert.ok(polluted.prob300Pct > 0, "peluang 300 tetap dihitung walau tracker tercemar");
  assert.ok(polluted.prob100Pct > 0, "peluang 100 tetap dihitung walau tracker tercemar");
  assert.ok(polluted.waitingPct > 0 && polluted.waitingPct < 50);

  const noTracker = R.computePearlProbabilities({
    langkaAvailable: 15,
    biasaAvailable: 31,
    mutiara: { perHari: 7, ketemu: 1, langka: { perHari: 2 } },
    trackerStats: null,
    nowMs: morningMs
  });
  assert.deepEqual([noTracker.prob300Pct, noTracker.prob100Pct], [polluted.prob300Pct, polluted.prob100Pct]);

  // Tanpa temuan sama sekali: harapan = jumlah peluang spawn tiap jendela.
  const none = R.computePearlProbabilities({
    langkaAvailable: 10,
    biasaAvailable: 10,
    mutiara: { perHari: 7, ketemu: 0, langka: { perHari: 2 } },
    nowMs: morningMs
  });
  assert.equal(none.estLangka, none.spawnedLangka);
  assert.equal(none.estBiasa, none.spawnedBiasa);

  // Tracker dedupe per kerang: dua catatan kerang yang sama = satu temuan.
  const dup = R.computePearlProbabilities({
    langkaAvailable: 10,
    biasaAvailable: 10,
    mutiara: { perHari: 7, ketemu: 1, langka: { perHari: 2 } },
    trackerStats: { pearlsFound: [{ langka: false, shellIndex: "4" }, { langka: false, shellIndex: "4" }] },
    nowMs: morningMs
  });
  assert.equal(dup.trackerFound, 1);
  assert.equal(dup.trackerTrusted, true);
});

test("diving-route: pearlSpawnSchedule menandai jendela selesai, terbuka, dan berikutnya", () => {
  const rows = R.pearlSpawnSchedule(Date.UTC(2026, 11, 5, 1, 30, 0)); // 08:30 WIB
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map((r) => r.state), ["active", "active", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"]);
  assert.equal(rows[0].startH, 6);
  assert.equal(rows[1].langka, true);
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
  assert.equal(empty.text, "0s");
});

test("diving-route: urutan memakai waktu renang game, bukan jarak lurus", () => {
  // Dari permukaan: A = 30 m mendatar di kedalaman sama (cepat), B = 20 m mendatar tapi turun
  // 20 m (lebih dekat secara jarak lurus, tetapi turun lebih lambat dari laju horizontal).
  const start = { x: 0, z: 0, d: 5 };
  const a = { i: "A", x: 30, z: 0, d: 5 };
  const b = { i: "B", x: -20, z: 0, d: 25 };
  assert.ok(R.dist3(start, b) < R.dist3(start, a));
  assert.ok(R.legTime(start, a) < R.legTime(start, b));
  const res = R.solveTSP(start, [b, a]);
  assert.equal(res.totalTime, R.pathTime(start, res.order));
  const other = res.order.slice().reverse();
  assert.ok(res.totalTime <= R.pathTime(start, other) + 1e-9);
});

test("diving-route: totalTime planRoute tidak lebih lama dari urutan tetangga terdekat jarak lurus", async () => {
  const S = await import(path.resolve(__dirname, "../src/features/diving/seabed.ts"));
  const shells = S.generateKerangFallback("2026-12-03");
  const start = { x: 0, z: -26, d: 0.9 };
  const plan = R.planRoute({ mode: "all", startPos: start, shells });
  assert.equal(plan.order.length, shells.length);
  assert.equal(new Set(plan.order.map((k) => k.i)).size, shells.length);
  const left = shells.slice();
  const greedy = [];
  let cur = start;
  while (left.length) {
    left.sort((p, q) => R.dist3(cur, p) - R.dist3(cur, q));
    cur = left.shift();
    greedy.push(cur);
  }
  assert.ok(plan.totalTime < R.pathTime(start, greedy));
});

test("diving-route: planPath3D lewat di atas dinding batu bila memutar tertutup", () => {
  // Dinding batu rapat dari x=-60..60 di dasar (y puncak ~ -16.4), dasar laut -20, permukaan -0.15.
  const rocks = [];
  for (let x = -60; x <= 60; x += 2.5) rocks.push({ x, y: -18, z: -100, r: 1.6 });
  const floorFn = () => -20;
  const start = { x: 0, y: -19, z: -80 };
  const goal = { x: 0, y: -19, z: -120 };
  const res = R.planPath3D({ start, goal, rocks, floorFn });
  assert.equal(res.reachable, true);
  const top = Math.max(...res.points.map((p) => p.y));
  assert.ok(top > -18 + 1.6 + 0.45, `jalur harus naik melewati puncak batu (y maks ${top})`);
  for (let i = 0; i < res.points.length - 1; i++) {
    const a = res.points[i];
    const b = res.points[i + 1];
    for (let t = 0; t <= 40; t++) {
      const x = a.x + (b.x - a.x) * (t / 40);
      const y = Math.max(a.y + (b.y - a.y) * (t / 40), -20 + 0.55);
      const z = a.z + (b.z - a.z) * (t / 40);
      for (const rk of rocks) {
        assert.ok(Math.hypot(x - rk.x, y - rk.y, z - rk.z) >= rk.r + 0.45, "Jalur tidak boleh menembus batu");
      }
    }
  }
});

test("diving-route: indeks batu ikut berubah bila array batuBesar bertambah", () => {
  const rocks = [];
  const floorFn = () => -30;
  const start = { x: 0, y: -15, z: -90 };
  const goal = { x: 0, y: -15, z: -150 };
  assert.equal(R.planPath3D({ start, goal, rocks: [{ x: 500, y: -15, z: 500, r: 1 }], floorFn }).points.length, 2);
  rocks.push({ x: 500, y: -15, z: 500, r: 1 });
  assert.equal(R.planPath3D({ start, goal, rocks, floorFn }).points.length, 2);
  rocks.push({ x: 0, y: -15, z: -120, r: 10 }, { x: -12, y: -15, z: -120, r: 8 });
  assert.ok(R.planPath3D({ start, goal, rocks, floorFn }).points.length >= 3, "batu baru harus ikut dihindari");
});
