// game-bridge (dunia halaman): modul murni diuji lewat import, runtime start()/stop() di vm.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { runModule } from "./helpers/bundle.mjs";

const pancing = await import("../src/features/game-bridge/pancing-fetch.ts");
const scene = await import("../src/features/game-bridge/diving-scene.ts");
const ojol = await import("../src/features/game-bridge/ojol-autopilot.ts");
const fiber = await import("../src/features/game-bridge/fiber.ts");
const tpu = await import("../src/features/game-bridge/tpu.ts");
const mancing = await import("../src/features/game-bridge/mancing-engine.ts");
const hooks = await import("../src/features/game-bridge/prototype-hooks.ts");
const kru = await import("../src/features/game-bridge/kru-log.ts");

test("pancing-fetch: rute, body, dan klasifikasi respons umpan", () => {
  assert.equal(pancing.classifyFetchRoute("POST", "/api/pancing"), "pancing");
  assert.equal(pancing.classifyFetchRoute("POST", "/api/pancing?x=1"), "pancing");
  assert.equal(pancing.classifyFetchRoute("POST", "/api/pancing/kru"), "pancing-kru");
  assert.equal(pancing.classifyFetchRoute("POST", "/api/kantor"), "kantor");
  assert.equal(pancing.classifyFetchRoute("GET", "/api/pancing"), null);
  assert.equal(pancing.classifyFetchRoute("POST", "/api/pancingan"), null);
  assert.deepEqual(pancing.describeFetchCall({ url: "/api/kantor", method: "post" }, undefined), { url: "/api/kantor", method: "POST" });
  assert.deepEqual(pancing.parseJsonBody({ body: "[1" }), {});
  assert.deepEqual(pancing.parseJsonBody({ body: "5" }), {});
  assert.deepEqual(pancing.parseJsonBody({ body: '{"aksi":"cek"}' }), { aksi: "cek" });

  const mem = pancing.createCastMemory();
  const cast = pancing.classifyPancingResponse({ aksi: "lempar", umpan: "cacing", kail: 9 }, { lemparan: { id: "L1" } }, mem);
  assert.deepEqual(cast.castStarted, { id: "L1", umpan: "cacing", kail: 3 });
  assert.equal(cast.baitLost, null);
  // cek tanpa umpan: umpan diwarisi dari lemparan dengan id sama
  const eaten = pancing.classifyPancingResponse({ aksi: "cek", id: "L1" }, { dimakan: { pesan: "Dimakan kepiting" } }, mem);
  assert.deepEqual(eaten.baitLost, { id: "L1", reason: "dimakan", source: "cek", message: "Dimakan kepiting", umpan: "cacing" });
  const tarik = pancing.classifyPancingResponse({ aksi: "tarik", id: "L1", berhasil: "ya" }, { hasil: "PUTUS" }, mem);
  assert.ok("berhasil" in tarik.baitLost, "field berhasil tetap ada (undefined) seperti versi lama");
  assert.equal(tarik.baitLost.berhasil, undefined);
  assert.equal(tarik.baitLost.reason, "putus");
  assert.equal(pancing.classifyPancingResponse({ aksi: "tarik" }, { hasil: "dapat" }, mem).baitLost, null);
  assert.equal(pancing.classifyPancingResponse({ aksi: "cek" }, { lemparan: { status: "habis" } }, mem).baitLost.reason, "lepas_cek");
  assert.deepEqual(pancing.classifyPancingResponse({ aksi: "lempar" }, null, mem), { castStarted: null, baitLost: null });
  // umpan bukan string diabaikan, jatuh ke umpan terakhir
  assert.equal(pancing.classifyPancingResponse({ aksi: "batal", umpan: { x: 1 } }, {}, mem).baitLost.umpan, "cacing");
  assert.equal(pancing.kruResponseMessage({ error: { message: "x" } }), "x");
  assert.equal(pancing.kruResponseMessage("oops"), null);
});

test("diving-scene: parser perintah auto-pilot menolak detail rusak", () => {
  assert.equal(scene.parseAutopilotCommand({ action: "start" }).action, null, "start tanpa target diabaikan");
  assert.equal(scene.parseAutopilotCommand({ action: "start", target: { i: 1, x: "1", z: 2 } }).action, null);
  const ok = scene.parseAutopilotCommand({
    action: "start", target: { i: 4, x: 1, z: -2, d: 12, kategori: "langka", hari: "2026-12-03" },
    autoOpen: false, swimSpeed: 7, teleport: "ya", fishHunt: { enabled: 1, mode: "x", remainingShells: [{ i: 1, x: 1, z: 2 }, null, { x: "a" }] }
  });
  assert.equal(ok.action, "start");
  assert.deepEqual(ok.target.detail, { i: 4, x: 1, z: -2, d: 12, kategori: "langka", hari: "2026-12-03" });
  assert.equal(ok.autoOpen, false);
  assert.equal(ok.autoChain, true);
  assert.equal(ok.swimSpeed, undefined);
  assert.equal(ok.teleport, undefined);
  assert.equal(ok.fishHunt.enabled, true);
  assert.equal(ok.fishHunt.mode, "near_route");
  assert.equal(ok.fishHunt.remainingShells.length, 1);
  const fishOnly = scene.parseAutopilotTarget({ i: -1, fishOnly: true, hari: "h" });
  assert.equal(fishOnly.fishOnly, true);
  assert.deepEqual(fishOnly.detail, { i: -1, fishOnly: true, hari: "h" });
  assert.equal(scene.parseSwimSpeed({ mult: "2" }), 2);
  assert.equal(scene.parseSwimSpeed({ mult: 2.5 }), null);
  assert.equal(scene.parseStoredSwimSpeed("abc"), 1);
  assert.deepEqual(scene.parseFishHuntConfig({ enabled: "1", mode: "all", force: true }), { mode: "all", force: true });
});

