// KampungSebelah - Berburu: navigasi hutan. Grid rintangan + biaya medan per sel, label wilayah
// terhubung (sisi sungai), pencarian jalur berbobot (waktu × suara, lihat terrain.ts) dengan
// penghalusan yang tidak menambah biaya, dan sampling jalur untuk garis jalan 3D.
// Modul murni: tanpa DOM, tanpa chrome, tanpa efek samping saat import.
// Predikat "bisa dilewati" disuntikkan (di runtime: inst.bebas milik game); biaya opsional.

export const NAV_CELL_SIZE = 2;

export type PassableFn = (x: number, z: number) => unknown;
/** Biaya relatif per meter di titik (≥ 1; 1 = tanah kering terbuka). */
export type CostFn = (x: number, z: number) => number;

export interface NavGrid {
  width: number;
  height: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** 1 = bisa dilewati, 0 = rintangan; indeks gz * cols + gx. */
  grid: Uint8Array;
  /** Biaya per meter per sel (≥ 1). */
  cost: Float32Array;
  /** Label wilayah terhubung (8 arah, tanpa memotong sudut); 0 = rintangan. */
  region: Int32Array;
}

export interface PointXZ { x: number; z: number }

const MIN_COST = 1;
const clampCost = (c: number): number => (Number.isFinite(c) && c >= MIN_COST ? c : MIN_COST);

function sampleCell(nav: NavGrid, gx: number, gz: number, isPassableFn: PassableFn, costFn: CostFn | null): void {
  const wx = (gx + 0.5) * nav.cellSize;
  const wz = (gz + 0.5) * nav.cellSize;
  const idx = gz * nav.cols + gx;
  nav.grid[idx] = isPassableFn(wx, wz) ? 1 : 0;
  nav.cost[idx] = costFn ? clampCost(costFn(wx, wz)) : MIN_COST;
}

export function buildObstacleGrid(
  width: unknown,
  height: unknown,
  cellSize = NAV_CELL_SIZE,
  isPassableFn: PassableFn = () => true,
  costFn: CostFn | null = null
): NavGrid {
  const safeW = Math.max(cellSize, Number(width) || 360);
  const safeH = Math.max(cellSize, Number(height) || 360);
  const cols = Math.max(1, Math.ceil(safeW / cellSize));
  const rows = Math.max(1, Math.ceil(safeH / cellSize));
  const nav: NavGrid = {
    width: safeW, height: safeH, cellSize, cols, rows,
    grid: new Uint8Array(cols * rows),
    cost: new Float32Array(cols * rows),
    region: new Int32Array(cols * rows)
  };
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = 0; gx < cols; gx++) sampleCell(nav, gx, gz, isPassableFn, costFn);
  }
  labelRegions(nav);
  return nav;
}

/**
 * Sampel ulang sel di dalam persegi dunia [x0,x1)×[z0,z1) (mis. petak yang baru dimuat game, saat
 * batang pohonnya baru dikenal `bebas`), lalu label wilayah dihitung ulang.
 */
export function resampleArea(nav: NavGrid, x0: number, z0: number, x1: number, z1: number, isPassableFn: PassableFn, costFn: CostFn | null = null): void {
  const gx0 = Math.max(0, Math.floor(x0 / nav.cellSize));
  const gz0 = Math.max(0, Math.floor(z0 / nav.cellSize));
  const gx1 = Math.min(nav.cols - 1, Math.ceil(x1 / nav.cellSize) - 1);
  const gz1 = Math.min(nav.rows - 1, Math.ceil(z1 / nav.cellSize) - 1);
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) sampleCell(nav, gx, gz, isPassableFn, costFn);
  }
  labelRegions(nav);
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
];

/** Bisa melangkah dari sel (cx,cz) ke tetangga (dx,dz): tetangga bebas dan tidak memotong sudut. */
function canStep(nav: NavGrid, cx: number, cz: number, dx: number, dz: number): boolean {
  const { cols, rows, grid } = nav;
  const nx = cx + dx;
  const nz = cz + dz;
  if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) return false;
  if (grid[nz * cols + nx] === 0) return false;
  if (dx !== 0 && dz !== 0 && (grid[cz * cols + nx] === 0 || grid[nz * cols + cx] === 0)) return false;
  return true;
}

