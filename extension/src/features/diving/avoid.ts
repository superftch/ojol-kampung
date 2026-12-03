// KampungSebelah - Diving Rock Avoidance Planner (v1.1.0)
// Perencana arah murni (tanpa DOM) untuk Auto-Pilot Diving agar tidak nyangkut di batu besar.
//
// Dasar (temuan statis dari bundle client 1j_v3n6k6p7js.js, 24 Nov 2026):
//   - Tabrakan pemain hanya dihitung terhadap `scene.dunia.batuBesar`: bola {x, y, z, r}.
//   - Pemain didorong keluar radial bila jarak < r + 0.45. Berenang lurus ke pusat bola
//     membuat dorongan keluar sama besar dengan laju maju, sehingga karakter diam di tempat.
//   - Dasar laut tidak memblokir: y pemain hanya dijepit ke `tinggi(x, z) + 0.55`.
//   - Penempatan dekor batu (bangunHiasan) tidak menghindari posisi kerang, jadi sebuah
//     kerang bisa berada di dalam atau tepat di balik bola batu.
//   - Laju naik/turun terhadap laju horizontal dan daya apung pasif mengikuti gerakPemain
//     (lihat ./physics.ts), bukan rasio tetap.

import { FLOOR_CLEAR, PLAYER_R as GAME_PLAYER_R, SURFACE_Y, buoyancy, horizSpeed, verticalRatio } from "./physics.ts";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Bola tabrakan `scene.dunia.batuBesar`. */
export interface Rock extends Vec3 {
  r: number;
}

/** Tinggi dasar laut (y dunia) pada (x, z). */
export type FloorFn = (x: number, z: number) => number;

export interface AvoidConfig {
  margin: number;
  lookahead: number;
  step: number;
  /** Paksa rasio laju tegak / horizontal; tanpa nilai dipakai fisika game per kedalaman. */
  vRatio?: number | undefined;
  surfaceY: number;
  floorClear: number;
  holdBonus: number;
  arriveR: number;
  wpMargin: number;
  offsets: number[];
}

/** Opsi perencana: konfigurasi + konteks tick (pitch kamera, offset sebelumnya, dasar laut). */
export interface PlanOptions extends AvoidConfig {
  pitch?: number | undefined;
  prevOffset?: number | undefined;
  floorFn?: FloorFn | null | undefined;
  vBand?: number | undefined;
  /** Tegak pilihan utama (mis. profil jelajah); tanpa nilai: arah ke kedalaman target. */
  tegakHint?: number | null | undefined;
}

export interface SteeringPlan {
  yaw: number;
  tegak: number;
  offset: number;
  avoiding: boolean;
  blocked: boolean;
  rock: Rock | null;
}

export interface NavConfig {
  arriveR: number;
  wpMargin: number;
  nearMargin: number;
  nearDist: number;
  stuckWindowMs: number;
  stuckMinMove: number;
  stuckMaxLevel: number;
  gapMs: number;
  noProgressMs: number;
  noProgressGain: number;
  maxRelax: number;
}

/** Kerang tujuan: x/z dunia, d kedalaman (positif ke bawah), i id kerang. */
export interface NavTarget {
  x: number;
  z: number;
  d: number;
  i?: unknown;
}

export interface NavInput {
  now: number;
  pos: Vec3;
  target: NavTarget;
  rocks?: unknown;
  pitch?: number | undefined;
  surfaceY?: number | undefined;
  floorFn?: FloorFn | null | undefined;
  /** Tegak dari profil kedalaman tercepat (physics.cruiseTegak); null = arah biasa. */
  tegakHint?: number | null | undefined;
}

export type NavMode = "none" | "avoid" | "blocked" | "recover" | "direct";

export interface NavResult {
  yaw: number;
  tegak: number;
  gerak: { x: number; y: number };
  mode: NavMode;
  stop: "no_progress" | null;
  relax: number;
  waypoint?: Vec3 | null;
}

