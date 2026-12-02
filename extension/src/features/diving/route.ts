// KampungSebelah - Diving Optimal Route Planner (v1.0.0)
// Modul murni (tanpa DOM) untuk menghitung rute kerang paling optimal (Nearest-Neighbor + 2-opt)
// berdasarkan mode yang dipilih:
//   - "langka"        : hanya kerang 300 koin (>= 40m)
//   - "prioritas_300" : semua kerang potensi (100 & 300), tapi semua kerang 300 didahulukan
//   - "potensial"     : semua kerang potensi terdekat (100 & 300 optimal 1 sesi)
//   - "all"           : semua kerang terdekat (termasuk dangkal/kosong)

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

const api = (function () {
  function dist3(a: RoutePoint, b: RoutePoint): number {
    const ad = typeof a.d === "number" ? a.d : (typeof a.kedalaman === "number" ? a.kedalaman : 0);
    const bd = typeof b.d === "number" ? b.d : (typeof b.kedalaman === "number" ? b.kedalaman : 0);
    return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0), ad - bd);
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

  function nearestNeighbor<T extends RoutePoint>(startPos: RoutePoint, shells: T[], firstIdx: number): T[] {
    const n = shells.length;
    const used = new Uint8Array(n);
    const tour: T[] = [];
    let cur: RoutePoint = startPos;

    const first = firstIdx >= 0 ? shells[firstIdx] : undefined;
    if (first) {
      used[firstIdx] = 1;
      tour.push(first);
      cur = first;
    }

    while (tour.length < n) {
      let best: T | null = null;
      let bestIdx = -1;
      let bestDist = Infinity;
      shells.forEach((s, i) => {
        if (used[i]) return;
        const d = dist3(cur, s);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
          best = s;
        }
      });
      if (best === null) break;
      used[bestIdx] = 1;
      tour.push(best);
      cur = best;
    }
    return tour;
  }

  // Open-ended 2-opt: memperbaiki urutan tur dengan membalik segmen [i..j] jika memperpendek total jarak.
  function twoOpt<T extends RoutePoint>(startPos: RoutePoint, initialTour: T[], maxPasses = 120): T[] {
    const tour = initialTour.slice();
    const n = tour.length;
    if (n <= 2) return tour;

    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const prev = i === 0 ? startPos : tour[i - 1];
          const ti = tour[i];
          const tj = tour[j];
          if (!prev || !ti || !tj) continue;
          const next = tour[j + 1];
          const before = dist3(prev, ti) + (next ? dist3(tj, next) : 0);
          const after = dist3(prev, tj) + (next ? dist3(ti, next) : 0);
          if (after < before - 1e-6) {
            tour.splice(i, j - i + 1, ...tour.slice(i, j + 1).reverse());
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
    return tour;
  }

  function solveTSP<T extends RoutePoint>(startPos: RoutePoint, shells: T[] | null | undefined): { order: T[]; totalDist: number } {
    if (!Array.isArray(shells) || shells.length === 0) {
      return { order: [], totalDist: 0 };
    }
    const [only] = shells;
    if (shells.length === 1 && only) {
      return { order: [only], totalDist: dist3(startPos, only) };
    }

    // Coba mulai dari beberapa kandidat terdekat ke startPos agar tidak terjebak greedy lokal.
    const ranked = shells
      .map((s, idx) => ({ idx, d: dist3(startPos, s) }))
      .sort((a, b) => a.d - b.d);
    const seeds = ranked.slice(0, Math.min(4, ranked.length)).map((r) => r.idx);

    let bestOrder: T[] | null = null;
    let bestDist = Infinity;
    for (const seedIdx of seeds) {
      const nn = nearestNeighbor(startPos, shells, seedIdx);
      const opt = twoOpt(startPos, nn);
      const d = pathDistance(startPos, opt);
      if (d < bestDist) {
        bestDist = d;
        bestOrder = opt;
      }
    }

    return { order: bestOrder || [], totalDist: bestDist };
  }

  /** Hitung rute kerang paling optimal sesuai mode. */
  function planRoute<T extends RouteShell>(opts?: { mode?: string; startPos?: RoutePoint; shells?: T[] } | null) {
    const o = opts || {};
    const mode = o.mode || "langka";
    const startPos = o.startPos || { x: 0, z: -26, d: 0.9 };
    const shells: T[] = Array.isArray(o.shells) ? o.shells : [];

    if (mode === "langka") {
      const langka = shells.filter((k) => k.kategori === "langka");
      const res = solveTSP(startPos, langka);
      return { mode, order: res.order, totalDist: res.totalDist };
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
        totalDist: r1.totalDist + r2.totalDist
      };
    }

    if (mode === "potensial") {
      const pot = shells.filter((k) => k.kategori === "biasa" || k.kategori === "langka");
      const res = solveTSP(startPos, pot);
      return { mode, order: res.order, totalDist: res.totalDist };
    }

    // "all": semua kerang terdekat
    const res = solveTSP(startPos, shells);
    return { mode: "all", order: res.order, totalDist: res.totalDist };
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

  const DIRS: readonly [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
  ];

  /** Bangun jalur A* 3D menghindari `batuBesar` dari `start` ke `goal`. */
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
    const rocks = rawRocks.filter(isRockLike);
    const floorFn = typeof o.floorFn === "function" ? (o.floorFn as FloorFn) : null;
    const cellSize = typeof o.cellSize === "number" && o.cellSize >= 2 ? o.cellSize : 4;
    const margin = typeof o.margin === "number" ? o.margin : 1.3;
    const playerR = 0.45 + margin;

    const clampSwimY = (x: number, z: number, rawY: number): number => {
      let y = Math.min(-0.15, rawY);
      if (floorFn) {
        const fy = floorFn(x, z);
        if (Number.isFinite(fy)) y = Math.max(fy + 0.6, y);
      }
      return y;
    };

    const isBlocked = (x: number, z: number, y: number): boolean => {
      for (const b of rocks) {
        const dx = x - b.x;
        const dz = z - b.z;
        const limit = (b.r || 1) + playerR;
        if (dx * dx + dz * dz >= limit * limit) continue;
        const dy = y - b.y;
        if (dx * dx + dy * dy + dz * dz < limit * limit) return true;
      }
      return false;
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

    const p0: Vec3 = { x: sx, y: sy, z: sz };
    const p1: Vec3 = { x: gx0, y: gy, z: gz0 };
    // Daftar asli (termasuk entri rusak) yang kosong berarti tanpa batu: jalur lurus.
    if (rawRocks.length === 0 || hasLos3D(p0, p1)) {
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

    const total = cols * rows;
    const grid = new Uint8Array(total);
    const totalDistXZ = Math.max(1, Math.hypot(gx0 - sx, gz0 - sz));
    for (let gz = 0; gz < rows; gz++) {
      const wz = minZ + (gz + 0.5) * effCellZ;
      for (let gx = 0; gx < cols; gx++) {
        const wx = minX + (gx + 0.5) * effCellX;
        const projT = Math.max(0, Math.min(1, ((wx - sx) * (gx0 - sx) + (wz - sz) * (gz0 - sz)) / (totalDistXZ * totalDistXZ)));
        const wy = clampSwimY(wx, wz, sy + (gy - sy) * projT);
        grid[gz * cols + gx] = isBlocked(wx, wz, wy) ? 0 : 1;
      }
    }

    const toCell = (x: number, z: number): Cell => ({
      gx: Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / effCellX))),
      gz: Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / effCellZ)))
    });
    const nearestOpen = (c: Cell): Cell => {
      if (grid[c.gz * cols + c.gx] === 1) return c;
      for (let r = 1; r <= 6; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const nx = c.gx + dx;
            const nz = c.gz + dz;
            if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && grid[nz * cols + nx] === 1) {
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

    const gScore = new Float32Array(total);
    gScore.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);
    const closed = new Uint8Array(total);
    const heap = createHeap();
    const octile = (ax: number, az: number, bx: number, bz: number): number => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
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
      for (const [dx, dz, cost] of DIRS) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (closed[nIdx] || grid[nIdx] === 0) continue;
        if (dx !== 0 && dz !== 0 && (grid[cz * cols + nx] === 0 || grid[nz * cols + cx] === 0)) continue;
        const ng = cg + cost;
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

    const raw: Vec3[] = [];
    let cur = gIdx;
    while (cur !== -1) {
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      raw.push({ x: minX + (cx + 0.5) * effCellX, y: 0, z: minZ + (cz + 0.5) * effCellZ });
      if (cur === sIdx) break;
      cur = parent[cur] ?? -1;
    }
    raw.reverse();
    raw[0] = p0;
    raw[raw.length - 1] = p1;
    raw.forEach((pt, i) => {
      if (i === 0 || i === raw.length - 1) return;
      pt.y = clampSwimY(pt.x, pt.z, sy + (gy - sy) * (i / (raw.length - 1)));
    });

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

  const LANGKA_SPAWN_WINDOWS: readonly [number, number][] = [[7, 14], [15, 22]];
  const BIASA_SPAWN_WINDOWS: readonly [number, number][] = [[6, 10], [9, 13], [12, 16], [15, 19], [18, 22]];

  function expectedSpawnedInWindows(windows: readonly [number, number][], wibHour: number): number {
    let sum = 0;
    for (const [startH, endH] of windows) {
      if (wibHour >= endH) sum += 1;
      else if (wibHour > startH) sum += (wibHour - startH) / Math.max(1, endH - startH);
    }
    return sum;
  }

  interface MutiaraInfo {
    perHari?: unknown;
    ketemu?: unknown;
    langka?: { perHari?: unknown; ketemu?: unknown } | null;
  }

  /**
   * Hitung estimasi probabilitas per kerang untuk mutiara langka (300) dan biasa (100)
   * berdasarkan sisa kerang, kuota mutiara, tracker user, dan jadwal jam spawn WIB.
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
    const tr = o.trackerStats && typeof o.trackerStats === "object"
      ? (o.trackerStats as { langkaFound?: unknown; biasaFound?: unknown })
      : null;
    const nowMs = finiteOr(o.nowMs, Date.now());
    const wibDate = new Date(nowMs + 7 * 3600 * 1000);
    const wibHour = wibDate.getUTCHours() + wibDate.getUTCMinutes() / 60;
    const nonNeg = (v: unknown, fallback: number) => Math.max(0, finiteOr(v, fallback));

    const serverTotal = m ? nonNeg(m.perHari, 7) : 7;
    const ketemu = m ? nonNeg(m.ketemu, 0) : 0;
    const serverRemaining = m ? Math.max(0, serverTotal - ketemu) : null;

    const langkaMax = m ? nonNeg(m.langka?.perHari, 2) : 2;
    const biasaMax = Math.max(0, serverTotal - langkaMax);

    const trackerLangkaFound = tr ? nonNeg(tr.langkaFound, 0) : 0;
    const trackerBiasaFound = tr ? nonNeg(tr.biasaFound, 0) : 0;
    const apiLangkaFound = m ? nonNeg(m.langka?.ketemu, 0) : 0;
    const langkaFound = Math.max(trackerLangkaFound, apiLangkaFound);

    const spawnedLangka = Math.min(langkaMax, expectedSpawnedInWindows(LANGKA_SPAWN_WINDOWS, wibHour));
    const spawnedBiasa = Math.min(biasaMax, expectedSpawnedInWindows(BIASA_SPAWN_WINDOWS, wibHour));

    let estLangka = Math.max(0, Math.min(langkaMax - langkaFound, spawnedLangka - langkaFound));
    let estBiasa = Math.max(0, Math.min(biasaMax - trackerBiasaFound, spawnedBiasa - trackerBiasaFound));
    if (serverRemaining !== null) {
      estLangka = Math.min(estLangka, serverRemaining);
      estBiasa = Math.min(estBiasa, serverRemaining);
    }

    const prob300Pct = langkaAvail > 0 ? Math.min(100, Math.round((estLangka / langkaAvail) * 1000) / 10) : 0;
    const prob100Pct = biasaAvail > 0 ? Math.min(100, Math.round((estBiasa / biasaAvail) * 1000) / 10) : 0;

    return {
      prob300Pct,
      prob100Pct,
      estLangka: Math.round(estLangka * 100) / 100,
      estBiasa: Math.round(estBiasa * 100) / 100,
      serverRemaining,
      serverTotal,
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
      return { seconds: 0, text: "0d", effectiveSpeedMps: 0 };
    }

    const depthFactor = 1 - (1 - 0.55) * Math.min(1, avgDepth / 60);
    const theoreticalSpeed = 3.4 * depthFactor * swimSpeedMult;
    const effectiveSpeedMps = measuredSpeedMps
      ? (measuredSpeedMps * 0.5 + theoreticalSpeed * 0.5)
      : theoreticalSpeed;

    const swimSeconds = teleport ? shellCount * 0.8 : (totalDist / Math.max(0.5, effectiveSpeedMps));
    const openSeconds = shellCount * 4.5;
    const seconds = Math.max(0, Math.round(swimSeconds + openSeconds));

    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const text = mins >= 60
      ? `${Math.floor(mins / 60)}j ${mins % 60}m`
      : mins > 0
        ? `${mins}m ${secs}d`
        : `${secs}d`;

    return {
      seconds,
      text,
      effectiveSpeedMps: Math.round(effectiveSpeedMps * 10) / 10
    };
  }

  return { dist3, pathDistance, solveTSP, planRoute, planPath3D, buildRoutePoints3D, buildRouteRibbonVertices, computePearlProbabilities, estimateRouteEtaSeconds };
})();

export default api;