/** Flood fill: sel yang saling terjangkau berbagi label (> 0). */
export function labelRegions(nav: NavGrid): void {
  const { cols, rows, grid, region } = nav;
  region.fill(0);
  const stack = new Int32Array(cols * rows);
  let label = 0;
  for (let start = 0; start < grid.length; start++) {
    if (grid[start] === 0 || region[start] !== 0) continue;
    label++;
    let top = 0;
    stack[top++] = start;
    region[start] = label;
    while (top > 0) {
      const cur = stack[--top]!;
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      for (const [dx, dz] of DIRS) {
        if (!canStep(nav, cx, cz, dx, dz)) continue;
        const n = (cz + dz) * cols + cx + dx;
        if (region[n] !== 0) continue;
        region[n] = label;
        stack[top++] = n;
      }
    }
  }
}

export function findNearestPassableCell(nav: NavGrid, cx: number, cz: number, maxRadius = 6): { gx: number; gz: number } {
  const { cols, rows, grid } = nav;
  const clampX = Math.max(0, Math.min(cols - 1, cx));
  const clampZ = Math.max(0, Math.min(rows - 1, cz));
  if (grid[clampZ * cols + clampX] === 1) return { gx: clampX, gz: clampZ };
  for (let r = 1; r <= maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = clampX + dx;
        const nz = clampZ + dz;
        if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && grid[nz * cols + nx] === 1) {
          return { gx: nx, gz: nz };
        }
      }
    }
  }
  return { gx: clampX, gz: clampZ };
}

const cellOfWorld = (nav: NavGrid, x: number, z: number): { gx: number; gz: number } =>
  findNearestPassableCell(nav, Math.floor(x / nav.cellSize), Math.floor(z / nav.cellSize));

/** Label wilayah di titik dunia (sel bebas terdekat ≤ 6 sel); 0 = tidak ada. */
export function regionAt(nav: NavGrid, x: number, z: number): number {
  const c = cellOfWorld(nav, x, z);
  return nav.region[c.gz * nav.cols + c.gx] ?? 0;
}

/** Sel di wilayah `label` yang paling dekat (euclid) ke titik dunia; null bila wilayah kosong. */
export function nearestCellInRegion(nav: NavGrid, label: number, x: number, z: number): { gx: number; gz: number; dist: number } | null {
  if (label <= 0) return null;
  const { cols, rows, cellSize, region } = nav;
  let best: { gx: number; gz: number; dist: number } | null = null;
  for (let gz = 0; gz < rows; gz++) {
    const dzw = (gz + 0.5) * cellSize - z;
    if (best && Math.abs(dzw) >= best.dist) continue;
    for (let gx = 0; gx < cols; gx++) {
      if (region[gz * cols + gx] !== label) continue;
      const d = Math.hypot((gx + 0.5) * cellSize - x, dzw);
      if (!best || d < best.dist) best = { gx, gz, dist: d };
    }
  }
  return best;
}

/**
 * Jarak (m) dari tiap sel ke sel terdekat di wilayah `label` (transformasi jarak chamfer 2 lintasan).
 * Dipakai untuk "seberapa dekat bisa mendekati satwa di seberang sungai".
 */
