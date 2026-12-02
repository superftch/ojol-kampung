import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { importGraph } from "./helpers/analysis.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const H = (await import(path.resolve(__dirname, "../src/features/diving/hunt.ts"))).default;
const R = (await import(path.resolve(__dirname, "../src/features/diving/route.ts"))).default;

test("diving-hunt: mode 'near_route' hanya memilih ikan dekat rute kerang (termahal lalu terdekat)", () => {
  const playerPos = { x: 0, z: -100, d: 10 };
  const nextShell = { i: 1, x: 0, z: -200, d: 20 };
  const fishes = [
    { i: 0, jenis: "selar", cara: "tombak", x: 150, z: -110, d: 10, sudah: false }, // jauh dari rute
    { i: 1, jenis: "udang", cara: "tangan", x: 8, z: -150, d: 15, sudah: false },   // 1400 m-koin di koridor rute
    { i: 2, jenis: "selar", cara: "tombak", x: 5, z: -120, d: 12, sudah: false }    // 400 m-koin lebih dekat
  ];

  const picked = H.pickNextFish({
    mode: "near_route",
    fishes,
    playerPos,
    nextShell,
    remainingShells: [nextShell],
    quota: { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 }
  });
  assert.equal(picked?.i, 1);

  // Jika semua ikan jauh dari rute kerang, mode near_route mengembalikan null
  const farOnly = [
    { i: 9, jenis: "barakuda", cara: "tombak", x: 200, z: -120, d: 25, sudah: false }
  ];
  const none = H.pickNextFish({
    mode: "near_route",
    fishes: farOnly,
    playerPos,
    nextShell,
    remainingShells: [nextShell],
    quota: { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 }
  });
  assert.equal(none, null);
});

test("diving-hunt: mode 'all' memburu ikan paling mahal dulu (tie-break terdekat)", () => {
  const playerPos = { x: 0, z: -100, d: 10 };
  const nextShell = { i: 1, x: 0, z: -200, d: 20 };
  const fishes = [
    { i: 0, jenis: "barakuda", nama: "Barakuda", cara: "tombak", x: 250, z: -100, d: 25, sudah: false }, // 2500 m-koin (termahal)
    { i: 1, jenis: "udang", nama: "Udang karang", cara: "tangan", x: 20, z: -100, d: 10, sudah: false },  // 1400 m-koin (lebih dekat)
    { i: 2, jenis: "selar", nama: "Ikan selar", cara: "tombak", x: 10, z: -105, d: 10, sudah: true }     // sudah ditangkap
  ];

  const picked = H.pickNextFish({
    mode: "all",
    fishes,
    playerPos,
    nextShell,
    remainingShells: [nextShell],
    quota: { hariIni: 1, perHari: 12, tasCount: 1, tasMaks: 12 }
  });
  assert.equal(picked?.i, 0);
});

test("diving-hunt: summarizeFishSpawns dan shouldPrioritizeShellFirst", () => {
  const summary = H.summarizeFishSpawns([
    { i: 0, jenis: "selar", nama: "Ikan selar", cara: "tombak", sudah: false },
    { i: 1, jenis: "barakuda", nama: "Barakuda", cara: "tombak", sudah: false },
    { i: 2, jenis: "barakuda", nama: "Barakuda", cara: "tombak", sudah: true }
  ]);
  assert.equal(summary[0].jenis, "barakuda");
  assert.equal(summary[0].total, 2);
  assert.equal(summary[0].sisa, 1);
  assert.equal(summary[1].jenis, "selar");
  assert.equal(summary[1].sisa, 1);

  assert.equal(H.shouldPrioritizeShellFirst({ distToShell: 10, distToFish: 4 }), true);
  assert.equal(H.shouldPrioritizeShellFirst({ distToShell: 18, distToFish: 25 }), true);
  assert.equal(H.shouldPrioritizeShellFirst({ distToShell: 30, distToFish: 12 }), false);
});

test("diving-hunt: berhenti memilih ikan jika kuota harian atau tas penuh", () => {
  const fishes = [{ i: 0, jenis: "selar", cara: "tombak", x: 2, z: -102, d: 10, sudah: false }];
  const fullDay = H.pickNextFish({
    mode: "all",
    fishes,
    playerPos: { x: 0, z: -100, d: 10 },
    quota: { hariIni: 12, perHari: 12, tasCount: 0, tasMaks: 12 }
  });
  assert.equal(fullDay, null);

  const fullBag = H.pickNextFish({
    mode: "all",
    fishes,
    playerPos: { x: 0, z: -100, d: 10 },
    quota: { hariIni: 3, perHari: 12, tasCount: 12, tasMaks: 12 }
  });
  assert.equal(fullBag, null);
});