test("diving-scene: kerang, ikan, geometri, dan waypoint", () => {
  const sc = {
    opts: { hari: "2026-12-03" },
    kerang: [
      { k: { i: 0, x: 1.04, z: -5, d: 10 }, y: -10.2, dibuka: true },
      { k: { i: 1, x: 2, z: -6 }, y: -3 },
      "rusak"
    ],
    dunia: { batuBesar: [{ x: 2, y: -2.7, z: -6, r: 3 }, { x: "x" }], tinggi: () => -40 },
    tangkapan: { ekor: [{ t: { i: 7 }, j: { id: "kerapu", nama: "Kerapu", cara: "tombak" }, pos: { x: 1, y: -4, z: 2 }, sudah: true }, { t: {} }] }
  };
  assert.equal(scene.shellOpenSignature(sc.kerang), "100");
  const { list, reach } = scene.buildRealKerangList(sc, (pos) => pos.y > -5);
  assert.deepEqual(list[0], { i: 0, x: 1, z: -5, d: 10, y: -10.2, dibuka: true, unreachable: true });
  assert.equal(list[1].d, 3);
  assert.equal(reach.get(1), true);
  assert.equal(list.length, 3);

  assert.equal(scene.findShellItem(sc, { i: 1, x: 2, z: -6, hari: "2026-12-03" }).y, -3);
  assert.equal(scene.findShellItem(sc, { i: 1, x: 2, z: -6, hari: "2026-12-02" }), null, "hari lain");
  assert.equal(scene.findShellItem(sc, { i: 1, x: 9, z: -6, hari: null }), null, "lokasi berubah");

  const fishes = scene.extractFishList(sc);
  assert.equal(fishes.length, 1);
  assert.deepEqual(fishes[0], { i: 7, jenis: "kerapu", nama: "Kerapu", cara: "tombak", x: 1, y: -4, z: 2, d: 4, sudah: true });
  assert.equal(scene.countCaught(sc.tangkapan.ekor), 1);

  const rocks = scene.sceneRocks(sc);
  assert.equal(rocks.length, 1);
  assert.ok(scene.isOpeningRangeInsideRock(rocks, 2, -2.7, -6, 1));
  assert.equal(Math.round(scene.nearestRockGap(rocks, 2, -2.7, -1)), 2);
  assert.equal(scene.turnAngleSmooth(3, -3, 0.1).toFixed(4), (3 + 0.1).toFixed(4), "jalur terpendek melewati ±π");
  assert.equal(scene.turnAngleSmooth(undefined, 1, 0.1), 1);

  const tp = scene.computeTeleportPosition(500, 5, 0, { surfaceY: -0.35, rocks: [], floorFn: () => -20 });
  assert.deepEqual(tp, { x: 318, y: -0.35, z: -8 });
  const out = scene.computeTeleportPosition(2.5, -2.7, -6, { surfaceY: undefined, rocks, floorFn: null });
  assert.ok(Math.abs(Math.hypot(out.x - 2, out.y + 2.7, out.z + 6) - 3.65) < 1e-9, "didorong keluar dari batu");

  const cache = scene.createDivePathCache();
  const goal = { x: 0, z: -100, d: 5 };
  assert.equal(scene.resolvePlannedDiveWaypoint(cache, { x: 0, y: -5, z: 0 }, goal, 0, [], null, () => assert.fail()), goal);
  let plans = 0;
  const plan = () => { plans++; return { points: [{ x: 0, y: -5, z: 0 }, { x: 10, y: -8, z: -50 }, { x: 0, y: -5, z: -100 }] }; };
  const wp = scene.resolvePlannedDiveWaypoint(cache, { x: 0, y: -5, z: 0 }, goal, 0, [{}], null, plan);
  assert.deepEqual(wp, { x: 10, z: -50, d: 8 });
  scene.resolvePlannedDiveWaypoint(cache, { x: 0, y: -5, z: -1 }, goal, 100, [{}], null, plan);
  assert.equal(plans, 1, "tujuan sama: jalur tidak dihitung ulang");
  assert.equal(scene.resolvePlannedDiveWaypoint(cache, { x: 10, y: -8, z: -50 }, goal, 200, [{}], null, plan), goal, "waypoint terakhir: tujuan");
  assert.equal(cache.reachable, true);

  const blocked = scene.createDivePathCache();
  scene.resolvePlannedDiveWaypoint(blocked, { x: 0, y: -5, z: 0 }, goal, 0, [{}], null,
    () => ({ points: [{ x: 0, y: -5, z: 0 }, { x: 0, y: -5, z: -100 }], reachable: false }));
  assert.equal(blocked.reachable, false, "A* gagal: tujuan ditandai tak terjangkau");
  scene.resetDivePathCache(blocked);
  assert.equal(blocked.points, null);
  assert.equal(blocked.reachable, true);
});

