// KampungSebelah - Diving Optimal Route Planner (v1.1.0)
// Modul murni (tanpa DOM) untuk menghitung rute kerang dengan waktu renang tersingkat
// (Nearest-Neighbor + 2-opt + Or-opt, biaya = fisika renang game di ./physics.ts)
// berdasarkan mode yang dipilih:
//   - "langka"        : hanya kerang 300 koin (>= 40m)
//   - "prioritas_300" : semua kerang potensi (100 & 300), tapi semua kerang 300 didahulukan
//   - "potensial"     : semua kerang potensi terdekat (100 & 300 optimal 1 sesi)
//   - "all"           : semua kerang terdekat (termasuk dangkal/kosong)

import { formatDuration } from "../../shared/format.ts";
import { GERAK, PLAYER_R, SURFACE_Y, horizSpeed, swimTime } from "./physics.ts";

/** Titik rute: x/z dunia, kedalaman dari `d` atau `kedalaman`. Field hilang dianggap 0. */
export interface RoutePoint {
  x?: number;
  z?: number;
  d?: number;
  kedalaman?: number;
}

export interface RouteShell extends RoutePoint {
  i?: unknown;
  kategori?: string;
  fishOnly?: boolean;
  y?: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Bola tabrakan `batuBesar`; `r` hilang dianggap 1. */
interface RockLike extends Vec3 {
  r?: number;
}

/** Tinggi dasar laut (y dunia) pada (x, z). */
export type FloorFn = (x: number, z: number) => number;

export interface PathResult {
  points: Vec3[];
  reachable: boolean;
  cellSize?: number;
}

/** Target dengan y dunia opsional; tanpa y, y = -max(0.5, d || 1). */
interface PathEnd {
  x?: unknown;
  y?: unknown;
  z?: unknown;
  d?: number;
}

interface Cell {
  gx: number;
  gz: number;
}

/** Float32Array atau array biasa tujuan vertex pita rute. */
export type VertexSink = { [index: number]: number };

const isRockLike = (b: unknown): b is RockLike => {
  if (!b || typeof b !== "object") return false;
  const r = b as Partial<RockLike>;
  // Tanpa x/y/z angka hasilnya NaN dan tidak pernah dianggap menghalangi; sama dengan melewatinya.
  return typeof r.x === "number" && typeof r.y === "number" && typeof r.z === "number";
};
const finiteOr = (v: unknown, fallback: number): number => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export interface SpawnWindowState {
  langka: boolean;
  startH: number;
  endH: number;
  state: "done" | "active" | "upcoming";
  /** Peluang mutiara jendela ini sudah dispawn (0..1). */
  spawned: number;
}

const api = (function () {
  const depthOf = (p: RoutePoint): number =>
    typeof p.d === "number" ? p.d : (typeof p.kedalaman === "number" ? p.kedalaman : 0);

  function dist3(a: RoutePoint, b: RoutePoint): number {
    return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0), depthOf(a) - depthOf(b));
  }

  /** Waktu renang a -> b (detik) menurut fisika game: horizontal & tegak bersamaan. */
  function legTime(a: RoutePoint, b: RoutePoint): number {
    return swimTime(a.x || 0, a.z || 0, depthOf(a), b.x || 0, b.z || 0, depthOf(b));
  }

  function pathDistance(startPos: RoutePoint, tour: RoutePoint[] | null | undefined): number {
    if (!tour || tour.length === 0) return 0;
    let total = 0;
    let prev = startPos;
    for (const p of tour) {
      total += dist3(prev, p);
      prev = p;
    }
    return total;
  }

  function pathTime(startPos: RoutePoint, tour: RoutePoint[] | null | undefined): number {
    if (!tour || tour.length === 0) return 0;
    let total = 0;
    let prev = startPos;
    for (const p of tour) {
      total += legTime(prev, p);
      prev = p;
    }
    return total;
  }

  // Solver bekerja pada indeks: 0 = startPos, k = shells[k - 1]; biaya dari matriks waktu `cost`.
  type CostFn = (a: number, b: number) => number;

  function nearestNeighbor(n: number, c: CostFn, first: number): number[] {
    const used = new Uint8Array(n + 1);
    const tour: number[] = [first];
    used[first] = 1;
    let cur = first;
    while (tour.length < n) {
      let best = -1;
      let bestCost = Infinity;
      for (let k = 1; k <= n; k++) {
        if (used[k]) continue;
        const v = c(cur, k);
        if (v < bestCost) {
          bestCost = v;
          best = k;
        }
      }
      if (best < 0) break;
      used[best] = 1;
      tour.push(best);
      cur = best;
    }
    return tour;
  }

