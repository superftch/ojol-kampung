import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as tpu from "../src/features/tpu/engine.ts";
import { logsHtml } from "../src/shared/hud-shell.ts";
import { runModule } from "./helpers/bundle.mjs";

/** 23:30 WIB, 3 Des 2026 (jam angker). */
const ANGKER = Date.parse("2026-12-03T16:30:00Z");

/** Detail ks_tpu_game_state seperti yang dikirim bridge (tpuSudahFromFiber). */
function gameDetail(o = {}) {
  return {
    found: true, alasan: null, sesiId: "sesiA", hangus: "2026-12-03T18:00:00Z", pusakaAktif: true, tempat: "tpu",
    serverNow: ANGKER, dekat: null, jedaSampai: null, sudah: [], hasil: null, ...o
  };
}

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

  it("jam angker dari jam server game (port tA + b.o, 23:00 sampai 03:00 WIB)", () => {
    const at = (iso) => tpu.jamAngkerDari(Date.parse(iso));
    assert.deepStrictEqual(at("2026-11-23T16:30:00Z"), { isAngker: true, timeStr: "23:30 WIB" });
    assert.deepStrictEqual(at("2026-11-23T18:15:00Z"), { isAngker: true, timeStr: "01:15 WIB" });
    assert.deepStrictEqual(at("2026-11-23T07:00:00Z"), { isAngker: false, timeStr: "14:00 WIB" });
    assert.deepStrictEqual(at("2026-11-23T15:59:59Z"), { isAngker: false, timeStr: "22:59 WIB" });
    assert.deepStrictEqual(at("2026-11-23T20:00:00Z"), { isAngker: false, timeStr: "03:00 WIB" }, "03:00 sudah selesai (t < sampai)");
    assert.strictEqual(tpu.isJamAngker(23), true);
    assert.strictEqual(tpu.isJamAngker(2.999), true);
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

describe("TPU status geledah & sisi tembok (bundle live 2026-12-03)", () => {
  it("parseTpuGame hanya menerima state yang lengkap & sesuai bundle", () => {
    const ok = tpu.parseTpuGame(gameDetail({ sudah: ["sumur", "tong"], dekat: "sumur" }));
    assert.ok("game" in ok);
    assert.deepStrictEqual([...ok.game.sudah], ["sumur", "tong"]);
    assert.strictEqual(ok.game.dekat, "sumur");
    assert.strictEqual(ok.game.hangus, Date.parse("2026-12-03T18:00:00Z"));
    for (const [rusak, alasan] of [
      [{ found: false }, "TPU game component not found yet"],
      [{ alasan: "hook #12 (terdekat) doesn't match the game version" }, "hook #12 (terdekat) doesn't match the game version"],
      [{ serverNow: null }, "server clock unreadable"],
      [{ sudah: ["sumur", "bogus"] }, "searched-item list doesn't match"],
      [{ dekat: "bogus" }, "unknown nearby item"],
      [{ jedaSampai: "nanti" }, "cooldown unreadable"]
    ]) {
      assert.deepStrictEqual(tpu.parseTpuGame(gameDetail(rusak)), { alasan });
    }
    assert.deepStrictEqual(tpu.parseTpuGame("x"), { alasan: "no data" });
  });

  it("tpuStatus mengikuti cabang render tombol Geledah game", () => {
    const st = (o) => tpu.tpuStatus(tpu.parseTpuGame(gameDetail(o)).game);
    assert.deepStrictEqual(st({}), { kode: "siap", teks: "Ready to search · 12 items left", bisaCari: true });
    const jeda = st({ jedaSampai: ANGKER + 5 * 60_000 + 1 });
    assert.deepStrictEqual(jeda, { kode: "jeda", teks: "Can search again in 5m 00s", bisaCari: false });
    assert.strictEqual(st({ jedaSampai: ANGKER - 1 }).kode, "siap", "jeda yang sudah lewat diabaikan (L > B)");
    assert.strictEqual(st({ serverNow: Date.parse("2026-12-03T07:00:00Z") }).kode, "bukan-jam");
    assert.strictEqual(st({ pusakaAktif: false }).kode, "nonaktif");
    assert.strictEqual(st({ hangus: "2026-12-03T16:00:00Z" }).kode, "selesai-kunjungan");
    assert.strictEqual(st({ sudah: tpu.BENDA_TPU.map((b) => b.id) }).kode, "semua");
  });

  it("benda dalam rumah tidak dianggap tiba dari balik tembok", () => {
    const world = tpu.buildTpuWorld();
    const lemari = tpu.findBenda("lemari");
    // Di luar tembok timur (x1 rumah 50.5): 0.6 m dari kotak lemari tapi terhalang dinding.
    assert.ok(tpu.distanceToBox(50.9, 13.15, lemari.kotak) <= 1.0);
    assert.strictEqual(tpu.sameSideOfWalls(world, 50.9, 13.15, lemari), false);
    assert.strictEqual(tpu.arrivedAt(50.9, 13.15, lemari), false);
    // Tong di luar tembok utara: dari dalam dapur tidak boleh.
    const tong = tpu.findBenda("tong");
    assert.strictEqual(tpu.sameSideOfWalls(world, 44.7, 8.5, tong), false);
    // Meja dalam rumah dari teras: terhalang tembok depan.
    assert.strictEqual(tpu.sameSideOfWalls(world, 49.2, 16.8, tpu.findBenda("meja")), false);
  });

  it("semua titik berdiri berada di sisi tembok yang sama dengan bendanya dan dianggap tiba", () => {
    const world = tpu.buildTpuWorld();
    for (const b of tpu.BENDA_TPU) {
      assert.strictEqual(tpu.sameSideOfWalls(world, b.standX, b.standY, b), true, `${b.id} terhalang tembok`);
      assert.strictEqual(tpu.arrivedAt(b.standX, b.standY, b), true, `${b.id} belum dianggap tiba di titik berdiri`);
    }
  });
});

describe("TPU state game & garis penanda", () => {
  it("garisItems: ujung garis di pusat kotak benda yang belum digeledah, warna target berbeda", () => {
    const items = tpu.garisItems(new Set(["sumur"]), "lesung");
    assert.strictEqual(items.length, 11);
    const lesung = items.find((i) => i.id === "lesung");
    assert.strictEqual(lesung.color, tpu.GARIS_WARNA.target);
    assert.ok(Math.abs(lesung.x - 52.9) < 1e-9 && Math.abs(lesung.y - 15.625) < 1e-9);
    assert.ok(items.filter((i) => i.id !== "lesung").every((i) => i.color === tpu.GARIS_WARNA.belum));
  });

  it("bridge: parseTpuGaris memvalidasi, writeGaris menulis pita pemain -> benda", async () => {
    const bridge = await import("../src/features/game-bridge/tpu.ts");
    const p = bridge.parseTpuGaris({ on: true, items: [{ id: "sumur", x: 39.5, y: 21.5, h: 1, color: 0xffd24a }, { id: "<x>", x: 1, y: 1, h: 1, color: 1 }, { id: "tong", x: NaN, y: 1, h: 0, color: 1 }] });
    assert.strictEqual(p.on, true);
    assert.deepStrictEqual(p.items.map((i) => i.id), ["sumur"]);
    assert.strictEqual(bridge.parseTpuGaris("x").on, false);
    const arr = new Float32Array(bridge.GARIS_VERTICES * 3);
    const a = { x: 31.5, y: 2, z: 150 };
    const b = { x: 39.5, y: 1.6, z: 21.5 };
    assert.strictEqual(bridge.writeGaris(arr, 0, a, b, 0.1), bridge.GARIS_VERTICES);
    // Semua vertex berada dalam 0,05 m dari ruas a-b (pita tipis sepanjang garis).
    for (let i = 0; i < arr.length; i += 3) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((arr[i] - a.x) * dx + (arr[i + 1] - a.y) * dy + (arr[i + 2] - a.z) * dz) / (dx * dx + dy * dy + dz * dz)));
      const d = Math.hypot(arr[i] - (a.x + dx * t), arr[i + 1] - (a.y + dy * t), arr[i + 2] - (a.z + dz * t));
      assert.ok(d <= 0.0501, `vertex ${i / 3} melenceng ${d}`);
    }
    assert.strictEqual(bridge.writeGaris(new Float32Array(3), 0, a, b, 0.1), 0, "kapasitas kurang: tidak menulis");
    assert.strictEqual(bridge.writeGaris(arr, 0, a, { ...a }, 0.1), 0, "garis nol: tidak ditulis");
  });

  it("bridge: garis hanya meminjam konstruktor dari Mesh biasa, bukan InstancedMesh nisan/pohon", async () => {
    const bridge = await import("../src/features/game-bridge/tpu.ts");
    const geometry = { attributes: {} };
    const material = { type: "MeshLambertMaterial" };
    assert.strictEqual(bridge.isPlainMesh({ type: "Mesh", isMesh: true, geometry, material }), true);
    assert.strictEqual(bridge.isPlainMesh({ type: "InstancedMesh", isMesh: true, isInstancedMesh: true, geometry, material }), false);
    assert.strictEqual(bridge.isPlainMesh({ type: "SkinnedMesh", isMesh: true, isSkinnedMesh: true, geometry, material }), false);
    assert.strictEqual(bridge.isPlainMesh({ type: "Mesh", isMesh: true, geometry, material: [material] }), false);
  });

  it("bridge: geometri garis membawa normal (0,1,0) per vertex untuk material berpencahayaan", async () => {
    const bridge = await import("../src/features/game-bridge/tpu.ts");
    const n = bridge.garisNormals();
    assert.strictEqual(n.length, bridge.GARIS_VERTICES * 3);
    for (let i = 0; i < n.length; i += 3) assert.deepStrictEqual([n[i], n[i + 1], n[i + 2]], [0, 1, 0]);
  });

  it("bridge: garisArray hanya memakai Float32Array milik atribut (Float32BufferAttribute menyalin input)", async () => {
    const bridge = await import("../src/features/game-bridge/tpu.ts");
    class Float32BufferAttribute { constructor(arr, n) { this.array = new Float32Array(arr); this.itemSize = n; } }
    const input = new Float32Array(bridge.GARIS_VERTICES * 3);
    const attr = new Float32BufferAttribute(input, 3);
    const arr = bridge.garisArray(attr.array);
    assert.ok(arr && arr !== input, "menulis ke array atribut, bukan array masukan");
    assert.strictEqual(bridge.garisArray(new Float32Array(3)), null);
    assert.strictEqual(bridge.garisArray([0, 0, 0]), null);
  });

  it("bridge: tpuSudahFromFiber membaca hook JelajahTpu sesuai urutan bundle, tanpa tebakan", async () => {
    const bridge = await import("../src/features/game-bridge/tpu.ts");
    const chain = (vals) => vals.reduceRight((next, memoizedState) => ({ memoizedState, next }), null);
    const hookVals = () => [
      { current: null }, { current: null }, { current: null }, { current: "wss://x" }, [null, ["sesiA"]],
      "rumah", 3, 0.8, false, false, false,
      ANGKER, { id: "sumur", nama: "Sumur", luar: true }, ANGKER + 60_000, ["sumur", "tong"],
      { tahap: "hasil", perabot: { id: "sumur", nama: "Sumur" }, pusaka: { nama: "Keris", kecil: false }, kosong: "x", galat: null },
      { current: true }
    ];
    const sesi = { id: "sesiA", hangus: "2026-12-03T18:00:00Z", pusaka: { sudah: ["lesung"], aktif: true }, realtime: null };
    const comp = (vals) => ({ memoizedProps: { sesi, look: {}, nickname: "x", ringan: false }, memoizedState: chain(vals), return: null });
    const host = (c) => ({ memoizedProps: { className: "layar", "data-testid": "jelajah-tpu" }, memoizedState: null, return: c });
    const res = bridge.tpuSudahFromFiber(host(comp(hookVals())));
    assert.deepStrictEqual(res, {
      found: true, alasan: null, sesiId: "sesiA", hangus: "2026-12-03T18:00:00Z", pusakaAktif: true, tempat: "rumah",
      serverNow: ANGKER, dekat: "sumur", jedaSampai: ANGKER + 60_000, sudah: ["sumur", "tong"],
      hasil: { tahap: "hasil", perabot: "sumur", pusaka: "Keris", kecil: false, galat: null }
    });
    const game = tpu.parseTpuGame(res).game;
    assert.strictEqual(tpu.tpuStatus(game).teks, "Can search again in 1m 00s");
    // Satu hook bergeser (mis. bundle berubah): tidak dibaca sama sekali.
    const geser = hookVals();
    geser.splice(5, 1);
    const bad = bridge.tpuSudahFromFiber(host(comp(geser)));
    assert.strictEqual(bad.found, true);
    assert.match(bad.alasan, /doesn't match the game version/);
    assert.strictEqual(bad.sudah, null);
    assert.ok("alasan" in tpu.parseTpuGame(bad));
    // Props langsung berisi hangus/pusaka (bukan komponen) tidak dianggap komponen TPU.
    assert.strictEqual(bridge.tpuSudahFromFiber({ memoizedProps: sesi, memoizedState: null, return: null }).found, false);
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

  it("nextTargetId dan evaluateStuck", () => {
    assert.strictEqual(tpu.nextTargetId(new Set()), "sumur");
    assert.strictEqual(tpu.nextTargetId(new Set(["sumur", "lesung"])), "kandang");
    assert.strictEqual(tpu.nextTargetId(new Set(tpu.BENDA_TPU.map((b) => b.id))), null);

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
    assert.strictEqual(logsHtml([], "Belum ada aktivitas"), "<span>Belum ada aktivitas</span>");
    assert.strictEqual(logsHtml(["<img src=x>"]), '<div class="kp-log-row"><span>&lt;img src=x&gt;</span></div>');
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

/**
 * Skenario TPU yang sama untuk kedua presentasi (R6.1): HUD lama (rollback) dan tampilan di Unified Workspace.
 * Paritas fitur = asersi mesin & kontrol yang identik; hanya pemasangan presentasi yang berbeda.
 */
function tpuScenario(presentation) {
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
    const dom = new Map([['[data-testid="jelajah-tpu"]', {}]]);
    let observers = 0;
    const store = new Map();
    const sandbox = {
      console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
      window: win,
      document: {
        ...fakeTarget(), readyState: "complete", documentElement: {},
        body: { appendChild(c) { appended.push(c); return c; }, style: {} },
        createElement: () => root,
        querySelector: (sel) => dom.get(sel) ?? null
      },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k)
      },
      MutationObserver: class { observe() { observers++; } disconnect() { observers--; } },
      CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
      setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearInterval: (h) => live.delete(h),
      setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
      clearTimeout: (h) => live.delete(h),
      Date: class extends Date { static now() { return clock; } }
    };
    let clock = 1_000_000;
    const host = runModule("shared/workspace/host.ts", sandbox).createWorkspaceHost();
    const stop = runModule("features/tpu/content.ts", sandbox).start({ presentation, host });
    // Tampilan workspace dipasang ke wadah dengan lifecycle per-mount (seperti shell workspace).
    const viewDisposers = [];
    const mountView = () => host.get("tpu").activity.mount(root, { add(fn) { viewDisposers.push(fn); return fn; } });
    const unmountView = () => { for (const fn of viewDisposers.splice(0)) fn(); };
    if (presentation === "legacy") {
      assert.deepStrictEqual([...win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort(), ["ks_tpu_data_update", "ks_tpu_game_state", "ks_tpu_garis_status", "resize"], "state game + posisi live + jepit HUD saat resize");
      assert.deepStrictEqual(appended, [root]);
      assert.strictEqual(root.style.display, "block", "HUD tampil di halaman TPU");
      assert.strictEqual(host.get("tpu"), undefined, "rollback: TPU tidak terdaftar di workspace");
    } else {
      assert.deepStrictEqual([...win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort(), ["ks_tpu_data_update", "ks_tpu_game_state", "ks_tpu_garis_status"], "tanpa panel TPU terpisah (tanpa listener resize)");
      assert.deepStrictEqual(appended, [], "tidak ada panel TPU terpisah di halaman");
      assert.strictEqual(host.get("tpu").available, true, "area TPU terbuka dilaporkan ke workspace");
      mountView();
      assert.strictEqual(el("#ks-tpu-unavailable").hidden, true);
      assert.strictEqual(el("#ks-tpu-body").hidden, false, "kontrol TPU tampil di dalam area TPU");
    }
    assert.deepStrictEqual([...live.values()].map((t) => t.ms), [100]);
    assert.strictEqual(observers, 1);
    const click = (sel) => el(sel).onclick({ preventDefault() {}, stopPropagation() {} });
    const state = (o) => win.dispatchEvent({ type: "ks_tpu_game_state", detail: gameDetail(o) });
    const loop = [...live.values()][0].fn;
    const logs = () => el("#ks-tpu-log-list").innerHTML.replaceAll("&#39;", "'");

    // Tanpa state game: HUD tidak menebak dan auto-geledah menolak mulai.
    assert.strictEqual(el("#ks-tpu-sisa-benda").textContent, "–/12");
    assert.match(el("#ks-tpu-status-cari").dataset.toneText, /^fail\|Couldn't read the game state/);
    assert.strictEqual(el("#ks-tpu-status-cari").dataset.tone, "fail", "state tak terbaca bertanda gagal (ikon + tone)");
    click("#ks-btn-auto-geledah");
    assert.strictEqual(el("#ks-btn-auto-geledah").textContent, "Start");
    assert.match(logs(), /Can't start: couldn't read the game state/);

    // Posisi palsu diabaikan; posisi valid dipakai.
    win.dispatchEvent({ type: "ks_tpu_data_update", detail: { x: "1", y: 2 } });
    win.dispatchEvent({ type: "ks_tpu_data_update", detail: { x: 31.5, y: 150.8, yaw: 0 } });

    // Jeda dari state game (`L`): tampil persis seperti game dan auto menolak mulai.
    state({ jedaSampai: ANGKER + 5 * 60_000 + 1, sudah: ["lesung", "kandang", "bogus"] });
    assert.match(logs(), /Couldn't read the game state: searched-item list doesn't match/, "id asing = state ditolak utuh");
    state({ jedaSampai: ANGKER + 5 * 60_000 + 1, sudah: ["lesung", "kandang"] });
    assert.strictEqual(el("#ks-tpu-status-cari").dataset.toneText, "wait|Can search again in 5m 00s");
    assert.strictEqual(el("#ks-tpu-status-cari").dataset.kode, "jeda");
    assert.strictEqual(el("#ks-tpu-waktu-server").textContent, "23:30 WIB");
    assert.strictEqual(el("#ks-tpu-sisa-benda").textContent, "10/12");
    assert.strictEqual(el("#ks-item-lesung").dataset.state, "done");
    click("#ks-btn-auto-geledah");
    assert.match(logs(), /Can't start: Can search again in 5m 00s/);

    // Jeda selesai: mulai, target pertama yang belum ada di daftar game.
    state({ sudah: ["lesung", "kandang"] });
    assert.strictEqual(el("#ks-tpu-status-cari").dataset.toneText, "ok|Ready to search · 10 items left");
    click("#ks-btn-auto-geledah");
    assert.strictEqual(el("#ks-btn-auto-geledah").textContent, "Stop");
    if (presentation === "workspace") {
      // Berganti tampilan (lepas lalu pasang lagi) tidak mengubah mesin: tetap berjalan, kontrol tetap Stop.
      unmountView();
      assert.strictEqual(root.innerHTML, "", "tampilan dilepas");
      mountView();
      assert.strictEqual(el("#ks-btn-auto-geledah").textContent, "Stop", "mesin tetap berjalan setelah pasang ulang");
    }
    loop(); // IDLE -> target sumur
    assert.strictEqual(el("#ks-item-sumur").dataset.state, "target");
    clock += 200;
    loop(); // kilat: teleport ke titik berdiri sumur
    assert.ok(events.some((e) => e.type === "ks_tpu_teleport"));

    // Tiba di sumur, tapi game belum memilih sumur (`N` null): tidak klik.
    const sumur = { x: 39.5, y: 20.0 };
    win.dispatchEvent({ type: "ks_tpu_data_update", detail: { ...sumur, yaw: 0 } });
    const btn = { disabled: false, clicks: 0, click() { this.clicks++; } };
    dom.set('[data-testid="tpu-geledah-btn"]', btn);
    clock += 200;
    loop();
    assert.strictEqual(btn.clicks, 0, "tidak klik sebelum game memilih target");
    state({ sudah: ["lesung", "kandang"], dekat: "sumur" });
    clock += 200;
    loop();
    assert.strictEqual(btn.clicks, 1, "klik saat N.id = target");

    // Hasil dari state game (`_`), daftar `$` bertambah; kartu hasil ditutup.
    const tutup = { clicks: 0, click() { this.clicks++; } };
    dom.set('[data-testid="tpu-hasil-tutup"]', tutup);
    clock += 500;
    state({ sudah: ["lesung", "kandang", "sumur"], dekat: "sumur", hasil: { tahap: "hasil", perabot: "sumur", pusaka: null, kecil: false, galat: null } });
    assert.match(logs(), /Recorded by the game: Sumur tua \(3\/12\)/);
    loop();
    assert.strictEqual(tutup.clicks, 1);
    assert.strictEqual(el("#ks-item-sumur").dataset.state, "done");

    // Game keluar dari jam angker / state hilang: auto berhenti dengan alasan.
    state({ sudah: ["lesung", "kandang", "sumur"], serverNow: Date.parse("2026-12-03T10:00:00Z") });
    loop();
    assert.strictEqual(el("#ks-btn-auto-geledah").textContent, "Start");
    assert.match(logs(), /Auto-search stopped: Outside Jam Angker \(23:00–03:00 WIB\)/);

    // Refresh meminta state baru dari bridge.
    click("#ks-btn-refresh-tpu");
    assert.ok(events.some((e) => e.type === "ks_tpu_refresh"));

    // Garis penanda: hanya ke benda yang belum ada di daftar game.
    click("#ks-btn-garis-tpu");
    const garis = events.filter((e) => e.type === "ks_tpu_garis").at(-1);
    assert.strictEqual(garis.detail.on, true);
    assert.strictEqual(garis.detail.items.length, 9);
    assert.ok(!garis.detail.items.some((it) => ["sumur", "lesung", "kandang"].includes(it.id)));
    assert.strictEqual(store.get("ks_tpu_garis"), "1");

    // State basi (> 1,5 dtk tanpa kiriman bridge): tidak dipakai.
    clock += 2000;
    loop();
    assert.strictEqual(el("#ks-tpu-sisa-benda").textContent, "–/12");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(events.at(-1))), { type: "ks_tpu_garis", detail: { on: false, items: [] } }, "garis dihapus saat state basi");
    assert.ok(events.some((e) => e.type === "ks_tpu_set_stick" && e.detail.turn === 0 && e.detail.forward === 0), "stick dilepas saat auto berhenti");

    // State segar lagi -> garis tampil; stop() harus menghapusnya.
    state({ sudah: ["lesung", "kandang", "sumur"] });
    clock += 1100;
    loop();
    assert.strictEqual(events.filter((e) => e.type === "ks_tpu_garis").at(-1).detail.on, true);

    if (presentation === "workspace") {
      // Keluar area TPU: workspace diberi tahu; kontrol diganti pemberitahuan (seperti HUD lama yang disembunyikan).
      dom.delete('[data-testid="jelajah-tpu"]');
      loop();
      assert.strictEqual(host.get("tpu").available, false);
      assert.strictEqual(el("#ks-tpu-unavailable").hidden, false);
      assert.strictEqual(el("#ks-tpu-body").hidden, true);
      unmountView();
    }

    stop();
    assert.strictEqual(win.count(), 0, "listener window dilepas");
    assert.strictEqual(live.size, 0, "loop dihentikan");
    assert.strictEqual(observers, 0, "observer diputus");
    assert.deepStrictEqual(removed, presentation === "legacy" ? ["ks-tpu-hud-panel"] : []);
    if (presentation === "workspace") assert.strictEqual(host.get("tpu"), undefined, "pendaftaran workspace dilepas saat stop()");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(events.at(-1))), { type: "ks_tpu_garis", detail: { on: false, items: [] } }, "garis dihapus");
}

describe("TPU runtime", () => {
  it("start() memasang listener/loop/observer; auto-geledah mode kilat; stop() melepas semuanya", () => tpuScenario("legacy"));
  it("R6.1 workspace: paritas fitur TPU tanpa panel terpisah; pasang ulang tampilan tidak mengubah mesin", () => tpuScenario("workspace"));
});