test("diving-scene: jarak jalur A* ke ikan di-cache dan Infinity bila terkurung", () => {
  const pos = { x: 0, y: -5, z: 0 };
  const fish = { i: 7, x: 0, y: -5, z: -40 };
  assert.equal(scene.fishPathDistance(new Map(), pos, fish, 0, [], null, () => assert.fail()), 40, "tanpa batu: garis lurus");

  let plans = 0;
  const detour = () => { plans++; return { points: [pos, { x: 30, y: -5, z: -20 }, { x: 0, y: -5, z: -40 }], reachable: true }; };
  const cache = new Map();
  const d = scene.fishPathDistance(cache, pos, fish, 0, [{}], null, detour);
  assert.ok(Math.abs(d - 2 * Math.hypot(30, 20)) < 1e-9, "panjang jalur memutar");
  scene.fishPathDistance(cache, { x: 1, y: -5, z: 0 }, fish, 500, [{}], null, detour);
  assert.equal(plans, 1, "pemain bergeser sedikit dalam TTL: pakai cache");
  scene.fishPathDistance(cache, pos, fish, 500 + scene.FISH_PATH_CFG.ttlMs, [{}], null, detour);
  assert.equal(plans, 2, "TTL habis: hitung ulang");

  const stuck = scene.fishPathDistance(new Map(), pos, fish, 0, [{}], null, () => ({ points: [pos, fish], reachable: false }));
  assert.equal(stuck, Infinity);
  assert.equal(scene.polylineLength([{ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }, { x: 3, y: 4, z: 12 }]), 17);
});