export function distanceToRegion(nav: NavGrid, label: number): Float32Array {
  const { cols, rows, cellSize, region } = nav;
  const d = new Float32Array(cols * rows);
  for (let i = 0; i < d.length; i++) d[i] = region[i] === label && label > 0 ? 0 : Infinity;
  const relax = (i: number, j: number, w: number): void => {
    const v = d[j]! + w;
    if (v < d[i]!) d[i] = v;
  };
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = 0; gx < cols; gx++) {
      const i = gz * cols + gx;
      if (gx > 0) relax(i, i - 1, 1);
      if (gz > 0) {
        relax(i, i - cols, 1);
        if (gx > 0) relax(i, i - cols - 1, Math.SQRT2);
        if (gx < cols - 1) relax(i, i - cols + 1, Math.SQRT2);
      }
    }
  }
  for (let gz = rows - 1; gz >= 0; gz--) {
    for (let gx = cols - 1; gx >= 0; gx--) {
      const i = gz * cols + gx;
      if (gx < cols - 1) relax(i, i + 1, 1);
      if (gz < rows - 1) {
        relax(i, i + cols, 1);
        if (gx < cols - 1) relax(i, i + cols + 1, Math.SQRT2);
        if (gx > 0) relax(i, i + cols - 1, Math.SQRT2);
      }
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i]! * cellSize;
  return d;
}

const LOS_PASS_STEP_M = 0.35;

function cellIdxAt(nav: NavGrid, x: number, z: number): number {
  const gx = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / nav.cellSize)));
  const gz = Math.max(0, Math.min(nav.rows - 1, Math.floor(z / nav.cellSize)));
  return gz * nav.cols + gx;
}

/**
 * Biaya garis lurus A→B (integral biaya sel × panjang), atau Infinity bila menembus rintangan grid
 * atau predikat `isPassableFn` (dicek tiap 0,35 m agar batang pohon kecil tidak terlewat).
 */
export function segmentCost(nav: NavGrid, ax: number, az: number, bx: number, bz: number, isPassableFn: PassableFn | null): number {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-6) return 0;
  const steps = Math.max(1, Math.ceil(dist / LOS_PASS_STEP_M));
  const seg = dist / steps;
  let total = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const idx = cellIdxAt(nav, x, z);
    if (nav.grid[idx] === 0) return Infinity;
    if (isPassableFn && i > 0 && !isPassableFn(x, z)) return Infinity;
    total += nav.cost[idx]! * seg;
  }
  return total;
}

export function hasGridLineOfSight(nav: NavGrid, ax: number, az: number, bx: number, bz: number, isPassableFn: PassableFn | null): boolean {
  return Number.isFinite(segmentCost(nav, ax, az, bx, bz, isPassableFn));
}

/**
 * Penghalusan string-pulling: titik anchor langsung ke titik terjauh yang terlihat, HANYA bila garis
 * lurusnya tidak lebih mahal dari jalur mentah yang digantikannya. Jadi jalan pintas tidak boleh
 * memotong air dangkal / hutan lebat yang sengaja dihindari pencarian berbobot.
 */
export function smoothPathPoints(nav: NavGrid, rawPoints: PointXZ[], isPassableFn: PassableFn | null): PointXZ[] {
  if (rawPoints.length <= 2) return rawPoints;
  const at = (i: number): PointXZ => rawPoints[i]!;
  const cum = new Float64Array(rawPoints.length);
  for (let i = 1; i < rawPoints.length; i++) {
    const c = segmentCost(nav, at(i - 1).x, at(i - 1).z, at(i).x, at(i).z, null);
    cum[i] = cum[i - 1]! + (Number.isFinite(c) ? c : Math.hypot(at(i).x - at(i - 1).x, at(i).z - at(i - 1).z) * 4);
  }
  const out = [at(0)];
  let anchor = 0;
  while (anchor < rawPoints.length - 1) {
    let farthest = anchor + 1;
    for (let probe = rawPoints.length - 1; probe > anchor + 1; probe--) {
      const c = segmentCost(nav, at(anchor).x, at(anchor).z, at(probe).x, at(probe).z, isPassableFn);
      if (c <= cum[probe]! - cum[anchor]! + 0.05 * nav.cellSize) {
        farthest = probe;
        break;
      }
    }
    out.push(at(farthest));
    anchor = farthest;
  }
  return out;
}

export interface ForestPath {
  points: PointXZ[];
  /** false = tujuan di wilayah lain (mis. seberang sungai); `points` berakhir di titik terdekat yang terjangkau. */
  reachable: boolean;
  /** Jarak (m) dari ujung jalur ke tujuan asli (0 bila terjangkau). */
  shortfall: number;
}