test("diving-hunt: decideFishAction untuk tombak dan tangan", () => {
  const now = 10000;
  assert.equal(H.decideFishAction({ cara: "tombak", dist3D: 9, now, lastCatchAt: 0 }).type, "swim");
  assert.equal(H.decideFishAction({ cara: "tombak", dist3D: 5, tombakEquipped: false, now, lastCatchAt: 0 }).type, "equip_tombak");
  assert.equal(H.decideFishAction({ cara: "tombak", dist3D: 5, tombakEquipped: true, tombakSiap: 1, bidikanMatch: true, shootReady: true, now, lastCatchAt: 8000 }).type, "aim_wait");
  assert.equal(H.decideFishAction({ cara: "tombak", dist3D: 5, tombakEquipped: true, tombakSiap: 1, bidikanMatch: true, shootReady: true, now, lastCatchAt: 1000 }).type, "shoot");

  assert.equal(H.decideFishAction({ cara: "tangan", dist3D: 3.5, tanganDekatMatch: false, now, lastCatchAt: 0 }).type, "swim");
  assert.equal(H.decideFishAction({ cara: "tangan", dist3D: 1.5, tanganDekatMatch: true, handReady: true, busy: false, now, lastCatchAt: 1000 }).type, "catch_hand");
});

test("diving-hunt: computeAimAngles menghitung yaw dan pitch akurat", () => {
  const ang = H.computeAimAngles({ x: 0, y: -10, z: 0 }, { x: 0, y: -10, z: 10 });
  assert.ok(Math.abs(ang.yaw - 0) < 1e-6);
  assert.ok(Math.abs(ang.pitch - 0) < 1e-6);

  const angUp = H.computeAimAngles({ x: 0, y: -10, z: 0 }, { x: 10, y: 0, z: 0 });
  assert.ok(Math.abs(angUp.yaw - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(angUp.pitch - Math.PI / 4) < 1e-6);
});

test("diving-hunt: HUD dan game-bridge memakai modul diving lewat import (graf esbuild)", () => {
  const { graph } = importGraph({ content: "src/entrypoints/content.ts", main: "src/entrypoints/main-world.ts" });
  const deps = (file) => [...(graph.get(file) ?? [])];
  assert.ok(deps("features/diving/content.ts").includes("features/diving/route.ts"));
  for (const mod of ["avoid", "hunt", "open", "route", "shark"]) {
    assert.ok(deps("features/game-bridge/diving-autopilot.ts").includes(`features/diving/${mod}.ts`), mod);
  }
});

test("diving-route: buildRoutePoints3D menyusun jalur pemain -> ikan -> kerang", () => {
  const pts = R.buildRoutePoints3D({
    playerPos: { x: 0, y: -5, z: -20 },
    fishTarget: { x: 4, y: -8, z: -40 },
    shellTarget: { i: 1, x: 10, z: -80, d: 18 },
    remainingShells: [
      { i: 1, x: 10, z: -80, d: 18 },
      { i: 2, x: 20, z: -140, d: 24 }
    ],
    floorFn: () => -20
  });
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[0], { x: 0, y: -5, z: -20 });
  assert.deepEqual(pts[1], { x: 4, y: -8, z: -40 });
  assert.deepEqual(pts[2], { x: 10, y: -19.4, z: -80 });
  assert.deepEqual(pts[3], { x: 20, y: -19.4, z: -140 });

  const buf = new Float32Array(3 * 12 * 3);
  const vCount = R.buildRouteRibbonVertices(pts, 0.25, buf, 3 * 12);
  assert.equal(vCount, 36);
});