test("diving-scene: teks aksi live", () => {
  const base = { pos: { x: 0, y: -5, z: 0 }, tertangkap: false, kunci: false, sharkMode: "clear", active: true, phase: "swim",
    target: null, opener: null, now: 1000, fishTarget: null, antiRugiActive: false, teleport: false, swimSpeedMult: 2 };
  assert.match(scene.computeLiveAction({ ...base, pos: null }), /Waiting for the Diving scene/);
  assert.match(scene.computeLiveAction({ ...base, sharkMode: "flee" }), /Fleeing the shark/);
  const target = scene.parseAutopilotTarget({ i: 3, x: 0, z: 10, d: 5 });
  assert.equal(scene.computeLiveAction({ ...base, target }), "Swimming 2x to Kerang #3 (10.0 m)");
  assert.match(scene.computeLiveAction({ ...base, target, phase: "open", opener: { state: "settle", settleUntil: 3500 } }), /Waiting 3s before opening Kerang #3/);
  assert.match(scene.computeLiveAction({ ...base, fishTarget: { x: 0, y: -5, z: 2, cara: "tangan", nama: "Udang" }, antiRugiActive: true }),
    /No-loss: Catching Udang \(2\.0 m\)/);
});

test("diving-scene: ambil-alih manual menjeda lalu lanjut setelah tombol dilepas", () => {
  const m = scene.createManualOverride(1500, 30000);
  assert.deepEqual(m.status(0), { paused: false, held: false, resumeInMs: 0 });
  assert.equal(m.press("KeyE", 0), false, "tombol non-gerak tidak menjeda");
  assert.equal(m.status(0).paused, false);
  assert.equal(m.press("KeyW", 100), true, "tekan pertama memulai jeda");
  assert.equal(m.press("KeyW", 130), false, "auto-repeat bukan jeda baru");
  assert.equal(m.press("KeyA", 200), false);
  m.release("KeyW", 500);
  assert.equal(m.status(600).held, true, "masih ada tombol ditekan");
  m.release("KeyA", 1000);
  assert.deepEqual(m.status(2000), { paused: true, held: false, resumeInMs: 500 });
  assert.equal(m.press("KeyD", 2100), false, "tekan lagi saat hitung mundur tetap jeda yang sama");
  m.release("KeyD", 2200);
  assert.equal(m.status(3699).paused, true);
  assert.equal(m.status(3700).paused, false, "lanjut 1,5 dtk setelah lepas");

  m.press("KeyS", 5000);
  m.releaseAll(6000);
  assert.equal(m.status(7499).paused, true, "blur dianggap lepas tombol");
  assert.equal(m.status(7500).paused, false);

  m.press("ArrowUp", 10000);
  assert.equal(m.status(39000).held, true);
  assert.equal(m.status(41000).held, false, "keyup hilang: tombol basi dianggap lepas");
  assert.equal(m.status(42600).paused, false);

  m.press("Space", 50000);
  m.reset();
  assert.equal(m.status(50001).paused, false, "reset saat auto-pilot berhenti/mulai");

  const base = { pos: { x: 0, y: -5, z: 0 }, tertangkap: false, kunci: false, sharkMode: "clear", active: true, phase: "swim",
    target: scene.parseAutopilotTarget({ i: 3, x: 0, z: 10, d: 5 }), opener: null, now: 0, fishTarget: null,
    antiRugiActive: false, teleport: false, swimSpeedMult: 1 };
  assert.match(scene.computeLiveAction({ ...base, manual: { paused: true, held: true, resumeInMs: 1500 } }), /Manual control \(release keys/);
  assert.match(scene.computeLiveAction({ ...base, manual: { paused: true, held: false, resumeInMs: 800 } }), /Autopilot resumes in 0\.8s/);
  assert.match(scene.computeLiveAction({ ...base, manual: { paused: false, held: false, resumeInMs: 0 } }), /to Kerang #3/);
});

// Graf jalan seperti modul 914801 game: "x,y" -> { links: Set("E"|"S"|"W"|"N") }, link dua arah.
function roadGraph(segments) {
  const roads = new Map();
  const node = (x, y) => {
    const k = `${x},${y}`;
    if (!roads.has(k)) roads.set(k, { x, y, links: new Set() });
    return roads.get(k);
  };
  for (const [ax, ay, bx, by] of segments) {
    const dx = Math.sign(bx - ax);
    const dy = Math.sign(by - ay);
    for (let x = ax, y = ay; ; x += dx, y += dy) {
      const n = node(x, y);
      if (x !== ax || y !== ay) n.links.add(dx ? (dx > 0 ? "W" : "E") : (dy > 0 ? "N" : "S"));
      if (x === bx && y === by) break;
      n.links.add(dx ? (dx > 0 ? "E" : "W") : (dy > 0 ? "S" : "N"));
    }
  }
  return roads;
}

// Kisi: jalan horizontal y=0 dan y=4 (x 0..8), vertikal x=0, x=4, x=8 (y 0..4).
const grid = () => roadGraph([[0, 0, 8, 0], [0, 4, 8, 4], [0, 0, 0, 4], [4, 0, 4, 4], [8, 0, 8, 4]]);
const kemudiAt = (over) => ({ from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, t: 0.5, dir: [1, 0], belok: null, jalan: true, tunggu: false, speed: 3, ...over });
const memo = () => ({ lastPutarAt: 0, lastJalanAt: 0 });

test("ojol-autopilot: pathfinder BFS memilih jalan terdekat di graf jalan game", () => {
  const roads = grid();
  const path = ojol.findRoadPath(roads, { x: 0, y: 0 }, { x: 8, y: 4 });
  assert.equal(path.length, 13, "12 langkah: 8 ke timur + 4 ke selatan");
  assert.deepEqual(path[0], { x: 0, y: 0 });
  assert.deepEqual(path.at(-1), { x: 8, y: 4 });
  assert.equal(ojol.findRoadPath(roads, { x: 0, y: 0 }, { x: 20, y: 20 }), null, "tujuan bukan jalan");
  assert.deepEqual(ojol.nearestRoadTile(roads, { x: 4.4, y: 2.2 }), { x: 4, y: 2 });
  assert.deepEqual(ojol.nearestRoadTile(roads, { x: 2.2, y: 1.6 }), { x: 2, y: 0 }, "di luar jalan: petak jalan terdekat");
  assert.deepEqual(ojol.leftOf([1, 0]), [0, -1], "menghadap timur, kiri = utara (y ke selatan)");
  assert.deepEqual(ojol.rightOf([0, 1]), [-1, 0], "menghadap selatan, kanan = barat");
});

test("ojol-autopilot: antre belok tepat sebelum persimpangan, lurus bila searah", () => {
  const roads = grid();
  const goal = { x: 4, y: 4 };
  // Menuju simpang (4,0) dari barat: tujuan di selatan -> belok kanan diantre.
  const turn = ojol.planOjolSteer({ roads, goal, held: false, now: 10_000, pos: { x: 3.5, y: 0 },
    kemudi: kemudiAt({ from: { x: 3, y: 0 }, to: { x: 4, y: 0 } }) }, memo());
  assert.equal(turn.command, "kanan");
  assert.equal(turn.connected, true);
  assert.ok(Math.abs(turn.tilesLeft - 4.5) < 1e-9);
  // Belok sudah terantre: tidak mengirim ulang (setKemudi belok yang sama = batal di game).
  const queued = ojol.planOjolSteer({ roads, goal, held: false, now: 10_050, pos: { x: 3.6, y: 0 },
    kemudi: kemudiAt({ from: { x: 3, y: 0 }, to: { x: 4, y: 0 }, belok: "kanan" }) }, memo());
  assert.equal(queued.command, null);
  // Petak sebelum simpang: lurus; belok lama yang salah dibatalkan dengan perintah yang sama.
  const straight = ojol.planOjolSteer({ roads, goal, held: false, now: 10_100, pos: { x: 2.5, y: 0 },
    kemudi: kemudiAt({ from: { x: 2, y: 0 }, to: { x: 3, y: 0 } }) }, memo());
  assert.equal(straight.command, null);
  const cancel = ojol.planOjolSteer({ roads, goal, held: false, now: 10_100, pos: { x: 2.5, y: 0 },
    kemudi: kemudiAt({ from: { x: 2, y: 0 }, to: { x: 3, y: 0 }, belok: "kiri" }) }, memo());
  assert.equal(cancel.command, "kiri");
  // Berhenti di simpang menunggu "Pilih arah": belok langsung dikirim.
  const wait = ojol.planOjolSteer({ roads, goal: { x: 8, y: 4 }, held: false, now: 10_200, pos: { x: 4, y: 4 },
    kemudi: kemudiAt({ from: { x: 4, y: 4 }, to: { x: 4, y: 4 }, t: 0, dir: [0, 1], jalan: false, tunggu: true, speed: 0 }) }, memo());
  assert.equal(wait.command, "kiri", "menghadap selatan, timur = kiri");
});

test("ojol-autopilot: putar balik bila tujuan di belakang, jalan bila diam, berhenti di tujuan", () => {
  const roads = grid();
  const m = memo();
  const back = ojol.planOjolSteer({ roads, goal: { x: 0, y: 4 }, held: false, now: 10_000, pos: { x: 2.5, y: 0 },
    kemudi: kemudiAt({ from: { x: 2, y: 0 }, to: { x: 3, y: 0 } }) }, m);
  assert.equal(back.command, "putar");
  const again = ojol.planOjolSteer({ roads, goal: { x: 0, y: 4 }, held: false, now: 10_200, pos: { x: 2.5, y: 0 },
    kemudi: kemudiAt({ from: { x: 2, y: 0 }, to: { x: 3, y: 0 } }) }, m);
  assert.equal(again.command, null, "jeda putar balik: tidak bolak-balik tiap tick");

  const idle = kemudiAt({ from: { x: 1, y: 0 }, to: { x: 2, y: 0 }, t: 0.2, jalan: false, speed: 0 });
  const go = ojol.planOjolSteer({ roads, goal: { x: 8, y: 0 }, held: false, now: 20_000, pos: { x: 1.2, y: 0 }, kemudi: idle }, memo());
  assert.equal(go.command, "jalan");
  const heldRes = ojol.planOjolSteer({ roads, goal: { x: 8, y: 0 }, held: true, now: 20_000, pos: { x: 1.2, y: 0 }, kemudi: idle }, memo());
  assert.equal(heldRes.command, null, "game menahan kendaraan: tidak dipaksa jalan");

  const near = ojol.planOjolSteer({ roads, goal: { x: 8, y: 0 }, held: false, now: 30_000, pos: { x: 7.3, y: 0 },
    kemudi: kemudiAt({ from: { x: 7, y: 0 }, to: { x: 8, y: 0 } }) }, memo());
  assert.equal(near.arrived, true);
  assert.equal(near.command, "berhenti");
  const parked = ojol.planOjolSteer({ roads, goal: { x: 8, y: 0 }, held: false, now: 30_000, pos: { x: 7.12, y: 0 },
    kemudi: kemudiAt({ from: { x: 7, y: 0 }, to: { x: 8, y: 0 }, t: 0.12, jalan: false, speed: 0 }) }, memo());
  assert.equal(parked.arrived, true, "radius sampai sama dengan game (0,9)");
  assert.equal(parked.command, null, "sudah berhenti di tujuan: tidak dijalankan lagi");
  const braking = ojol.planOjolSteer({ roads, goal: { x: 8, y: 0 }, held: false, now: 30_000, pos: { x: 7.05, y: 0 },
    kemudi: kemudiAt({ from: { x: 7, y: 0 }, to: { x: 8, y: 0 }, t: 0.05, speed: 4 }) }, memo());
  assert.equal(braking.arrived, false);
  assert.equal(braking.command, "berhenti", "rem lebih awal sesuai laju agar berhenti di dalam radius");
  const lost = ojol.planOjolSteer({ roads, goal: { x: 20, y: 20 }, held: false, now: 30_000, pos: { x: 1.5, y: 0 },
    kemudi: kemudiAt() }, memo());
  assert.equal(lost.connected, false);
  assert.equal(lost.command, "berhenti", "tanpa jalan ke tujuan: berhenti, tidak menebak arah");
});

test("ojol-autopilot: pembaca rute/kemudi dan perintah", () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }];
  const to = { x: 10, y: 10 };
  assert.equal(ojol.readOjolRoute({ nav: { route: { pts: [{ x: 0, y: "1" }], to } } }), null);
  assert.equal(ojol.readOjolRoute({ nav: { route: { pts, to } } }).pts.length, 3);
  assert.equal(ojol.readOjolRoute({ kemudiTujuan: { nav: { route: { pts, to } } } }), null, "kemudiTujuan basi saat trip Ojol");
  assert.equal(ojol.readKemudi({ from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, dir: [1] }), null);
  assert.equal(ojol.readKemudi(kemudiAt({ belok: 3 })).belok, null);
  assert.equal(ojol.parseOjolCommand({ action: "start" }), "start");
  assert.equal(ojol.parseOjolCommand({ action: "go" }), null);
});