/**
 * Pencarian jalur berbobot 8 arah (tanpa memotong sudut rintangan). Biaya langkah = panjang × rata-rata
 * biaya dua sel (waktu × suara dari aturan game), heuristik octile × biaya minimum (tetap admissible).
 * Tujuan di wilayah lain → menuju sel terjangkau paling dekat ke tujuan, bukan garis lurus menembus sungai.
 */
export function findForestPath(nav: NavGrid | null, startX: number, startZ: number, goalX: number, goalZ: number, isPassableFn: PassableFn | null = null): ForestPath {
  if (!nav || !nav.grid) {
    return { points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }], reachable: true, shortfall: 0 };
  }
  const { cols, rows, cellSize, cost, region } = nav;
  const startCell = cellOfWorld(nav, startX, startZ);
  const startIdx = startCell.gz * cols + startCell.gx;
  const startRegion = region[startIdx] ?? 0;
  let goalCell = cellOfWorld(nav, goalX, goalZ);
  let reachable = true;
  let endX = goalX;
  let endZ = goalZ;
  if (startRegion > 0 && region[goalCell.gz * cols + goalCell.gx] !== startRegion) {
    const near = nearestCellInRegion(nav, startRegion, goalX, goalZ);
    if (!near) return { points: [{ x: startX, z: startZ }], reachable: false, shortfall: Math.hypot(goalX - startX, goalZ - startZ) };
    goalCell = near;
    reachable = false;
    endX = (near.gx + 0.5) * cellSize;
    endZ = (near.gz + 0.5) * cellSize;
  }
  const goalIdx = goalCell.gz * cols + goalCell.gx;
  const shortfall = reachable ? 0 : Math.hypot(goalX - endX, goalZ - endZ);

  if (startIdx === goalIdx) {
    return { points: [{ x: startX, z: startZ }, { x: endX, z: endZ }], reachable, shortfall };
  }

  const total = cols * rows;
  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  // Binary min-heap of [f, idx]
  const heapF: number[] = [];
  const heapIdx: number[] = [];
  const swap = (a: number, b: number): void => {
    const f = heapF[a]!;
    heapF[a] = heapF[b]!;
    heapF[b] = f;
    const idx = heapIdx[a]!;
    heapIdx[a] = heapIdx[b]!;
    heapIdx[b] = idx;
  };
  const pushHeap = (f: number, idx: number): void => {
    heapF.push(f);
    heapIdx.push(idx);
    let i = heapF.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p]! <= heapF[i]!) break;
      swap(p, i);
      i = p;
    }
  };
  const popHeap = (): number => {
    const top = heapIdx[0]!;
    const lastF = heapF.pop()!;
    const lastIdx = heapIdx.pop()!;
    if (heapF.length > 0) {
      heapF[0] = lastF;
      heapIdx[0] = lastIdx;
      let i = 0;
      const n = heapF.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && heapF[l]! < heapF[best]!) best = l;
        if (r < n && heapF[r]! < heapF[best]!) best = r;
        if (best === i) break;
        swap(i, best);
        i = best;
      }
    }
    return top;
  };

  const octile = (ax: number, az: number, bx: number, bz: number): number => {
    const dx = Math.abs(ax - bx);
    const dz = Math.abs(az - bz);
    return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * MIN_COST;
  };

  gScore[startIdx] = 0;
  pushHeap(octile(startCell.gx, startCell.gz, goalCell.gx, goalCell.gz), startIdx);

  let found = false;
  while (heapF.length > 0) {
    const cur = popHeap();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cx = cur % cols;
    const cz = (cur / cols) | 0;
    const curG = gScore[cur]!;
    const curCost = cost[cur]!;

    for (const [dx, dz, len] of DIRS) {
      if (!canStep(nav, cx, cz, dx, dz)) continue;
      const nx = cx + dx;
      const nz = cz + dz;
      const nIdx = nz * cols + nx;
      if (closed[nIdx]) continue;
      const ng = curG + len * 0.5 * (curCost + cost[nIdx]!);
      if (ng < gScore[nIdx]!) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        pushHeap(ng + octile(nx, nz, goalCell.gx, goalCell.gz), nIdx);
      }
    }
  }

  if (!found) {
    // Tidak semestinya terjadi (start & goal satu wilayah); jangan pernah memberi garis lurus menembus rintangan.
    return { points: [{ x: startX, z: startZ }], reachable: false, shortfall: Math.hypot(goalX - startX, goalZ - startZ) };
  }

  const raw: PointXZ[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    const cx = cur % cols;
    const cz = (cur / cols) | 0;
    raw.push({ x: (cx + 0.5) * cellSize, z: (cz + 0.5) * cellSize });
    if (cur === startIdx) break;
    cur = parent[cur]!;
  }
  raw.reverse();
  raw[0] = { x: startX, z: startZ };
  raw[raw.length - 1] = { x: endX, z: endZ };

  const smooth = smoothPathPoints(nav, raw, isPassableFn);
  const [a, b, c] = smooth;
  if (a && b && c) {
    const dot = (c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z);
    if (dot < 0 && Math.hypot(b.x - a.x, b.z - a.z) < 5) {
      smooth.splice(1, 1);
    }
  }
  return { points: smooth, reachable, shortfall };
}