interface NavState {
  targetId: unknown;
  wp: Vec3 | null | undefined;
  prevOffset: number;
  sampleAt: number;
  sx: number;
  sy: number;
  sz: number;
  lastStepAt: number;
  stuckLevel: number;
  recoverUntil: number;
  recoverStart: number;
  recoverSide: number;
  bestDist: number;
  bestAt: number;
  relax: number;
}

interface NearRock {
  rock: Rock;
  threshold: number;
}

const isRock = (r: unknown): r is Rock => !!r && typeof (r as Rock).x === "number";
const rockList = (rocks: unknown): Rock[] => (Array.isArray(rocks) ? rocks.filter(isRock) : []);

const api = (function () {
  const PLAYER_R = GAME_PLAYER_R; // konstanta tabrakan game (r + 0.45)

  const DEFAULTS: AvoidConfig = {
    margin: 1.0,        // jarak aman ekstra di luar permukaan tabrakan (meter)
    lookahead: 14,      // panjang jalur yang diperiksa (meter)
    step: 0.7,          // langkah simulasi (meter)
    surfaceY: SURFACE_Y,     // batas atas posisi pemain (pen.apung)
    floorClear: FLOOR_CLEAR, // pemain dijepit ke tinggi dasar + 0.55
    holdBonus: 0.9,     // bobot hysteresis agar tidak bolak-balik
    arriveR: 2.8,       // jarak 3D ke kerang yang dihitung tiba
    wpMargin: 0.3,      // jarak aman titik berdiri dekat kerang dari permukaan tabrakan
    offsets: [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1, 1.5, -1.5, 2.0, -2.0]
  };

  function wrapAngle(a: number): number {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function dist3(ax: number, ay: number, az: number, b: Vec3): number {
    return Math.hypot(ax - b.x, ay - b.y, az - b.z);
  }

  // Nilai `undefined` di opsi tidak menimpa default.
  function mergeOpts(opts?: Partial<PlanOptions> | null): PlanOptions {
    const cfg: PlanOptions = { ...DEFAULTS };
    const defined = Object.entries(opts || {}).filter(([, v]) => v !== undefined);
    return Object.assign(cfg, Object.fromEntries(defined));
  }

  // Kecepatan melayang vertikal akibat pitch kamera (rumus gerakPemain di game).
  function pitchDrift(pitch?: number): number {
    const a = Math.sin((pitch || 0) + 0.18);
    const m = Math.abs(a) < 0.12 ? 0 : a - 0.12 * Math.sign(a);
    const d = Math.sqrt(Math.max(0.15, 1 - m * m));
    return m / d;
  }

  function baseTegak(pos: Vec3, target: Vec3, band?: number): number {
    const b = typeof band === "number" ? band : 1.0;
    const dd = target.y - pos.y; // y dunia: lebih besar = lebih dangkal
    if (dd < -b) return -1;      // target lebih dalam -> turun
    if (dd > b) return 1;        // target lebih dangkal -> naik
    return 0;
  }

  // Simulasikan jalur. Hasil: { clear, steps, minClear, endDist }
  function simulate(pos: Vec3, yaw: number, tegak: number, near: NearRock[], target: Vec3 | null,
    cfg: PlanOptions, steps: number, drift: number, floorFn: FloorFn | null | undefined) {
    const sx = Math.sin(yaw) * cfg.step;
    const sz = Math.cos(yaw) * cfg.step;
    // Laju tegak per meter horizontal (gerakPemain): tegak naik/turun, condong pitch, dan daya
    // apung pasif bila tidak menekan tegak dan laju tegak hampir nol. Dihitung ulang tiap langkah
    // karena laju bergantung kedalaman.
    const fixedRatio = typeof cfg.vRatio === "number" ? cfg.vRatio : null;
    const vyAt = (depth: number): number => {
      const ratio = fixedRatio !== null ? tegak * fixedRatio : tegak * verticalRatio(depth, tegak);
      let v = ratio + drift;
      if (tegak === 0 && fixedRatio === null && Math.abs(drift * horizSpeed(depth)) < 0.05) {
        v += buoyancy(depth) / horizSpeed(depth);
      }
      return v * cfg.step;
    };
    let x = pos.x, y = pos.y, z = pos.z;
    let minClear = Infinity;
    for (let k = 1; k <= steps; k++) {
      x += sx; z += sz; y += vyAt(Math.max(0, -y));
      if (y > cfg.surfaceY) y = cfg.surfaceY;
      if (floorFn) {
        const f = floorFn(x, z) + cfg.floorClear;
        if (y < f) y = f;
      }
      for (const { rock: r, threshold } of near) {
        const d = Math.hypot(x - r.x, y - r.y, z - r.z);
        const clear = d - threshold;
        if (clear < minClear) minClear = clear;
        if (clear < 0) {
          return { clear: false, steps: k - 1, minClear, endDist: Infinity };
        }
      }
    }
    const endDist = target ? Math.hypot(target.x - x, target.z - z, (target.y - y) * 0.5) : 0;
    return { clear: true, steps, minClear, endDist };
  }

  /**
   * pos: posisi pemain (sc.p); target: titik tuju dalam y dunia (kerang atau waypoint);
   * rocks: sc.dunia.batuBesar.
   */
  function planSteering(pos: Vec3, target: Vec3, rocks: unknown, opts?: Partial<PlanOptions>): SteeringPlan {
    const cfg = mergeOpts(opts);
    const bearing = Math.atan2(target.x - pos.x, target.z - pos.z);
    const distXZ = Math.hypot(target.x - pos.x, target.z - pos.z);
    const prevOffset = cfg.prevOffset || 0;
    const t0 = typeof cfg.tegakHint === "number" ? cfg.tegakHint : baseTegak(pos, target, cfg.vBand);
    const drift = pitchDrift(cfg.pitch);

    const reach = Math.max(2, Math.min(cfg.lookahead, distXZ + 0.3));
    const nSteps = Math.max(3, Math.ceil(reach / cfg.step));

    // Saring batu yang mungkin terkena.
    const near: NearRock[] = [];
    let nearest: Rock | null = null;
    let nearestD = Infinity;
    for (const r of rockList(rocks)) {
      const safe = r.r + PLAYER_R + cfg.margin;
      const hd = Math.hypot(r.x - pos.x, r.z - pos.z);
      if (hd > reach + safe + 2) continue;
      const d0 = dist3(pos.x, pos.y, pos.z, r);
      // Sudah di dalam zona aman: jangan hitung sebagai tabrakan kecuali makin mendekat.
      near.push({ rock: r, threshold: d0 >= safe + 0.05 ? safe : Math.max(r.r + PLAYER_R, d0 - 0.05) });
      if (d0 < nearestD) { nearestD = d0; nearest = r; }
    }

    if (near.length === 0) {
      return { yaw: wrapAngle(bearing), tegak: t0, offset: 0, avoiding: false, blocked: false, rock: null };
    }

    const tegakOptions = [t0];
    for (const t of [1, -1, 0]) if (!tegakOptions.includes(t)) tegakOptions.push(t);

    type Choice = { yaw: number; tegak: number; offset: number };
    let best: (Choice & { cost: number }) | null = null;
    let fallback: (Choice & { score: number }) | null = null;
    for (const o of cfg.offsets) {
      for (const [ti, tegak] of tegakOptions.entries()) {
        const yaw = wrapAngle(bearing + o);
        const sim = simulate(pos, yaw, tegak, near, target, cfg, nSteps, drift, cfg.floorFn);
        if (sim.clear) {
          const cost =
            Math.abs(o) * 1.0 +
            Math.abs(o - prevOffset) * cfg.holdBonus * (prevOffset !== 0 ? 1 : 0) +
            (ti === 0 ? 0 : 0.35 + 0.1 * ti) +
            0.02 * sim.endDist;
          if (!best || cost < best.cost) best = { cost, yaw, tegak, offset: o };
        } else {
          const score = sim.steps + Math.max(0, sim.minClear) * 0.1 - Math.abs(o) * 0.05;
          if (!fallback || score > fallback.score) fallback = { score, yaw, tegak, offset: o };
        }
      }
    }

    const chosen: Choice = best || fallback || { yaw: wrapAngle(bearing), tegak: t0, offset: 0 };
    return {
      yaw: chosen.yaw,
      tegak: chosen.tegak,
      offset: chosen.offset,
      avoiding: chosen.offset !== 0 || chosen.tegak !== t0,
      blocked: !best,
      rock: nearest
    };
  }

  /**
   * Titik berdiri dekat kerang yang bebas dari zona batu. Kerang bisa berada di dalam
   * atau tepat di balik bola batu, sehingga mengarah ke kerang itu sendiri membuat
   * pemain berputar tanpa pernah tiba. Mengembalikan null bila kerang tidak terhalang
   * batu manapun, atau bila tidak ada titik yang layak.
   */
  function findApproachPoint(pos: Vec3, target: Vec3, rocks: unknown, opts?: Partial<PlanOptions>): Vec3 | null {
    const cfg = mergeOpts(opts);
    const list = rockList(rocks);
    const around = list.filter(
      r => dist3(target.x, target.y, target.z, r) < r.r + PLAYER_R + cfg.wpMargin + cfg.arriveR
    );
    if (around.length === 0) return null;

    const rings = [0.8, 1.3, 1.8, 2.2, 2.5, cfg.arriveR - 0.1];
    const elevs = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];
    const AZ = 24;
    // Margin normal dulu; bila tidak ada titik layak (kerang menempel dalam di batu),
    // coba margin nyaris nol: berdiri tepat di permukaan tabrakan masih dalam jangkauan buka.
    for (const margin of [cfg.wpMargin, 0.05]) {
      let best: (Vec3 & { cost: number }) | null = null;
      for (const rho of rings) {
        for (const el of elevs) {
          for (let k = 0; k < AZ; k++) {
            const az = (k / AZ) * 2 * Math.PI;
            const q = {
              x: target.x + rho * Math.cos(el) * Math.sin(az),
              y: target.y + rho * Math.sin(el),
              z: target.z + rho * Math.cos(el) * Math.cos(az)
            };
            if (q.y > cfg.surfaceY) continue;
            if (cfg.floorFn && q.y < cfg.floorFn(q.x, q.z) + cfg.floorClear) continue;
            let ok = true;
            for (const r of list) {
              if (dist3(q.x, q.y, q.z, r) < r.r + PLAYER_R + margin) { ok = false; break; }
            }
            if (!ok) continue;
            const cost = dist3(q.x, q.y, q.z, pos) + rho * 1.5;
            if (!best || cost < best.cost) best = { cost, x: q.x, y: q.y, z: q.z };
          }
        }
      }
      if (best) return { x: best.x, y: best.y, z: best.z };
    }
    return null;
  }

  const NAV: NavConfig = {
    arriveR: 2.8,
    wpMargin: 0.3,
    nearMargin: 0.3,       // margin dekat target atau saat melonggar
    nearDist: 8,           // di bawah jarak ini margin diperkecil
    stuckWindowMs: 700,
    stuckMinMove: 0.35,
    stuckMaxLevel: 5,      // batas tingkat pemulihan (tidak menghentikan auto-pilot)
    gapMs: 500,            // jeda antar tick di atas ini dianggap tab di latar belakang
    noProgressMs: 12000,    // tidak mendekat >= noProgressGain selama ini -> naik tingkat pelonggaran
    noProgressGain: 1.0,
    maxRelax: 3
  };

  /**
   * Navigator berstatus untuk satu sesi auto-pilot: waypoint, deteksi nyangkut,
   * pemulihan, dan watchdog kemajuan. `step()` dipanggil tiap tick (50 ms).
   * Hasil: { yaw, tegak, gerak: {x,y}, mode, stop }
   *   mode: none | avoid | blocked | recover | direct
   *   stop: null | "no_progress" (hanya bila target tidak mendekat lama)
   * Tingkat pelonggaran (relax): 0 normal, 1 margin kecil, 2 berenang lurus (tabrakan
   * game hanya menggeser pemain di permukaan batu), 3 berhenti "no_progress".
   */
  function createNavigator(userCfg?: Partial<NavConfig>) {
    const nc: NavConfig = { ...NAV, ...(userCfg || {}) };
    const initialState = (): NavState => ({
        targetId: null, wp: undefined,
        prevOffset: 0,
        sampleAt: 0, sx: 0, sy: 0, sz: 0,
        lastStepAt: 0,
        stuckLevel: 0, recoverUntil: 0, recoverStart: 0, recoverSide: 1,
        bestDist: Infinity, bestAt: 0, relax: 0
    });
    let st = initialState();
    function reset(): void {
      st = initialState();
    }

    function step(inp: NavInput): NavResult {
      const { now, pos, target, rocks } = inp;
      const tp = { x: target.x, y: -(target.d + 0.35), z: target.z };
      const dist3d = dist3(pos.x, pos.y, pos.z, tp);
      const bearing = Math.atan2(tp.x - pos.x, tp.z - pos.z);
      // Dekat target pita kedalaman dipersempit: pita 1 m + titik berdiri 2.7 m bisa
      // membuat jarak 3D tetap > 2.8 m dan karakter diam di luar jangkauan buka.
      const vBand = dist3d < nc.nearDist ? 0.3 : 1.0;
      const t0 = typeof inp.tegakHint === "number" ? inp.tegakHint : baseTegak(pos, tp, vBand);
      const planOpts = {
        vBand, tegakHint: inp.tegakHint,
        pitch: inp.pitch, surfaceY: inp.surfaceY, floorFn: inp.floorFn,
        arriveR: nc.arriveR, wpMargin: nc.wpMargin
      };

      if (st.targetId !== target.i) {
        reset();
        st.targetId = target.i;
      }

      // Jeda panjang antar tick = tab di latar belakang (timer ditahan, game berhenti
      // menggerakkan karakter). Posisi yang diam saat itu bukan nyangkut: ukur ulang.
      if (st.lastStepAt && now - st.lastStepAt > nc.gapMs) {
        st.sampleAt = 0;
        st.bestAt = 0;
        st.recoverUntil = 0;
      }
      st.lastStepAt = now;

      // Watchdog kemajuan: tidak mendekat -> longgarkan, akhirnya berhenti (oksigen terbatas).
      if (st.bestAt === 0 || dist3d < st.bestDist - nc.noProgressGain) {
        st.bestDist = dist3d; st.bestAt = now;
      } else if (now - st.bestAt > nc.noProgressMs) {
        st.relax++;
        st.bestAt = now; st.bestDist = dist3d;
        st.wp = undefined;
        if (st.relax >= nc.maxRelax) {
          return { yaw: bearing, tegak: 0, gerak: { x: 0, y: 0 }, mode: "none", stop: "no_progress", relax: st.relax };
        }
      }

      // Pemulihan terjadwal setelah nyangkut.
      if (now < st.recoverUntil) {
        const back = now - st.recoverStart < 500;
        st.sampleAt = 0;
        return {
          yaw: bearing,
          tegak: st.stuckLevel >= 2 ? 1 : t0,
          gerak: { x: back ? 0 : st.recoverSide, y: back ? -1 : 0.6 },
          mode: "recover", stop: null, relax: st.relax
        };
      }

      // Deteksi nyangkut.
      if (st.sampleAt === 0) {
        st.sampleAt = now; st.sx = pos.x; st.sy = pos.y; st.sz = pos.z;
      } else if (now - st.sampleAt >= nc.stuckWindowMs) {
        const moved = Math.hypot(pos.x - st.sx, pos.y - st.sy, pos.z - st.sz);
        if (moved < nc.stuckMinMove) {
          // Tidak pernah berhenti sendiri karena nyangkut: pemulihan makin lama dan
          // berganti sisi. Yang berhenti hanya watchdog kemajuan (target mustahil).
          st.stuckLevel = Math.min(st.stuckLevel + 1, nc.stuckMaxLevel);
          st.recoverSide = st.recoverSide > 0 ? -1 : 1;
          st.prevOffset = st.recoverSide * 0.8;
          st.recoverStart = now;
          st.recoverUntil = now + 1400 + 400 * (st.stuckLevel - 1);
        } else {
          st.stuckLevel = 0;
        }
        st.sampleAt = now; st.sx = pos.x; st.sy = pos.y; st.sz = pos.z;
      }

      const list = rockList(rocks);
      if (list.length === 0 || st.relax >= 2) {
        return {
          yaw: bearing, tegak: t0, gerak: { x: 0, y: 1 },
          mode: list.length ? "direct" : "none", stop: null, relax: st.relax
        };
      }

      // Waypoint di luar zona batu bila kerang terkurung batu (dihitung sekali per target).
      if (st.wp === undefined) {
        st.wp = findApproachPoint(pos, tp, list, planOpts);
      }
      const aim = st.wp || tp;
      const distAim = dist3(pos.x, pos.y, pos.z, aim);
      const margin = st.relax >= 1 || distAim < nc.nearDist ? nc.nearMargin : DEFAULTS.margin;
      const plan = planSteering(pos, aim, list, Object.assign({}, planOpts, {
        prevOffset: st.prevOffset, margin
      }));
      st.prevOffset = plan.offset;
      return {
        yaw: plan.yaw, tegak: plan.tegak, gerak: { x: 0, y: 1 },
        mode: plan.blocked ? "blocked" : (plan.avoiding ? "avoid" : "none"), stop: null,
        waypoint: st.wp || null, relax: st.relax
      };
    }

    // Dipanggil tiap tick saat karakter sengaja diam (jeda "manusia"): posisi yang tidak
    // berubah bukan nyangkut, dan waktu jeda tidak dihitung sebagai tanpa kemajuan.
    function hold(now: number): void {
      if (st.lastStepAt && st.bestAt) st.bestAt += Math.max(0, now - st.lastStepAt);
      st.lastStepAt = now;
      st.sampleAt = 0;
    }

    return { step, hold, reset, get state() { return st; } };
  }

  /**
   * Cek saat render apakah kerang (k.x, item.y + 0.3, k.z) bisa didekati < 3.05 m
   * di luar semua `batuBesar` dan di atas dasar laut (`tinggi + floorClear`).
   */
  function isShellReachable(shellPos: { x?: unknown; y?: unknown; z?: unknown } | null | undefined, rocks: unknown,
    floorFn?: FloorFn | null): boolean {
    if (!shellPos || typeof shellPos.x !== "number" || typeof shellPos.z !== "number") return true;
    const list = rockList(rocks);
    if (list.length === 0) return true;

    const sx = shellPos.x;
    const sy = typeof shellPos.y === "number" ? shellPos.y : -1;
    const sz = shellPos.z;
    const maxOpenDist = 3.05;

    const isStandable = (px: number, py: number, pz: number): boolean => {
      if (py > DEFAULTS.surfaceY) return false;
      if (floorFn) {
        const fy = floorFn(px, pz);
        if (Number.isFinite(fy) && py < fy + DEFAULTS.floorClear - 0.05) return false;
      }
      if (Math.hypot(px - sx, py - sy, pz - sz) >= maxOpenDist) return false;
      for (const b of list) {
        if (Math.hypot(px - b.x, py - b.y, pz - b.z) < b.r + PLAYER_R + 0.05) return false;
      }
      return true;
    };

    if (isStandable(sx, Math.min(DEFAULTS.surfaceY, sy), sz)) return true;

    const dirs: [number, number, number][] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const len = Math.hypot(dx, dy, dz);
          dirs.push([dx / len, dy / len, dz / len]);
        }
      }
    }

    const radii = [0.9, 1.6, 2.3, 2.9];
    for (const r of radii) {
      for (const [ux, uy, uz] of dirs) {
        const px = sx + ux * r;
        let py = sy + uy * r;
        const pz = sz + uz * r;
        if (py > DEFAULTS.surfaceY) py = DEFAULTS.surfaceY;
        if (floorFn) {
          const fy = floorFn(px, pz);
          if (Number.isFinite(fy) && py < fy + DEFAULTS.floorClear) py = fy + DEFAULTS.floorClear;
        }
        if (isStandable(px, py, pz)) return true;
      }
    }
    return false;
  }

  return {
    PLAYER_R, DEFAULTS, NAV,
    planSteering, findApproachPoint, createNavigator, isShellReachable, pitchDrift, wrapAngle
  };
})();

export default api;