test("fiber, tpu, mancing-engine: pembaca objek game", () => {
  const ref = { current: { me: { x: 1, y: 2 }, yaw: 0.5, bukaK: 2 } };
  const hookA = { memoizedState: ref, next: null };
  hookA.next = hookA; // daftar hook berputar tidak boleh menggantung
  const el = { "__reactFiber$abc": { memoizedState: hookA, return: { memoizedState: { memoizedState: { current: 5 } }, return: null } } };
  const refs = fiber.collectFiberRefs(fiber.fiberOf(el));
  assert.ok(refs.length >= 1 && refs.every((r) => r === ref.current));
  assert.ok(tpu.isTpuFiberInstance(refs[0]));
  assert.deepEqual(tpu.tpuDataFromInstance(refs[0]), { x: 1, y: 2, yaw: 0.5, geledahId: null, bukaK: 2 });
  assert.equal(tpu.tpuDataFromKeadaan({}, { x: 1 }), null);
  assert.deepEqual(tpu.parseTpuStick({ turn: "1", forward: 0.5 }), { turn: 0, forward: 0.5 });
  assert.equal(tpu.parseTpuTeleport({ x: 1 }), null);
  assert.deepEqual(tpu.parseTpuTeleport({ x: 1, y: 2, h: "n" }), { x: 1, y: 2, h: null });
  assert.ok(fiber.isVillageFiberInstance({ kind: "three", walk: {} }));

  assert.equal(mancing.readMancingPose(null), null);
  assert.deepEqual(mancing.parseSteerDetail({ gas: "1", belok: -2 }), { gas: 0, belok: -2 });
  const keys = new Set(["d"]);
  mancing.applyMancingSteer({ keys }, 0.8, 0.9);
  assert.deepEqual([...keys].sort(), ["a", "w"]);
  assert.equal(mancing.recoverDeadlockedMancingCast({ kail: "x" }, true), false);
  assert.equal(mancing.recoverDeadlockedMancingCast(null, true), false);
});