  // 2-opt tur terbuka dengan biaya asimetris (naik lebih cepat dari turun), jadi biaya segmen
  // yang dibalik dihitung ulang, bukan dianggap sama.
  function twoOpt(tour: number[], c: CostFn, maxPasses = 60): boolean {
    const n = tour.length;
    let any = false;
    if (n <= 2) return false;
    const at = (k: number): number => (k < 0 ? 0 : tour[k] ?? 0);
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let i = 0; i < n - 1; i++) {
        const prev = at(i - 1);
        let fwd = 0;
        let rev = 0;
        for (let j = i + 1; j < n; j++) {
          const ti = at(i);
          const tj = at(j);
          const tjPrev = at(j - 1);
          fwd += c(tjPrev, tj);
          rev += c(tj, tjPrev);
          const hasNext = j + 1 < n;
          const next = at(j + 1);
          const before = c(prev, ti) + fwd + (hasNext ? c(tj, next) : 0);
          const after = c(prev, tj) + rev + (hasNext ? c(ti, next) : 0);
          if (after < before - 1e-6) {
            tour.splice(i, j - i + 1, ...tour.slice(i, j + 1).reverse());
            improved = true;
            fwd = 0;
            rev = 0;
            j = i; // ulang dari i+1 dengan urutan baru
          }
        }
      }
      if (!improved) break;
      any = true;
    }
    return any;
  }

  // Or-opt: pindahkan potongan 1-3 kerang berurutan ke posisi lain (tanpa dibalik).
  function orOpt(tour: number[], c: CostFn, maxPasses = 30): boolean {
    const n = tour.length;
    let any = false;
    if (n <= 2) return false;
    const at = (k: number): number => (k < 0 ? 0 : tour[k] ?? 0);
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let len = 1; len <= 3; len++) {
        for (let i = 0; i + len <= n; i++) {
          const a = at(i - 1);
          const s0 = at(i);
          const s1 = at(i + len - 1);
          const hasB = i + len < n;
          const b = at(i + len);
          const removeGain = c(a, s0) + (hasB ? c(s1, b) - c(a, b) : 0);
          let bestDelta = -1e-6;
          let bestPos = -2;
          // Sisipkan sesudah posisi p (p = -1: tepat sesudah startPos).
          for (let p = -1; p < n; p++) {
            if (p >= i - 1 && p <= i + len - 1) continue;
            const u = at(p);
            const hasV = p + 1 < n;
            const v = at(p + 1);
            const delta = c(u, s0) + (hasV ? c(s1, v) - c(u, v) : 0) - removeGain;
            if (delta < bestDelta) {
              bestDelta = delta;
              bestPos = p;
            }
          }
          if (bestPos !== -2) {
            const seg = tour.splice(i, len);
            tour.splice(bestPos < i ? bestPos + 1 : bestPos + 1 - len, 0, ...seg);
            improved = true;
          }
        }
      }
      if (!improved) break;
      any = true;
    }
    return any;
  }

  function solveTSP<T extends RoutePoint>(startPos: RoutePoint, shells: T[] | null | undefined): { order: T[]; totalDist: number; totalTime: number } {
    if (!Array.isArray(shells) || shells.length === 0) {
      return { order: [], totalDist: 0, totalTime: 0 };
    }
    const n = shells.length;
    const pts: RoutePoint[] = [startPos, ...shells];
    const N = n + 1;
    const matrix = new Float64Array(N * N);
    for (let a = 0; a < N; a++) {
      const pa = pts[a];
      if (!pa) continue;
      for (let b = 0; b < N; b++) {
        const pb = pts[b];
        if (a !== b && pb) matrix[a * N + b] = legTime(pa, pb);
      }
    }
    const c: CostFn = (a, b) => matrix[a * N + b] ?? 0;

    // Coba mulai dari beberapa kandidat tercepat dari startPos agar tidak terjebak greedy lokal.
    const seeds = Array.from({ length: n }, (_, k) => k + 1)
      .sort((a, b) => c(0, a) - c(0, b))
      .slice(0, Math.min(4, n));

    let bestTour: number[] = [];
    let bestTime = Infinity;
    for (const seed of seeds) {
      const tour = nearestNeighbor(n, c, seed);
      twoOpt(tour, c);
      for (let round = 0; round < 4; round++) {
        const moved = orOpt(tour, c);
        const flipped = moved && twoOpt(tour, c);
        if (!moved && !flipped) break;
      }
      let t = 0;
      let prev = 0;
      for (const k of tour) {
        t += c(prev, k);
        prev = k;
      }
      if (t < bestTime) {
        bestTime = t;
        bestTour = tour;
      }
    }

    const order = bestTour.map((k) => shells[k - 1]).filter((s): s is T => s !== undefined);
    return { order, totalDist: pathDistance(startPos, order), totalTime: bestTime };
  }

  /** Hitung rute kerang paling optimal (waktu renang tersingkat) sesuai mode. */
  function planRoute<T extends RouteShell>(opts?: { mode?: string; startPos?: RoutePoint; shells?: T[] } | null) {
    const o = opts || {};
    const mode = o.mode || "langka";
    const startPos = o.startPos || { x: 0, z: -26, d: 0.9 };
    const shells: T[] = Array.isArray(o.shells) ? o.shells : [];

    if (mode === "langka") {
      const langka = shells.filter((k) => k.kategori === "langka");
      const res = solveTSP(startPos, langka);
      return { mode, order: res.order, totalDist: res.totalDist, totalTime: res.totalTime };
    }

    if (mode === "prioritas_300") {
      const langka = shells.filter((k) => k.kategori === "langka");
      const biasa = shells.filter((k) => k.kategori === "biasa");
      const r1 = solveTSP(startPos, langka);
      const midPos = r1.order.at(-1) ?? startPos;
      const r2 = solveTSP(midPos, biasa);
      return {
        mode,
        order: r1.order.concat(r2.order),
        totalDist: r1.totalDist + r2.totalDist,
        totalTime: r1.totalTime + r2.totalTime
      };
    }

    if (mode === "potensial") {
      const pot = shells.filter((k) => k.kategori === "biasa" || k.kategori === "langka");
      const res = solveTSP(startPos, pot);
      return { mode, order: res.order, totalDist: res.totalDist, totalTime: res.totalTime };
    }

    // "all": semua kerang
    const res = solveTSP(startPos, shells);
    return { mode: "all", order: res.order, totalDist: res.totalDist, totalTime: res.totalTime };
  }

  /** Min-heap (f, idx) untuk A*. Urutan keluarnya sama dengan heap tukar-posisi biasa. */
  function createHeap() {
    const heapF: number[] = [];
    const heapIdx: number[] = [];
    return {
      get size() { return heapF.length; },
      push(f: number, idx: number): void {
        let i = heapF.length;
        heapF.push(f);
        heapIdx.push(idx);
        while (i > 0) {
          const p = (i - 1) >> 1;
          const pf = heapF[p] ?? 0;
          if (pf <= f) break;
          heapF[i] = pf;
          heapIdx[i] = heapIdx[p] ?? 0;
          i = p;
        }
        heapF[i] = f;
        heapIdx[i] = idx;
      },
      pop(): number {
        const top = heapIdx[0] ?? -1;
        const lf = heapF.pop() ?? 0;
        const li = heapIdx.pop() ?? 0;
        const n = heapF.length;
        if (n > 0) {
          let i = 0;
          while (true) {
            let best = i;
            let bestF = lf;
            const l = i * 2 + 1;
            const r = i * 2 + 2;
            const lF = heapF[l] ?? Infinity;
            const rF = heapF[r] ?? Infinity;
            if (l < n && lF < bestF) { best = l; bestF = lF; }
            if (r < n && rF < bestF) best = r;
            if (best === i) break;
            heapF[i] = heapF[best] ?? 0;
            heapIdx[i] = heapIdx[best] ?? 0;
            i = best;
          }
          heapF[i] = lf;
          heapIdx[i] = li;
        }
        return top;
      }
    };
  }

  /**
   * Indeks spasial batu (ember XZ 8 m). `dunia.batuBesar` dibangun sekali per scene dan tidak
   * berubah, jadi indeks di-cache per array (dicek ulang bila panjangnya berubah).
   */
  interface RockIndex {
    count: number;
    maxR: number;
    buckets: Map<number, RockLike[]>;
  }
  const BUCKET = 8;
  const bucketKey = (bx: number, bz: number): number => (bx + 4096) * 8192 + (bz + 4096);
  const rockIndexCache = new WeakMap<object, { len: number; index: RockIndex }>();

  function buildRockIndex(raw: unknown[]): RockIndex {
    const hit = rockIndexCache.get(raw);
    if (hit && hit.len === raw.length) return hit.index;
    const buckets = new Map<number, RockLike[]>();
    let maxR = 0;
    let count = 0;
    for (const b of raw) {
      if (!isRockLike(b)) continue;
      const key = bucketKey(Math.floor(b.x / BUCKET), Math.floor(b.z / BUCKET));
      let list = buckets.get(key);
      if (!list) buckets.set(key, list = []);
      list.push(b);
      maxR = Math.max(maxR, b.r || 1);
      count++;
    }
    const index = { count, maxR, buckets };
    rockIndexCache.set(raw, { len: raw.length, index });
    return index;
  }

  const DIRS: readonly [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
  ];

  // Biaya tegak dalam "meter horizontal setara waktu" (laju horizontal / laju tegak), memakai
  // rasio terburuk (di permukaan) agar heuristik oktil horizontal tetap admissible.
  const RISE_COST = GERAK.laju / (GERAK.naik * (0.55 + 0.45 * GERAK.laju_dalam));
  const SINK_COST = GERAK.laju / GERAK.turun;

  /**
   * Bangun jalur A* 3D menghindari `batuBesar` dari `start` ke `goal`. Sel yang terhalang pada
   * ketinggian jalur boleh dilewati di atas batu (di bawah permukaan) dengan biaya naik/turun.
   */
  function planPath3D(opts?: {
    start?: PathEnd | null;
    goal?: PathEnd | null;
    rocks?: unknown;
    floorFn?: unknown;
    cellSize?: unknown;
    margin?: unknown;
  } | null): PathResult {
    const o = opts || {};
    const start = o.start;
    const goal = o.goal;
    if (!start || !goal || typeof start.x !== "number" || typeof start.z !== "number" ||
        typeof goal.x !== "number" || typeof goal.z !== "number") {
      return { points: [], reachable: false };
    }
    const sx = start.x, sz = start.z, gx0 = goal.x, gz0 = goal.z;
    const sy = typeof start.y === "number" ? start.y : -Math.max(0.5, start.d || 1);
    const gy = typeof goal.y === "number" ? goal.y : -Math.max(0.5, goal.d || 1);
    const rawRocks = Array.isArray(o.rocks) ? o.rocks : [];
    const p0: Vec3 = { x: sx, y: sy, z: sz };
    const p1: Vec3 = { x: gx0, y: gy, z: gz0 };
    // Daftar asli (termasuk entri rusak) yang kosong berarti tanpa batu: jalur lurus.
    if (rawRocks.length === 0) return { points: [p0, p1], reachable: true };

    const index = buildRockIndex(rawRocks);
    const floorFn = typeof o.floorFn === "function" ? (o.floorFn as FloorFn) : null;
    const cellSize = typeof o.cellSize === "number" && o.cellSize >= 2 ? o.cellSize : 4;
    const margin = typeof o.margin === "number" ? o.margin : 1.3;
    const playerR = PLAYER_R + margin;
    const reach = index.maxR + playerR;

    const clampSwimY = (x: number, z: number, rawY: number): number => {
      let y = Math.min(SURFACE_Y, rawY);
      if (floorFn) {
        const fy = floorFn(x, z);
        if (Number.isFinite(fy)) y = Math.max(fy + 0.6, y);
      }
      return y;
    };

    /** Panggil fn untuk tiap batu yang bola tabrakannya bisa menyentuh kolom (x, z). */
    const forNearRocks = (x: number, z: number, fn: (b: RockLike, dxzSq: number, limit: number) => boolean, extra = 0): boolean => {
      const span = reach + extra;
      const bx0 = Math.floor((x - span) / BUCKET), bx1 = Math.floor((x + span) / BUCKET);
      const bz0 = Math.floor((z - span) / BUCKET), bz1 = Math.floor((z + span) / BUCKET);
      for (let bx = bx0; bx <= bx1; bx++) {
        for (let bz = bz0; bz <= bz1; bz++) {
          const list = index.buckets.get(bucketKey(bx, bz));
          if (!list) continue;
          for (const b of list) {
            const dx = x - b.x;
            const dz = z - b.z;
            const limit = (b.r || 1) + playerR;
            const dxzSq = dx * dx + dz * dz;
            if (dxzSq >= (limit + extra) * (limit + extra)) continue;
            if (fn(b, dxzSq, limit)) return true;
          }
        }
      }
      return false;
    };

    const isBlocked = (x: number, z: number, y: number): boolean =>
      forNearRocks(x, z, (b, dxzSq, limit) => {
        const dy = y - b.y;
        return dxzSq + dy * dy < limit * limit;
      });

    /**
     * y terendah yang sudah di atas semua bola batu (zona tabrakan + margin) di mana pun dalam
     * jarak `spread` dari (x, z): satu ketinggian aman untuk seluruh tapak sel.
     */
    const clearAbove = (x: number, z: number, spread: number): number => {
      let top = -Infinity;
      forNearRocks(x, z, (b, dxzSq, limit) => {
        const d = Math.max(0, Math.sqrt(dxzSq) - spread);
        if (d < limit) top = Math.max(top, b.y + Math.sqrt(limit * limit - d * d));
        return false;
      }, spread);
      return top + 0.05;
    };

    const hasLos3D = (a: Vec3, b: Vec3): boolean => {
      const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const steps = Math.max(1, Math.ceil(dist / (cellSize * 0.45)));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const y = clampSwimY(x, z, a.y + (b.y - a.y) * t);
        if (isBlocked(x, z, y)) return false;
      }
      return true;
    };

    if (index.count === 0 || hasLos3D(p0, p1)) {
      return { points: [p0, p1], reachable: true };
    }

    const pad = 44;
    const minX = Math.min(sx, gx0) - pad;
    const maxX = Math.max(sx, gx0) + pad;
    const minZ = Math.min(sz, gz0) - pad;
    const maxZ = Math.max(sz, gz0) + pad;
    const cols = Math.max(3, Math.min(120, Math.ceil((maxX - minX) / cellSize)));
    const rows = Math.max(3, Math.min(120, Math.ceil((maxZ - minZ) / cellSize)));
    const effCellX = (maxX - minX) / cols;
    const effCellZ = (maxZ - minZ) / rows;
    const effStep = Math.max(effCellX, effCellZ);
    const halfDiag = 0.5 * Math.hypot(effCellX, effCellZ);

    const total = cols * rows;
    // Status sel dievaluasi saat pertama dibutuhkan: 0 belum, 1 bebas, 2 terhalang, 3 bebas di atas batu.
    const grid = new Uint8Array(total);
    const cellY = new Float32Array(total);
    // 1 bila ada batu yang kolom tabrakannya menyentuh pusat sel: sisi A* ke sel ini dicek LOS,
    // karena pusat sel yang bebas belum menjamin garis antar-pusat (sel bisa > 4 m) bebas.
    const nearRock = new Uint8Array(total);
    const totalDistXZ = Math.max(1, Math.hypot(gx0 - sx, gz0 - sz));
    const cellState = (idx: number): number => {
      const known = grid[idx] ?? 2;
      if (known !== 0) return known;
      const gx = idx % cols;
      const gz = (idx / cols) | 0;
      const wx = minX + (gx + 0.5) * effCellX;
      const wz = minZ + (gz + 0.5) * effCellZ;
      const projT = Math.max(0, Math.min(1, ((wx - sx) * (gx0 - sx) + (wz - sz) * (gz0 - sz)) / (totalDistXZ * totalDistXZ)));
      const wy = clampSwimY(wx, wz, sy + (gy - sy) * projT);
      let state = 1;
      let y = wy;
      nearRock[idx] = forNearRocks(wx, wz, () => true) ? 1 : 0;
      if (nearRock[idx] && isBlocked(wx, wz, wy)) {
        const lift = clampSwimY(wx, wz, Math.max(wy, clearAbove(wx, wz, halfDiag)));
        if (lift <= SURFACE_Y && !isBlocked(wx, wz, lift)) {
          state = 3;
          y = lift;
        } else {
          state = 2;
        }
      }
      grid[idx] = state;
      cellY[idx] = y;
      return state;
    };
    const open = (idx: number): boolean => cellState(idx) !== 2;

    const toCell = (x: number, z: number): Cell => ({
      gx: Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / effCellX))),
      gz: Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / effCellZ)))
    });
    const nearestOpen = (c: Cell): Cell => {
      if (open(c.gz * cols + c.gx)) return c;
      for (let r = 1; r <= 6; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const nx = c.gx + dx;
            const nz = c.gz + dz;
            if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && open(nz * cols + nx)) {
              return { gx: nx, gz: nz };
            }
          }
        }
      }
      return c;
    };

    const sCell = nearestOpen(toCell(sx, sz));
    const gCell = nearestOpen(toCell(gx0, gz0));
    const sIdx = sCell.gz * cols + sCell.gx;
    const gIdx = gCell.gz * cols + gCell.gx;
    if (sIdx === gIdx) return { points: [p0, p1], reachable: true };
    // Sel start/goal yang terkurung tetap dipakai: pemain/kerang memang berada di sana.
    if (grid[sIdx] === 2) grid[sIdx] = 1;
    if (grid[gIdx] === 2) grid[gIdx] = 1;

    const gScore = new Float32Array(total);
    gScore.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);
    const closed = new Uint8Array(total);
    const heap = createHeap();
    const octile = (ax: number, az: number, bx: number, bz: number): number => {
      const dx = Math.abs(ax - bx) * effCellX;
      const dz = Math.abs(az - bz) * effCellZ;
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    const centerX = (gx: number): number => minX + (gx + 0.5) * effCellX;
    const centerZ = (gz: number): number => minZ + (gz + 0.5) * effCellZ;
    const columnClear = (x: number, z: number, y0: number, y1: number): boolean => {
      for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y += 0.8) if (isBlocked(x, z, y)) return false;
      return true;
    };
    // Sisi ke/dari sel di atas batu: naik tegak dulu di sel rendah, lalu maju di ketinggian atas
    // (sama dengan titik jalur mentah di bawah). Sisi biasa: garis lurus antar-pusat.
    const edgeClear = (a: number, b: number, ax: number, az: number, bx: number, bz: number): boolean => {
      const ay = cellY[a] ?? 0;
      const by = cellY[b] ?? 0;
      const x0 = centerX(ax), z0 = centerZ(az), x1 = centerX(bx), z1 = centerZ(bz);
      if (grid[a] !== 3 && grid[b] !== 3) return hasLos3D({ x: x0, y: ay, z: z0 }, { x: x1, y: by, z: z1 });
      const hi = Math.max(ay, by);
      return columnClear(x0, z0, ay, hi) && columnClear(x1, z1, by, hi) &&
        hasLos3D({ x: x0, y: hi, z: z0 }, { x: x1, y: hi, z: z1 });
    };

    gScore[sIdx] = 0;
    heap.push(octile(sCell.gx, sCell.gz, gCell.gx, gCell.gz), sIdx);

    let found = false;
    while (heap.size > 0) {
      const cur = heap.pop();
      if (cur === gIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      const cg = gScore[cur] ?? Infinity;
      const cy = cellY[cur] ?? 0;
      for (const [dx, dz] of DIRS) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (closed[nIdx] || !open(nIdx)) continue;
        if (dx !== 0 && dz !== 0 && (!open(cz * cols + nx) || !open(nz * cols + cx))) continue;
        // Sel start/goal yang dipaksa terbuka bisa berpusat di dalam batu: sisinya tidak dicek LOS.
        if (cur !== sIdx && nIdx !== gIdx && (nearRock[cur] || nearRock[nIdx]) &&
            !edgeClear(cur, nIdx, cx, cz, nx, nz)) continue;
        const horiz = Math.hypot(dx * effCellX, dz * effCellZ);
        const dy = (cellY[nIdx] ?? 0) - cy;
        const ng = cg + Math.max(horiz, dy > 0 ? dy * RISE_COST : -dy * SINK_COST);
        if (ng < (gScore[nIdx] ?? Infinity)) {
          gScore[nIdx] = ng;
          parent[nIdx] = cur;
          heap.push(ng + octile(nx, nz, gCell.gx, gCell.gz), nIdx);
        }
      }
    }

    if (!found) {
      return { points: [p0, p1], reachable: false };
    }

    const cells: number[] = [];
    for (let cur = gIdx; cur !== -1; cur = parent[cur] ?? -1) {
      cells.push(cur);
      if (cur === sIdx) break;
    }
    cells.reverse();
    const raw: Vec3[] = cells.map((idx, i) => {
      const cx = idx % cols;
      const cz = (idx / cols) | 0;
      // Naik sebelum masuk sel di atas batu dan turun sesudah keluar darinya.
      let y = cellY[idx] ?? 0;
      const prevIdx = cells[i - 1];
      const nextIdx = cells[i + 1];
      if (prevIdx !== undefined && grid[prevIdx] === 3) y = Math.max(y, cellY[prevIdx] ?? y);
      if (nextIdx !== undefined && grid[nextIdx] === 3) y = Math.max(y, cellY[nextIdx] ?? y);
      return { x: minX + (cx + 0.5) * effCellX, y, z: minZ + (cz + 0.5) * effCellZ };
    });
    // Pusat sel start/goal tetap disimpan: bila garis langsung dari/ke titik asli menabrak batu,
    // smoothing masih bisa lewat pusat sel yang sudah lolos cek.
    raw.unshift(p0);
    raw.push(p1);

    // String-pulling smoothing
    const smooth: Vec3[] = [p0];
    let anchor = 0;
    while (anchor < raw.length - 1) {
      const from = raw[anchor];
      let far = anchor + 1;
      for (let probe = raw.length - 1; probe > anchor + 1; probe--) {
        const to = raw[probe];
        if (from && to && hasLos3D(from, to)) {
          far = probe;
          break;
        }
      }
      const next = raw[far];
      if (next) smooth.push(next);
      anchor = far;
    }

    const [a, b, c] = smooth;
    if (a && b && c) {
      const dot = (c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z);
      if (dot < 0 && Math.hypot(b.x - a.x, b.z - a.z) < 6) {
        smooth.splice(1, 1);
      }
    }

    return { points: smooth, reachable: true, cellSize: effStep };
  }

  const hasXZ = (p: unknown): p is { x: number; z: number } & RouteShell =>
    !!p && typeof (p as RouteShell).x === "number" && typeof (p as RouteShell).z === "number";

  /** Bangun titik-titik 3D untuk garis rute di scene Three.js. */
  function buildRoutePoints3D(opts?: {
    playerPos?: RouteShell | null;
    floorFn?: unknown;
    rocks?: unknown;
    fishTarget?: RouteShell | null;
    shellTarget?: RouteShell | null;
    remainingShells?: unknown;
  } | null): Vec3[] {
    const o = opts || {};
    const pts: Vec3[] = [];
    const p = o.playerPos;
    if (!hasXZ(p)) return [];

    const py = typeof p.y === "number" ? p.y : -Math.max(0.5, p.d || 1);
    const startPt = { x: p.x, y: py, z: p.z };
    pts.push(startPt);

    const floorFn = typeof o.floorFn === "function" ? (o.floorFn as FloorFn) : null;
    const shellY = (s: { x: number; z: number; d?: number }) => (floorFn ? floorFn(s.x, s.z) : -Math.max(1, s.d || 1)) + 0.6;
    const rocks = Array.isArray(o.rocks) ? o.rocks : null;

    const ft = hasXZ(o.fishTarget) ? o.fishTarget : null;
    const st = o.shellTarget;
    const shellGoal = st && !st.fishOnly && hasXZ(st) ? st : null;
    const fishPoint = ft ? { x: ft.x, y: typeof ft.y === "number" ? ft.y : -Math.max(0.5, ft.d || 1), z: ft.z } : null;
    const firstGoal = fishPoint ?? (shellGoal ? { x: shellGoal.x, y: shellY(shellGoal), z: shellGoal.z } : null);

    if (firstGoal && rocks && rocks.length > 0) {
      const planned = planPath3D({ start: startPt, goal: firstGoal, rocks, floorFn });
      pts.push(...planned.points.slice(1));
      // Ikan dikejar dulu: kerang target tetap ditandai sesudahnya.
      if (o.fishTarget && shellGoal) pts.push({ x: shellGoal.x, y: shellY(shellGoal), z: shellGoal.z });
    } else {
      if (fishPoint) pts.push(fishPoint);
      if (shellGoal) pts.push({ x: shellGoal.x, y: shellY(shellGoal), z: shellGoal.z });
    }

    const rem = Array.isArray(o.remainingShells) ? o.remainingShells : [];
    for (const s of rem) {
      if (!hasXZ(s)) continue;
      if (st && !st.fishOnly && s.i === st.i) continue;
      pts.push({ x: s.x, y: shellY(s), z: s.z });
    }
    return pts;
  }

  /**
   * Bangun vertex segitiga (crossed-ribbon 3D: pita horizontal + pita vertikal)
   * agar garis rute tampak tebal dari semua sudut kamera (karena WebGL linewidth=1px).
   * Setiap segmen menghasilkan 4 segitiga = 12 vertex (36 float).
   */
  function buildRouteRibbonVertices(pts: unknown, halfWidth: unknown, outArr: VertexSink, maxVertices?: number): number {
    if (!Array.isArray(pts) || pts.length < 2) return 0;
    const list = pts as Vec3[];
    const hw = typeof halfWidth === "number" && halfWidth > 0 ? halfWidth : 0.22;
    const maxSeg = maxVertices ? Math.floor(maxVertices / 12) : list.length - 1;
    const segCount = Math.min(list.length - 1, maxSeg);
    let idx = 0;
    const put = (x: number, y: number, z: number) => {
      outArr[idx++] = x; outArr[idx++] = y; outArr[idx++] = z;
    };

    for (let i = 0; i < segCount; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (!a || !b) break;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const hLen = Math.hypot(dx, dz);
      // Vektor tegak lurus di bidang XZ untuk pita horizontal
      const px = hLen > 1e-4 ? (-dz / hLen) * hw : hw;
      const pz = hLen > 1e-4 ? (dx / hLen) * hw : 0;

      // 1. Pita horizontal (terlihat tebal dari atas/bawah): aL, aR, bR lalu aL, bR, bL
      put(a.x - px, a.y, a.z - pz); put(a.x + px, a.y, a.z + pz); put(b.x + px, b.y, b.z + pz);
      put(a.x - px, a.y, a.z - pz); put(b.x + px, b.y, b.z + pz); put(b.x - px, b.y, b.z - pz);

      // 2. Pita vertikal (terlihat tebal dari samping): aT, aB, bB lalu aT, bB, bT
      put(a.x, a.y + hw, a.z); put(a.x, a.y - hw, a.z); put(b.x, b.y - hw, b.z);
      put(a.x, a.y + hw, a.z); put(b.x, b.y - hw, b.z); put(b.x, b.y + hw, b.z);
    }

    return segCount * 12;
  }

  /** Jendela spawn mutiara WIB [jam mulai, jam selesai): server mengundi satu menit acak per jendela. */
  const LANGKA_SPAWN_WINDOWS: readonly [number, number][] = [[7, 14], [15, 22]];
  const BIASA_SPAWN_WINDOWS: readonly [number, number][] = [[6, 10], [9, 13], [12, 16], [15, 19], [18, 22]];

  /** Peluang mutiara satu jendela sudah dispawn pada jam WIB (menit acak seragam di jendela). */
  function spawnedFraction([startH, endH]: readonly [number, number], wibHour: number): number {
    if (wibHour >= endH) return 1;
    if (wibHour <= startH) return 0;
    return (wibHour - startH) / Math.max(1, endH - startH);
  }

  function wibHourOf(nowMs: number): number {
    const wibDate = new Date(nowMs + 7 * 3600 * 1000);
    return wibDate.getUTCHours() + wibDate.getUTCMinutes() / 60;
  }

  /** Distribusi jumlah sukses Bernoulli independen (Poisson-binomial). */
  function countDistribution(ps: readonly number[]): number[] {
    let dist = [1];
    for (const p of ps) {
      const next = new Array<number>(dist.length + 1).fill(0);
      dist.forEach((q, k) => {
        next[k] = (next[k] ?? 0) + q * (1 - p);
        next[k + 1] = (next[k + 1] ?? 0) + q * p;
      });
      dist = next;
    }
    return dist;
  }

  /** Jadwal spawn mutiara hari ini (WIB), urut jam mulai. */
  function pearlSpawnSchedule(nowMs?: unknown): SpawnWindowState[] {
    const wibHour = wibHourOf(finiteOr(nowMs, Date.now()));
    const rows = [
      ...LANGKA_SPAWN_WINDOWS.map((w) => ({ w, langka: true })),
      ...BIASA_SPAWN_WINDOWS.map((w) => ({ w, langka: false }))
    ].map(({ w, langka }): SpawnWindowState => {
      const spawned = spawnedFraction(w, wibHour);
      return { langka, startH: w[0], endH: w[1], spawned, state: spawned >= 1 ? "done" : spawned > 0 ? "active" : "upcoming" };
    });
    return rows.sort((a, b) => a.startH - b.startH || Number(b.langka) - Number(a.langka));
  }

  interface MutiaraInfo {
    perHari?: unknown;
    ketemu?: unknown;
    langka?: { perHari?: unknown; ketemu?: unknown } | null;
  }

  interface TrackerCounts {
    langkaFound?: unknown;
    biasaFound?: unknown;
    pearlsFound?: unknown;
  }

  /** Temuan tracker per kategori; satu kerang hanya bisa berisi satu mutiara (dedupe per shellIndex). */
  function trackerFound(tr: TrackerCounts | null): { langka: number; biasa: number } | null {
    if (!tr) return null;
    if (Array.isArray(tr.pearlsFound) && tr.pearlsFound.length > 0) {
      const byShell = new Map<string, boolean>();
      for (const p of tr.pearlsFound as unknown[]) {
        if (!p || typeof p !== "object") continue;
        const rec = p as { shellIndex?: unknown; langka?: unknown };
        const key = String(rec.shellIndex);
        byShell.set(key, Boolean(byShell.get(key)) || Boolean(rec.langka));
      }
      let langka = 0;
      for (const v of byShell.values()) if (v) langka++;
      return { langka, biasa: byShell.size - langka };
    }
    return { langka: Math.max(0, finiteOr(tr.langkaFound, 0)), biasa: Math.max(0, finiteOr(tr.biasaFound, 0)) };
  }

  /**
   * Estimasi peluang per kerang untuk mutiara langka (300) dan biasa (100).
   *
   * Model: tiap jendela spawn = satu mutiara yang sudah muncul dengan peluang `spawnedFraction`.
   * Jumlah temuan global `mutiara.ketemu` dari server (kolam bersama semua pemain) adalah acuan;
   * tracker hanya dipakai untuk membagi temuan per kategori bila jumlahnya tidak melebihi server.
   * Tanpa data server, temuan tracker dianggap lengkap; tanpa tracker, temuan dianggap nol.
   * Hasil = harapan mutiara yang sudah muncul tapi belum ditemukan, dibagi kerang kandidat tersisa.
   */
  function computePearlProbabilities(opts?: {
    langkaAvailable?: unknown;
    biasaAvailable?: unknown;
    mutiara?: unknown;
    trackerStats?: unknown;
    nowMs?: unknown;
  } | null) {
    const o = opts || {};
    const langkaAvail = Math.max(0, Number(o.langkaAvailable) || 0);
    const biasaAvail = Math.max(0, Number(o.biasaAvailable) || 0);
    const m = o.mutiara && typeof o.mutiara === "object" ? (o.mutiara as MutiaraInfo) : null;
    const tr = trackerFound(o.trackerStats && typeof o.trackerStats === "object" ? (o.trackerStats as TrackerCounts) : null);
    const nowMs = finiteOr(o.nowMs, Date.now());
    const wibHour = wibHourOf(nowMs);
    const nonNeg = (v: unknown, fallback: number) => Math.max(0, finiteOr(v, fallback));

    const serverTotal = m ? nonNeg(m.perHari, 7) : 7;
    const ketemu = m ? Math.min(serverTotal, nonNeg(m.ketemu, 0)) : null;
    const serverRemaining = ketemu !== null ? Math.max(0, serverTotal - ketemu) : null;

    const langkaMax = Math.min(serverTotal, m ? nonNeg(m.langka?.perHari, 2) : 2);
    const biasaMax = Math.max(0, serverTotal - langkaMax);
    const apiLangka = m && m.langka && Number.isFinite(Number(m.langka.ketemu)) ? nonNeg(m.langka.ketemu, 0) : null;

    // Temuan yang kategorinya diketahui + temuan server yang tidak tercatat di tracker.
    const trackerTotal = tr ? tr.langka + tr.biasa : 0;
    const trackerTrusted = tr !== null && (ketemu === null || trackerTotal <= ketemu);
    let knownL = Math.max(trackerTrusted && tr ? tr.langka : 0, apiLangka ?? 0);
    let knownB = trackerTrusted && tr ? tr.biasa : 0;
    if (ketemu !== null) knownL = Math.min(knownL, ketemu);
    knownL = Math.min(knownL, langkaMax);
    knownB = Math.min(knownB, biasaMax, ketemu !== null ? ketemu - knownL : Infinity);
    const unattributed = ketemu !== null ? Math.max(0, ketemu - knownL - knownB) : 0;

    // Enumerasi (spawned langka, spawned biasa), syarat konsisten dengan temuan.
    const langkaWindows = LANGKA_SPAWN_WINDOWS.slice(0, langkaMax).map((w) => spawnedFraction(w, wibHour));
    const biasaWindows = BIASA_SPAWN_WINDOWS.slice(0, biasaMax).map((w) => spawnedFraction(w, wibHour));
    const distL = countDistribution(langkaWindows);
    const distB = countDistribution(biasaWindows);
    let weight = 0, sumL = 0, sumB = 0, pWaiting = 0;
    for (const [sl, pl] of distL.entries()) {
      for (const [sb, pb] of distB.entries()) {
        const w = pl * pb;
        if (w <= 0 || sl < knownL || sb < knownB) continue;
        const excessL = sl - knownL, excessB = sb - knownB;
        const unfound = excessL + excessB - unattributed;
        if (unfound < 0) continue;
        weight += w;
        if (unfound > 0) {
          const total = excessL + excessB;
          sumL += w * unfound * (excessL / total);
          sumB += w * unfound * (excessB / total);
          pWaiting += w;
        }
      }
    }
    const estLangka = weight > 0 ? sumL / weight : 0;
    const estBiasa = weight > 0 ? sumB / weight : 0;

    const pct = (est: number, avail: number) => (avail > 0 ? Math.min(100, Math.round((est / avail) * 1000) / 10) : 0);
    const expected = (ps: readonly number[]) => ps.reduce((a, p) => a + p, 0);

    return {
      prob300Pct: pct(estLangka, langkaAvail),
      prob100Pct: pct(estBiasa, biasaAvail),
      estLangka: Math.round(estLangka * 100) / 100,
      estBiasa: Math.round(estBiasa * 100) / 100,
      /** Peluang minimal satu mutiara sudah muncul dan belum ditemukan siapa pun (%). */
      waitingPct: weight > 0 ? Math.round((pWaiting / weight) * 1000) / 10 : 0,
      spawnedLangka: Math.round(expected(langkaWindows) * 100) / 100,
      spawnedBiasa: Math.round(expected(biasaWindows) * 100) / 100,
      serverRemaining,
      serverTotal,
      serverFound: ketemu,
      trackerFound: tr ? trackerTotal : null,
      /** false bila tracker mencatat lebih banyak temuan daripada server (data tracker diabaikan). */
      trackerTrusted,
      wibHour: Math.round(wibHour * 100) / 100
    };
  }

  /**
   * Estimasi waktu selesai rute (detik & teks) berdasarkan jarak, jumlah kerang,
   * pengali kecepatan (1x-3x), kedalaman rata-rata, dan kecepatan terukur langsung.
   */
  function estimateRouteEtaSeconds(opts?: {
    totalDist?: unknown;
    shellCount?: unknown;
    swimSpeedMult?: unknown;
    teleport?: unknown;
    avgDepth?: unknown;
    measuredSpeedMps?: unknown;
    /** Waktu renang rute (detik, 1x) dari planRoute; menggantikan tebakan laju dari avgDepth. */
    totalTime?: unknown;
  } | null) {
    const o = opts || {};
    const totalDist = Math.max(0, Number(o.totalDist) || 0);
    const shellCount = Math.max(0, Number(o.shellCount) || 0);
    const swimSpeedMult = Math.max(0.5, Number(o.swimSpeedMult) || 1);
    const teleport = Boolean(o.teleport);
    const avgDepth = Math.max(0, Number(o.avgDepth) || 25);
    const measured = finiteOr(o.measuredSpeedMps, 0);
    const measuredSpeedMps = measured > 0.4 ? measured : null;

    if (shellCount === 0 && totalDist <= 0) {
      return { seconds: 0, text: formatDuration(0), effectiveSpeedMps: 0 };
    }

    const totalTime = Math.max(0, finiteOr(o.totalTime, 0));
    const theoreticalSpeed = (totalTime > 0 && totalDist > 0 ? totalDist / totalTime : horizSpeed(avgDepth)) * swimSpeedMult;
    const effectiveSpeedMps = measuredSpeedMps
      ? (measuredSpeedMps * 0.5 + theoreticalSpeed * 0.5)
      : theoreticalSpeed;

    const swimSeconds = teleport ? shellCount * 0.8 : (totalDist / Math.max(0.5, effectiveSpeedMps));
    const openSeconds = shellCount * 4.5;
    const seconds = Math.max(0, Math.round(swimSeconds + openSeconds));

    // "45s" / "3m 05s" / "1h 20m" (CONTENT-GUIDELINES §4).
    const text = formatDuration(seconds * 1000);

    return {
      seconds,
      text,
      effectiveSpeedMps: Math.round(effectiveSpeedMps * 10) / 10
    };
  }

  return { dist3, legTime, pathDistance, pathTime, solveTSP, planRoute, planPath3D, buildRoutePoints3D, buildRouteRibbonVertices, computePearlProbabilities, pearlSpawnSchedule, estimateRouteEtaSeconds };
})();

export default api;
