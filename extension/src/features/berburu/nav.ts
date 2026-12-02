// KampungSebelah - Berburu: navigasi hutan (grid rintangan, A* + penghalusan jalur, sampling jalur
// untuk garis jalan 3D). Modul murni: tanpa DOM, tanpa chrome, tanpa efek samping saat import.
// Predikat "bisa dilewati" disuntikkan (di runtime: inst.bebas milik game).

export const NAV_CELL_SIZE = 2;

export type PassableFn = (x: number, z: number) => unknown;

export interface NavGrid {
  width: number;
  height: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** 1 = bisa dilewati, 0 = rintangan; indeks gz * cols + gx. */
  grid: Uint8Array;
}

export interface PointXZ { x: number; z: number }

export function buildObstacleGrid(width: unknown, height: unknown, cellSize = NAV_CELL_SIZE, isPassableFn: PassableFn = () => true): NavGrid {
  const safeW = Math.max(cellSize, Number(width) || 360);
  const safeH = Math.max(cellSize, Number(height) || 360);
  const cols = Math.max(1, Math.ceil(safeW / cellSize));
  const rows = Math.max(1, Math.ceil(safeH / cellSize));
  const grid = new Uint8Array(cols * rows);
  for (let gz = 0; gz < rows; gz++) {
    const wz = (gz + 0.5) * cellSize;
    for (let gx = 0; gx < cols; gx++) {
      const wx = (gx + 0.5) * cellSize;
      grid[gz * cols + gx] = isPassableFn(wx, wz) ? 1 : 0;
    }
  }
  return { width: safeW, height: safeH, cellSize, cols, rows, grid };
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

export function hasGridLineOfSight(nav: NavGrid, ax: number, az: number, bx: number, bz: number, isPassableFn: PassableFn | null): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const step = Math.max(0.5, nav.cellSize * 0.45);
  const steps = Math.max(1, Math.ceil(dist / step));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const gx = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / nav.cellSize)));
    const gz = Math.max(0, Math.min(nav.rows - 1, Math.floor(z / nav.cellSize)));
    if (nav.grid[gz * nav.cols + gx] === 0) return false;
    if (isPassableFn && !isPassableFn(x, z)) return false;
  }
  return true;
}

export function smoothPathPoints(nav: NavGrid, rawPoints: PointXZ[], isPassableFn: PassableFn | null): PointXZ[] {
  if (rawPoints.length <= 2) return rawPoints;
  const at = (i: number): PointXZ => rawPoints[i]!;
  const out = [at(0)];
  let anchor = 0;
  while (anchor < rawPoints.length - 1) {
    let farthest = anchor + 1;
    for (let probe = rawPoints.length - 1; probe > anchor + 1; probe--) {
      if (hasGridLineOfSight(nav, at(anchor).x, at(anchor).z, at(probe).x, at(probe).z, isPassableFn)) {
        farthest = probe;
        break;
      }
    }
    out.push(at(farthest));
    anchor = farthest;
  }
  return out;
}

export interface ForestPath { points: PointXZ[]; reachable: boolean }

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
];

/** A* 8 arah (tanpa memotong sudut rintangan) lalu dihaluskan dengan cek garis pandang. */
export function findForestPath(nav: NavGrid | null, startX: number, startZ: number, goalX: number, goalZ: number, isPassableFn: PassableFn | null = null): ForestPath {
  if (!nav || !nav.grid) {
    return { points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }], reachable: true };
  }
  const { cols, rows, cellSize, grid } = nav;
  const startCell = findNearestPassableCell(nav, Math.floor(startX / cellSize), Math.floor(startZ / cellSize));
  const goalCell = findNearestPassableCell(nav, Math.floor(goalX / cellSize), Math.floor(goalZ / cellSize));
  const startIdx = startCell.gz * cols + startCell.gx;
  const goalIdx = goalCell.gz * cols + goalCell.gx;

  if (startIdx === goalIdx) {
    return { points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }], reachable: true };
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
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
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

    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const nIdx = nz * cols + nx;
      if (closed[nIdx] || grid[nIdx] === 0) continue;
      if (dx !== 0 && dz !== 0) {
        if (grid[cz * cols + nx] === 0 || grid[nz * cols + cx] === 0) continue;
      }
      const ng = curG + cost;
      if (ng < gScore[nIdx]!) {
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        pushHeap(ng + octile(nx, nz, goalCell.gx, goalCell.gz), nIdx);
      }
    }
  }

  if (!found) {
    return { points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }], reachable: false };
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
  raw[raw.length - 1] = { x: goalX, z: goalZ };

  const smooth = smoothPathPoints(nav, raw, isPassableFn);
  const [a, b, c] = smooth;
  if (a && b && c) {
    const dot = (c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z);
    if (dot < 0 && Math.hypot(b.x - a.x, b.z - a.z) < 5) {
      smooth.splice(1, 1);
    }
  }
  return { points: smooth, reachable: true };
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