test("prototype-hooks: hanya fungsi yang dibungkus; setelah stop pembungkus pass-through", () => {
  const proto = {};
  const seen = [];
  const sink = {
    keadaan: () => {}, shells: () => {}, tpu: () => {}, warn: () => {},
    posisi: (self, res) => seen.push(res),
    village: (self) => seen.push("village")
  };
  const release = hooks.installPrototypeHooks(sink, proto);
  const obj = Object.create(proto);
  obj.posisi = () => ({ x: 1 });
  obj.setKemudi = function (v) { return v + 1; };
  obj.keadaan = { bukan: "fungsi" };
  assert.deepEqual(obj.posisi(), { x: 1 });
  assert.equal(obj.setKemudi(1), 2);
  assert.deepEqual(obj.keadaan, { bukan: "fungsi" });
  assert.deepEqual(seen, [{ x: 1 }, "village"]);
  release();
  assert.deepEqual(obj.posisi(), { x: 1 }, "fungsi game tetap jalan setelah stop");
  assert.equal(seen.length, 2);
});

test("kru-log: ring buffer dan nama kapten", () => {
  const buf = [];
  for (let i = 0; i < 5; i++) kru.pushKruLog(buf, "x", { n: i }, new Date(0), 3);
  assert.deepEqual(buf.map((e) => e.n), [2, 3, 4]);
  assert.equal(buf[0].t, "1970-01-01T00:00:00.000Z");
  assert.equal(kru.parseKaptenNama({ nama: "Baelz" }), "Baelz");
  assert.equal(kru.parseKaptenNama({ nama: { x: 1 } }), "");
});

function makeHarness() {
  const listeners = new Map();
  const target = () => ({
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; }
  });
  let seq = 0;
  const timers = new Map();
  const origFetch = () => Promise.resolve({ ok: true, status: 200, clone() { return this; }, json: () => Promise.resolve({}) });
  const win = {
    ...target(),
    console: { log() {}, warn() {}, error() {} },
    performance: { now: () => 1000 },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearInterval: (h) => timers.delete(h),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => timers.delete(h),
    location: { href: "https://www.kampungsebelah.com/diving", pathname: "/diving" },
    localStorage: { getItem: () => null },
    fetch: origFetch
  };
  win.document = {
    ...target(),
    hidden: false, visibilityState: "visible", hasFocus: () => true,
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null
  };
  win.window = win;
  win.globalThis = win;
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { win, timers, count, origFetch, ctx: vm.createContext(win) };
}

test("game-bridge runtime: stop() dari start() melepas listener, interval, fetch, dan hook", () => {
  const h = makeHarness();
  const ns = runModule("features/game-bridge/page.ts", h.ctx);
  const stop = ns.start();
  assert.ok(h.count() >= 20, `listener terpasang: ${h.count()}`);
  // R6.0: loop sinkron dan auto-pilot diving satu callback 50 ms (urutan sama); interval auto-pilot Ojol
  // hanya hidup selama autopilot aktif.
  assert.equal([...h.timers.values()].filter((t) => t.ms === 50).length, 1, "loop sinkron + auto-pilot diving");
  assert.notEqual(h.win.fetch, h.origFetch);
  assert.equal(typeof h.win.__KS_DIVING_DUMP, "function");

  // Hook prototipe menangkap kapal mancing dan menyiarkan datanya.
  const updates = [];
  h.win.addEventListener("ks_mancing_data_update", (e) => updates.push(e.detail));
  const ship = vm.runInContext("(() => { const o = { perahu: true }; o.posisi = () => ({ x: 1, z: -50, h: 2 }); return o; })()", h.ctx);
  ship.posisi();
  assert.equal(h.win.__KS_MANCING_INSTANCE, ship);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].laju, 0);

  // Tick sinkron menyiarkan ks_diving_tick hanya bila ada scene diving di /diving.
  const ticks = [];
  h.win.addEventListener("ks_diving_tick", (e) => ticks.push(e.detail));
  const syncTick = [...h.timers.values()].find((t) => t.ms === 50).fn;
  h.win.__KS_SCENE_INSTANCE = undefined;
  syncTick();
  assert.equal(ticks.length, 0, "tanpa scene: tidak ada siaran");
  h.win.__KS_SCENE_INSTANCE = vm.runInContext("({ p: { x: 1, y: -2, z: 3 } })", h.ctx);
  syncTick();
  assert.equal(ticks.length, 1);

  // Pindah rute SPA: instance lama dilepas (tidak dipoll/ditahan dari GC), tick diving berhenti.
  h.win.location.pathname = "/mancing";
  syncTick();
  assert.equal(h.win.__KS_SCENE_INSTANCE, undefined);
  assert.equal(h.win.__KS_MANCING_INSTANCE, undefined);
  assert.equal(ticks.length, 1, "di luar /diving: tidak ada ks_diving_tick");
  // Instance yang masih hidup tertangkap lagi lewat hook pada panggilan berikutnya.
  ship.posisi();
  assert.equal(h.win.__KS_MANCING_INSTANCE, ship);
  syncTick();
  assert.equal(h.win.__KS_MANCING_INSTANCE, ship, "rute sama: instance tidak dilepas lagi");
  assert.equal(ticks.length, 1, "kapal mancing sebagai scene tidak memicu tick diving");
  const extra = 2;
  const before = updates.length;

  stop();
  assert.equal(h.count(), extra, "hanya listener milik tes yang tersisa");
  assert.equal(h.timers.size, 0);
  assert.equal(h.win.fetch, h.origFetch, "fetch asli dipulihkan");
  assert.equal(h.win.__KS_PANCING_FETCH_HOOKED, false);
  assert.equal(h.win.__KS_DIVING_DUMP, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(ship.posisi())), { x: 1, z: -50, h: 2 }, "metode game tetap berfungsi setelah stop");
  assert.equal(updates.length, before, "hook pass-through: tidak ada siaran setelah stop");
});