test("diving-shark: pickSafeDetourShell memilih kerang lain terdekat yang aman dari hiu", async () => {
  const SH = (await import(path.resolve(__dirname, "../src/features/diving/shark.ts"))).default;
  const detour = SH.pickSafeDetourShell({
    playerPos: { x: 0, y: -4, z: -100 },
    hiu: { p: { x: 0, y: -25, z: -200 } },
    currentTarget: { i: 1, x: 0, z: -200, d: 25 },
    remainingShells: [
      { i: 1, x: 0, z: -200, d: 25 },
      { i: 2, x: 20, z: -210, d: 25 },
      { i: 3, x: 140, z: -120, d: 22 },
      { i: 4, x: -250, z: -400, d: 42 }
    ]
  });
  assert.equal(detour?.i, 3);
});

test("diving-hunt: matchesFishWallhackFilter memfilter all, tombak, tangan, mahal, dan entri selesai", () => {
  const barakuda = { i: 1, jenis: "barakuda", cara: "tombak", sudah: false };
  const selar = { i: 2, jenis: "selar", cara: "tombak", sudah: false };
  const udang = { i: 3, j: { id: "udang", cara: "tangan" }, sudah: false };
  const kepiting = { i: 4, j: { id: "kepiting", cara: "tangan" }, sudah: false };
  const caught = { i: 5, jenis: "barakuda", cara: "tombak", sudah: true };
  const taken = { i: 6, jenis: "udang", cara: "tangan", diambil: true };

  assert.equal(H.matchesFishWallhackFilter(barakuda, "all"), true);
  assert.equal(H.matchesFishWallhackFilter(caught, "all"), false);
  assert.equal(H.matchesFishWallhackFilter(taken, "all"), false);

  assert.equal(H.matchesFishWallhackFilter(barakuda, "tombak"), true);
  assert.equal(H.matchesFishWallhackFilter(udang, "tombak"), false);

  assert.equal(H.matchesFishWallhackFilter(udang, "tangan"), true);
  assert.equal(H.matchesFishWallhackFilter(kepiting, "tangan"), true);
  assert.equal(H.matchesFishWallhackFilter(selar, "tangan"), false);

  assert.equal(H.matchesFishWallhackFilter(barakuda, "mahal"), true);
  assert.equal(H.matchesFishWallhackFilter(udang, "mahal"), true);
  assert.equal(H.matchesFishWallhackFilter(selar, "mahal"), false);
  assert.equal(H.matchesFishWallhackFilter(kepiting, "mahal"), false);
});

test("diving-hunt: mempertahankan target terkunci kecuali ada kandidat jauh lebih dekat dan efisien", () => {
  const playerPos = { x: 0, z: -100, d: 10 };
  const fishes = [
    { i: 1, jenis: "udang", cara: "tangan", x: 0, z: -130, d: 10, sudah: false },   // 30m (terkunci)
    { i: 2, jenis: "udang", cara: "tangan", x: 0, z: -124, d: 10, sudah: false },   // 24m (hanya selisih 6m -> tetap #1)
    { i: 3, jenis: "selar", cara: "tombak", x: 0, z: -106, d: 10, sudah: false }    // 6m tapi lebih murah -> tetap #1
  ];
  const keepLocked = H.pickNextFish({
    mode: "all",
    fishes,
    playerPos,
    quota: { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 },
    currentTargetId: 1
  });
  assert.equal(keepLocked?.i, 1);

  const fishesWithBetter = [
    ...fishes,
    { i: 4, jenis: "barakuda", cara: "tombak", x: 0, z: -112, d: 10, sudah: false } // 12m & lebih mahal -> pindah ke #4
  ];
  const switchBetter = H.pickNextFish({
    mode: "all",
    fishes: fishesWithBetter,
    playerPos,
    quota: { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 },
    currentTargetId: 1
  });
  assert.equal(switchBetter?.i, 4);
});