/** Arah jalan terdekat ke targetYaw yang langkah 1,1 m-nya bebas rintangan (tanpa predikat: targetYaw). */
export function pickClearWalkYaw(me: PointXZ, bebas: PassableFn | null, targetYaw: number): number {
  if (!bebas) return targetYaw;
  const offsets = [0, 0.4, -0.4, 0.85, -0.85, 1.3, -1.3, 1.8, -1.8];
  for (const off of offsets) {
    const ang = targetYaw + off;
    const nx = me.x + Math.sin(ang) * 1.1;
    const nz = me.z + Math.cos(ang) * 1.1;
    if (bebas(nx, nz)) return ang;
  }
  return targetYaw;
}

/** Titik tiap ≤`stepLen` m di sepanjang polyline, dengan y = tanah + `lift`. */
export function samplePathPoints(pts: readonly PointXZ[], stepLen: number, groundY: (x: number, z: number) => number, lift: number): Array<PointXZ & { y: number }> {
  const sampled: Array<PointXZ & { y: number }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const segDist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(segDist / stepLen));
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      sampled.push({ x, y: groundY(x, z) + lift, z });
    }
  }
  return sampled;
}

/** Posisi vertex (triangle list) pita jalur selebar 0,4 m + penanda belah ketupat di tujuan. */
export function buildWorldPathPositions(pts: readonly PointXZ[], groundY: (x: number, z: number) => number): Float32Array | null {
  const sampled = samplePathPoints(pts, 2.0, groundY, 0.08);
  if (sampled.length < 2) return null;

  const halfW = 0.2;
  const verts: number[] = [];
  for (let i = 0; i < sampled.length - 1; i++) {
    const a = sampled[i]!;
    const b = sampled[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const nx = (-dz / len) * halfW;
    const nz = (dx / len) * halfW;

    const axL = a.x - nx;
    const azL = a.z - nz;
    const axR = a.x + nx;
    const azR = a.z + nz;
    const bxL = b.x - nx;
    const bzL = b.z - nz;
    const bxR = b.x + nx;
    const bzR = b.z + nz;

    verts.push(
      axL, a.y, azL,
      axR, a.y, azR,
      bxR, b.y, bzR,
      axL, a.y, azL,
      bxR, b.y, bzR,
      bxL, b.y, bzL
    );
  }

  // Small ground marker diamond at goal
  const goal = sampled[sampled.length - 1]!;
  const r = 0.65;
  const gy = goal.y + 0.02;
  verts.push(
    goal.x, gy, goal.z - r,
    goal.x + r, gy, goal.z,
    goal.x, gy, goal.z + r,
    goal.x, gy, goal.z - r,
    goal.x, gy, goal.z + r,
    goal.x - r, gy, goal.z
  );

  return new Float32Array(verts);
}