test("game-bridge: pelacak rute SPA dan rute diving", async () => {
  const page = await import("../src/features/game-bridge/page.ts");
  const changed = page.createRouteChangeWatch();
  assert.equal(changed("/diving"), false, "panggilan pertama hanya mencatat");
  assert.equal(changed("/diving"), false);
  assert.equal(changed("/mancing"), true);
  assert.equal(changed("/mancing"), false);
  assert.equal(changed("/diving"), true);
  assert.equal(page.isDivingPath("/diving"), true);
  assert.equal(page.isDivingPath("/diving/x"), true);
  assert.equal(page.isDivingPath("/mancing"), false);
});

test("game-bridge: fiber scan berhenti di /diving begitu scene tertangkap", async () => {
  const page = await import("../src/features/game-bridge/page.ts");
  const only = (...kinds) => (k) => kinds.includes(k);
  assert.equal(page.fiberScanWanted("/diving", only()), true);
  assert.equal(page.fiberScanWanted("/diving", only("scene")), false, "mancing/TPU/desa tidak ada di /diving");
  assert.equal(page.fiberScanWanted("/mancing", only("scene")), true);
  assert.equal(page.fiberScanWanted("/mancing", only("scene", "mancing", "tpu", "village")), false);
});

test("diving-scene: berlian chams (oktahedron) dan ukurannya", () => {
  const out = new Float32Array(scene.DIAMOND_VERTICES * 3 * 2);
  const c = { x: 10, y: -5, z: -20 };
  const next = scene.writeDiamond(out, 0, c, 1, 2);
  assert.equal(next, scene.DIAMOND_VERTICES);
  const ys = [];
  for (let i = 0; i < next; i++) ys.push(out[i * 3 + 1]);
  assert.equal(Math.max(...ys), -3, "puncak atas = c.y + halfH");
  assert.equal(Math.min(...ys), -7, "puncak bawah = c.y - halfH");
  assert.equal(scene.writeDiamond(out, 2 * scene.DIAMOND_VERTICES, c, 1, 2), 2 * scene.DIAMOND_VERTICES, "kapasitas penuh: tidak ditulis");

  const near = scene.chamsDiamondSize(1, 2);
  const far = scene.chamsDiamondSize(1, 120);
  assert.ok(far.halfW > near.halfW, "ikan jauh: berlian lebih besar agar tetap terlihat");
  assert.ok(scene.chamsDiamondSize(1, 10_000).halfW <= 3);
  assert.equal(near.halfH, near.halfW * 1.5);
});

test("diving-wallhack: chams 3D menggambar berlian untuk ikan tanpa model game dan hilang saat dimatikan", async (t) => {
  const { createDivingWallhack, hexColorNumber } = await import("../src/features/game-bridge/diving-wallhack.ts");
  class Attr { constructor(arr) { this.array = arr; this.needsUpdate = false; } }
  class Geom {
    constructor() { this.attrs = {}; this.range = null; }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? new Attr(new Float32Array(3)); }
    setDrawRange(s, c) { this.range = [s, c]; }
  }
  class Mat { constructor(o = {}) { Object.assign(this, o); } }
  class Mesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.parent = null; } }
  const root = { children: [], add(m) { m.parent = root; this.children.push(m); }, remove(m) { m.parent = null; this.children = this.children.filter((c) => c !== m); } };
  const fish = (i, id, x, z, extra = {}) => ({ t: { i, panjang: 0.8 }, j: { id, cara: "tombak", nama: id }, g: null, pos: { x, y: -10, z }, kaburT: 0, sudah: false, diambil: false, ...extra });
  const sc = {
    scene: root,
    p: { x: 0, y: -5, z: 0 },
    tangkapan: {
      tali: { geometry: new Geom() },
      batang: new Mesh(new Geom(), new Mat()),
      ekor: [fish(0, "barakuda", 0, -90), fish(1, "selar", 30, -60), fish(2, "kakap", 5, -5, { sudah: true })]
    }
  };
  const listeners = new Map();
  const disposers = [];
  const life = {
    disposed: false,
    listen: (_t, type, fn) => { listeners.set(type, fn); return () => {}; },
    add: (fn) => { disposers.push(fn); return fn; }
  };
  // Global DOM minimal untuk overlay ESP 2D (tidak dipakai chams); dihapus lagi di akhir tes.
  const stubs = { window: {}, document: { getElementById: () => null }, HTMLCanvasElement: class {}, location: { pathname: "/diving" } };
  const added = Object.keys(stubs).filter((k) => !(k in globalThis));
  for (const k of added) globalThis[k] = stubs[k];
  t.after(() => { for (const k of added) delete globalThis[k]; });
  createDivingWallhack(life, { scene: () => sc, activeShellId: () => null, activeFishId: () => 1, reachable: () => null });

  listeners.get("ks_fish_wallhack_config")({ detail: { chams3d: true } });
  const visible = root.children.filter((m) => m.visible);
  assert.equal(visible.length, 2, "satu mesh per warna: barakuda (oranye) dan target (hijau); ikan sudah ditangkap dilewati");
  for (const m of visible) {
    assert.equal(m.material.depthTest, false, "menembus batu");
    assert.equal(m.material.fog, false, "tidak tertutup kabut laut");
    assert.deepEqual(m.geometry.range, [0, 24]);
  }
  assert.ok(visible.some((m) => m.material.color === hexColorNumber("#4ade80")), "target berwarna hijau");

  listeners.get("ks_fish_wallhack_config")({ detail: { chams3d: false } });
  assert.equal(root.children.filter((m) => m.visible).length, 0);
  for (const fn of disposers) fn();
  assert.equal(root.children.length, 0, "mesh dilepas saat lifecycle selesai");
});