test("diving-hunt: Mode Anti Rugi memicu paksa buru ikan mahal saat belum dapat mutiara dan mencegah overtime", () => {
  assert.equal(H.parseOxygenSeconds("O₂ 12:34"), 754);
  assert.equal(H.parseOxygenSeconds("O₂ 01:05"), 65);

  const playerPos = { x: 0, z: -100, d: 20 };
  const fishes = [
    { i: 1, jenis: "barakuda", cara: "tombak", x: 0, z: -140, d: 25, sudah: false }, // ~15s + 5.8s
    { i: 2, jenis: "kerapu", cara: "tombak", x: 0, z: -180, d: 25, sudah: false },
    { i: 3, jenis: "udang", cara: "tangan", x: 0, z: -260, d: 25, sudah: false }
  ];
  const quota = { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 };

  // Sudah dapat mutiara -> tidak memicu
  const hasPearl = H.evaluateAntiRugi({
    enabled: true,
    hasPearlInSession: true,
    remainingOxygenSec: 40,
    fishes,
    playerPos,
    quota
  });
  assert.equal(hasPearl.trigger, false);
  assert.equal(hasPearl.reason, "has_pearl");

  // Waktu masih sangat banyak -> tidak memicu
  const plenty = H.evaluateAntiRugi({
    enabled: true,
    hasPearlInSession: false,
    remainingOxygenSec: 900,
    fishes,
    playerPos,
    quota
  });
  assert.equal(plenty.trigger, false);
  assert.equal(plenty.reason, "time_plenty");

  // Waktu mepet (50s, estimasi 3 ikan ~80s) -> memicu & saring affordableIds agar tidak overtime
  const triggered = H.evaluateAntiRugi({
    enabled: true,
    hasPearlInSession: false,
    remainingOxygenSec: 50,
    fishes,
    playerPos,
    quota
  });
  assert.equal(triggered.trigger, true);
  assert.ok(triggered.affordableIds.length >= 1 && triggered.affordableIds.length < fishes.length,
    "Harus membatasi target agar tidak overtime");
});

test("diving-hunt: distanceFn (jarak jalur A*) menentukan ikan terdekat dan melewati ikan tak terjangkau", () => {
  const playerPos = { x: 0, z: -100, d: 10 };
  const fishes = [
    { i: 0, jenis: "kakap", cara: "tombak", x: 10, z: -100, d: 10, sudah: false },  // dekat lurus, tapi di balik batu
    { i: 1, jenis: "kakap", cara: "tombak", x: 0, z: -130, d: 10, sudah: false },   // lebih jauh lurus, jalur bebas
    { i: 2, jenis: "barakuda", cara: "tombak", x: 5, z: -105, d: 10, sudah: false } // termahal, terkurung batu
  ];
  const pathDist = new Map([[0, 80], [1, 30], [2, Infinity]]);
  const quota = { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 };
  const picked = H.pickNextFish({ mode: "all", fishes, playerPos, quota, distanceFn: (f) => pathDist.get(f.i) });
  assert.equal(picked?.i, 1, "barakuda tak terjangkau dilewati; kakap dengan jalur terpendek dipilih");

  const straight = H.pickNextFish({ mode: "all", fishes: fishes.slice(0, 2), playerPos, quota });
  assert.equal(straight?.i, 0, "tanpa distanceFn tetap garis lurus");
});

test("diving-hunt: createSkipList melewati ikan sementara lalu mencoba lagi setelah TTL", () => {
  const skip = H.createSkipList();
  skip.add(3, 1000);
  skip.add(4, 1000, 500);
  assert.ok(skip.ids.has(3) && skip.ids.has(4));

  skip.prune(1499);
  assert.ok(skip.ids.has(4), "belum kedaluwarsa");
  skip.prune(1500);
  assert.equal(skip.ids.has(4), false, "TTL khusus kedaluwarsa");
  assert.ok(skip.ids.has(3), "TTL bawaan masih berlaku");

  skip.prune(1000 + H.CFG.skipTtlMs);
  assert.equal(skip.ids.size, 0);

  // Ikan yang dilewati tidak dipilih selama masih di daftar
  const fishes = [{ i: 7, jenis: "barakuda", cara: "tombak", x: 1, z: 1, d: 5, sudah: false }];
  const opts = { mode: "all", fishes, playerPos: { x: 0, z: 0, d: 5 }, quota: { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 } };
  skip.add(7, 0);
  assert.equal(H.pickNextFish({ ...opts, skippedSet: skip.ids }), null);
  skip.clear();
  assert.equal(H.pickNextFish({ ...opts, skippedSet: skip.ids })?.i, 7);
});

test("diving-hunt: effectiveHuntSettings memaksa buru saat anti-rugi tanpa mengubah setelan pengguna", () => {
  const user = { enabled: false, mode: "near_route", force: false };
  assert.deepEqual(H.effectiveHuntSettings(user, true), { enabled: true, mode: "all", force: true });
  assert.deepEqual(user, { enabled: false, mode: "near_route", force: false });
  assert.deepEqual(H.effectiveHuntSettings(user, false), user);
  assert.notEqual(H.effectiveHuntSettings(user, false), user);
});