test("diving-wallhack: proyektor ESP menghitung arah kamera sekali dan memakai ulang satu vektor", async () => {
  const { createProjector } = await import("../src/features/game-bridge/diving-wallhack.ts");
  let constructed = 0;
  let dirCalls = 0;
  class V3 {
    constructor(x = 0, y = 0, z = 0) { constructed++; this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    // Kamera ortografis sederhana menghadap -z: x,y dibagi 10, z dalam [0,1].
    project() { this.x /= 10; this.y /= 10; this.z = 0.5; return this; }
  }
  const camPos = new V3(0, 0, 0);
  const cam = { getWorldDirection(out) { dirCalls++; out.set(0, 0, -1); return out; } };
  constructed = 0;

  const project = createProjector(cam, camPos, 200, 100);
  assert.ok(project);
  assert.deepEqual(project({ x: 0, y: 0, z: -5 }), { x: 100, y: 50 });
  assert.deepEqual(project({ x: 10, y: -10, z: -5 }), { x: 200, y: 100 });
  assert.equal(project({ x: 0, y: 0, z: 5 }), null, "di belakang kamera");
  for (let i = 0; i < 50; i++) project({ x: i, y: 0, z: -3 });

  assert.equal(dirCalls, 1);
  assert.equal(constructed, 2, "satu vektor kerja + satu vektor arah, berapa pun entitasnya");

  assert.equal(createProjector(cam, { x: 0, y: 0, z: 0 }, 200, 100), null, "posisi kamera tanpa konstruktor Vector3");
});

test("game-bridge: auto-pilot Ojol hanya memberi perintah kemudi game, tanpa teleport atau rebut mode kemudi", () => {
  const h = makeHarness();
  const stop = runModule("features/game-bridge/page.ts", h.ctx).start();
  const w = { x: 3.5, y: 0, heading: 1.57, speed: 3, ride: "motor" };
  const calls = [];
  const keyOps = [];
  const inst = {
    walk: { w, obj: { rotation: { y: 1.57 } } },
    nav: { route: { pts: [{ x: 3.5, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }], to: { x: 4.2, y: 4.3 } } },
    navRoads: grid(),
    navParkir: () => ({ x: 4, y: 4 }),
    kemudiPakai: true,
    kemudi: kemudiAt({ from: { x: 3, y: 0 }, to: { x: 4, y: 0 } }),
    keys: { add: (k) => keyOps.push(`add:${k}`), delete: (k) => keyOps.push(`del:${k}`) },
    setKemudiMode: (v) => calls.push(`mode:${v}`),
    setKemudi(cmd) {
      calls.push(cmd);
      if (cmd === "kiri" || cmd === "kanan") this.kemudi = { ...this.kemudi, belok: this.kemudi.belok === cmd ? null : cmd };
    }
  };
  h.win.__KS_VILLAGE_INSTANCE = inst;
  const ticks = [];
  h.win.addEventListener("ks_ojol_nav_tick", (e) => ticks.push(e.detail));
  const before = new Set(h.timers.keys());
  h.win.dispatchEvent(new h.win.CustomEvent("ks_ojol_autopilot_command", { detail: { action: "start" } }));
  const nav = [...h.timers.entries()].find(([id, t]) => !before.has(id) && t.ms === 50)[1];
  for (let i = 0; i < 4; i++) nav.fn();
  assert.deepEqual(calls, ["kanan"], "satu belok kanan diantre, tidak dikirim ulang tiap tick");
  assert.deepEqual([w.x, w.y, w.heading], [3.5, 0, 1.57], "posisi & arah kendaraan tidak ditulis (tanpa teleport)");
  assert.equal(inst.walk.obj.rotation.y, 1.57);
  assert.deepEqual(keyOps, [], "tidak menahan tombol W");
  assert.equal(inst.kemudiPakai, true, "mode kemudi game tidak dimatikan");
  assert.ok(ticks.length >= 4 && ticks.at(-1).hasRoute === true && ticks.at(-1).connected === true);
  stop();
});

test("game-bridge: interval auto-pilot Ojol 50 ms hanya hidup selama autopilot aktif (R6.0)", () => {
  const h = makeHarness();
  const stop = runModule("features/game-bridge/page.ts", h.ctx).start();
  const fifty = () => [...h.timers.values()].filter((t) => t.ms === 50).length;
  assert.equal(fifty(), 1, "diam: hanya loop sinkron");
  const cmd = (action) => h.win.dispatchEvent(new h.win.CustomEvent("ks_ojol_autopilot_command", { detail: { action } }));
  cmd("start");
  assert.equal(fifty(), 2, "Start: tick navigasi 50 ms menyala");
  cmd("start");
  assert.equal(fifty(), 2, "Start ulang tidak menggandakan interval");
  cmd("stop");
  assert.equal(fifty(), 1, "Stop: interval dilepas");
  cmd("start");
  stop();
  assert.equal(h.timers.size, 0);
});
