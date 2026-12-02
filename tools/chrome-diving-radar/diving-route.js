// KampungSebelah - Diving Optimal Route Planner (v1.0.0)
// Modul murni (tanpa DOM) untuk menghitung rute kerang paling optimal (Nearest-Neighbor + 2-opt)
// berdasarkan mode yang dipilih:
//   - "langka"        : hanya kerang 300 koin (>= 40m)
//   - "prioritas_300" : semua kerang potensi (100 & 300), tapi semua kerang 300 didahulukan
//   - "potensial"     : semua kerang potensi terdekat (100 & 300 optimal 1 sesi)
//   - "all"           : semua kerang terdekat (termasuk dangkal/kosong)

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.__KS_DIVING_ROUTE = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  function dist3(a, b) {
    const ad = typeof a.d === "number" ? a.d : (typeof a.kedalaman === "number" ? a.kedalaman : 0);
    const bd = typeof b.d === "number" ? b.d : (typeof b.kedalaman === "number" ? b.kedalaman : 0);
    return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0), ad - bd);
  }

  function pathDistance(startPos, tour) {
    if (!tour || tour.length === 0) return 0;
    let total = dist3(startPos, tour[0]);
    for (let i = 0; i < tour.length - 1; i++) {
      total += dist3(tour[i], tour[i + 1]);
    }
    return total;
  }

  function nearestNeighbor(startPos, shells, firstIdx) {
    const n = shells.length;
    const used = new Uint8Array(n);
    const tour = [];
    let cur = startPos;

    if (typeof firstIdx === "number" && firstIdx >= 0 && firstIdx < n) {
      used[firstIdx] = 1;
      tour.push(shells[firstIdx]);
      cur = shells[firstIdx];
    }

    while (tour.length < n) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const d = dist3(cur, shells[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      used[bestIdx] = 1;
      tour.push(shells[bestIdx]);
      cur = shells[bestIdx];
    }
    return tour;
  }

  // Open-ended 2-opt: memperbaiki urutan tur dengan membalik segmen [i..j] jika memperpendek total jarak.
  function twoOpt(startPos, initialTour, maxPasses = 120) {
    const tour = initialTour.slice();
    const n = tour.length;
    if (n <= 2) return tour;

    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let i = 0; i < n - 1; i++) {
        const prev = i === 0 ? startPos : tour[i - 1];
        for (let j = i + 1; j < n; j++) {
          const next = j + 1 < n ? tour[j + 1] : null;
          const before = dist3(prev, tour[i]) + (next ? dist3(tour[j], next) : 0);
          const after = dist3(prev, tour[j]) + (next ? dist3(tour[i], next) : 0);
          if (after < before - 1e-6) {
            let l = i;
            let r = j;
            while (l < r) {
              const tmp = tour[l];
              tour[l] = tour[r];
              tour[r] = tmp;
              l++;
              r--;
            }
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
    return tour;
  }

  function solveTSP(startPos, shells) {
    if (!Array.isArray(shells) || shells.length === 0) {
      return { order: [], totalDist: 0 };
    }
    if (shells.length === 1) {
      return { order: [shells[0]], totalDist: dist3(startPos, shells[0]) };
    }

    // Coba mulai dari beberapa kandidat terdekat ke startPos agar tidak terjebak greedy lokal.
    const ranked = shells
      .map((s, idx) => ({ idx, d: dist3(startPos, s) }))
      .sort((a, b) => a.d - b.d);
    const seeds = ranked.slice(0, Math.min(4, ranked.length)).map((r) => r.idx);

    let bestOrder = null;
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

  /**
   * Hitung rute kerang paling optimal sesuai mode.
   * @param {{ mode: string, startPos: {x:number, z:number, d?:number, kedalaman?:number}, shells: Array }} opts
   * @returns {{ mode: string, order: Array, totalDist: number }}
   */
  function planRoute(opts) {
    const o = opts || {};
    const mode = o.mode || "langka";
    const startPos = o.startPos || { x: 0, z: -26, d: 0.9 };
    const shells = Array.isArray(o.shells) ? o.shells : [];

    if (mode === "langka") {
      const langka = shells.filter((k) => k.kategori === "langka");
      const res = solveTSP(startPos, langka);
      return { mode, order: res.order, totalDist: res.totalDist };
    }

    if (mode === "prioritas_300") {
      const langka = shells.filter((k) => k.kategori === "langka");
      const biasa = shells.filter((k) => k.kategori === "biasa");
      const r1 = solveTSP(startPos, langka);
      const midPos = r1.order.length > 0 ? r1.order[r1.order.length - 1] : startPos;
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

  /**
   * Bangun jalur A* 3D menghindari `batuBesar` dari `start` ke `goal`.
   * Mengembalikan `{ points: [{x, y, z}, ...], reachable: boolean }`.
   */
  function planPath3D(opts) {
    const o = opts || {};
    const start = o.start;
    const goal = o.goal;
    if (!start || !goal || typeof start.x !== "number" || typeof start.z !== "number" ||
        typeof goal.x !== "number" || typeof goal.z !== "number") {
      return { points: [], reachable: false };
    }
    const sy = typeof start.y === "number" ? start.y : -Math.max(0.5, start.d || 1);
    const gy = typeof goal.y === "number" ? goal.y : -Math.max(0.5, goal.d || 1);
    const rocks = Array.isArray(o.rocks) ? o.rocks : [];
    const floorFn = typeof o.floorFn === "function" ? o.floorFn : null;
    const cellSize = typeof o.cellSize === "number" && o.cellSize >= 2 ? o.cellSize : 4;
    const margin = typeof o.margin === "number" ? o.margin : 1.3;
    const playerR = 0.45 + margin;

    const clampSwimY = (x, z, rawY) => {
      let y = Math.min(-0.15, rawY);
      if (floorFn) {
        const fy = floorFn(x, z);
        if (Number.isFinite(fy)) y = Math.max(fy + 0.6, y);
      }
      return y;
    };

    const isBlocked = (x, z, y) => {
      for (let i = 0; i < rocks.length; i++) {
        const b = rocks[i];
        if (!b) continue;
        const dx = x - b.x;
        const dz = z - b.z;
        const limit = (b.r || 1) + playerR;
        if (dx * dx + dz * dz >= limit * limit) continue;
        const dy = y - b.y;
        if (dx * dx + dy * dy + dz * dz < limit * limit) return true;
      }
      return false;
    };

    const hasLos3D = (a, b) => {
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

    const p0 = { x: start.x, y: sy, z: start.z };
    const p1 = { x: goal.x, y: gy, z: goal.z };
    if (rocks.length === 0 || hasLos3D(p0, p1)) {
      return { points: [p0, p1], reachable: true };
    }

    const pad = 44;
    const minX = Math.min(start.x, goal.x) - pad;
    const maxX = Math.max(start.x, goal.x) + pad;
    const minZ = Math.min(start.z, goal.z) - pad;
    const maxZ = Math.max(start.z, goal.z) + pad;
    const cols = Math.max(3, Math.min(120, Math.ceil((maxX - minX) / cellSize)));
    const rows = Math.max(3, Math.min(120, Math.ceil((maxZ - minZ) / cellSize)));
    const effCellX = (maxX - minX) / cols;
    const effCellZ = (maxZ - minZ) / rows;
    const effStep = Math.max(effCellX, effCellZ);

    const total = cols * rows;
    const grid = new Uint8Array(total);
    const totalDistXZ = Math.max(1, Math.hypot(goal.x - start.x, goal.z - start.z));
    for (let gz = 0; gz < rows; gz++) {
      const wz = minZ + (gz + 0.5) * effCellZ;
      for (let gx = 0; gx < cols; gx++) {
        const wx = minX + (gx + 0.5) * effCellX;
        const projT = Math.max(0, Math.min(1, ((wx - start.x) * (goal.x - start.x) + (wz - start.z) * (goal.z - start.z)) / (totalDistXZ * totalDistXZ)));
        const wy = clampSwimY(wx, wz, sy + (gy - sy) * projT);
        grid[gz * cols + gx] = isBlocked(wx, wz, wy) ? 0 : 1;
      }
    }

    const toCell = (x, z) => ({
      gx: Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / effCellX))),
      gz: Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / effCellZ)))
    });
    const nearestOpen = (c) => {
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

    const sCell = nearestOpen(toCell(start.x, start.z));
    const gCell = nearestOpen(toCell(goal.x, goal.z));
    const sIdx = sCell.gz * cols + sCell.gx;
    const gIdx = gCell.gz * cols + gCell.gx;
    if (sIdx === gIdx) return { points: [p0, p1], reachable: true };

    const gScore = new Float32Array(total);
    gScore.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);
    const closed = new Uint8Array(total);
    const heapF = [];
    const heapIdx = [];
    const pushH = (f, idx) => {
      heapF.push(f);
      heapIdx.push(idx);
      let i = heapF.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
        i = p;
      }
    };
    const popH = () => {
      const top = heapIdx[0];
      const lf = heapF.pop();
      const li = heapIdx.pop();
      if (heapF.length > 0) {
        heapF[0] = lf;
        heapIdx[0] = li;
        let i = 0;
        const n = heapF.length;
        while (true) {
          let best = i;
          const l = i * 2 + 1;
          const r = i * 2 + 2;
          if (l < n && heapF[l] < heapF[best]) best = l;
          if (r < n && heapF[r] < heapF[best]) best = r;
          if (best === i) break;
          [heapF[i], heapF[best]] = [heapF[best], heapF[i]];
          [heapIdx[i], heapIdx[best]] = [heapIdx[best], heapIdx[i]];
          i = best;
        }
      }
      return top;
    };
    const octile = (ax, az, bx, bz) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    gScore[sIdx] = 0;
    pushH(octile(sCell.gx, sCell.gz, gCell.gx, gCell.gz), sIdx);
    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];

    let found = false;
    while (heapF.length > 0) {
      const cur = popH();
      if (cur === gIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      const cg = gScore[cur];
      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (closed[nIdx] || grid[nIdx] === 0) continue;
        if (dx !== 0 && dz !== 0 && (grid[cz * cols + nx] === 0 || grid[nz * cols + cx] === 0)) continue;
        const ng = cg + cost;
        if (ng < gScore[nIdx]) {
          gScore[nIdx] = ng;
          parent[nIdx] = cur;
          pushH(ng + octile(nx, nz, gCell.gx, gCell.gz), nIdx);
        }
      }
    }

    if (!found) {
      return { points: [p0, p1], reachable: false };
    }

    const raw = [];
    let cur = gIdx;
    while (cur !== -1) {
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      const wx = minX + (cx + 0.5) * effCellX;
      const wz = minZ + (cz + 0.5) * effCellZ;
      raw.push({ x: wx, y: 0, z: wz });
      if (cur === sIdx) break;
      cur = parent[cur];
    }
    raw.reverse();
    raw[0] = p0;
    raw[raw.length - 1] = p1;
    for (let i = 1; i < raw.length - 1; i++) {
      const t = i / (raw.length - 1);
      raw[i].y = clampSwimY(raw[i].x, raw[i].z, sy + (gy - sy) * t);
    }

    // String-pulling smoothing
    const smooth = [raw[0]];
    let anchor = 0;
    while (anchor < raw.length - 1) {
      let far = anchor + 1;
      for (let probe = raw.length - 1; probe > anchor + 1; probe--) {
        if (hasLos3D(raw[anchor], raw[probe])) {
          far = probe;
          break;
        }
      }
      smooth.push(raw[far]);
      anchor = far;
    }

    if (smooth.length >= 3) {
      const a = smooth[0];
      const b = smooth[1];
      const c = smooth[2];
      const dot = (c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z);
      if (dot < 0 && Math.hypot(b.x - a.x, b.z - a.z) < 6) {
        smooth.splice(1, 1);
      }
    }

    return { points: smooth, reachable: true, cellSize: effStep };
  }

  /**
   * Bangun titik-titik 3D [x, y, z, ...] untuk garis rute di scene Three.js.
   */
  function buildRoutePoints3D(opts) {
    const o = opts || {};
    const pts = [];
    const p = o.playerPos;
    if (!p || typeof p.x !== "number" || typeof p.z !== "number") return [];

    const py = typeof p.y === "number" ? p.y : -Math.max(0.5, p.d || 1);
    const startPt = { x: p.x, y: py, z: p.z };
    pts.push(startPt);

    const floorFn = typeof o.floorFn === "function" ? o.floorFn : null;
    const shellY = (s) => (floorFn ? floorFn(s.x, s.z) : -Math.max(1, s.d || 1)) + 0.6;
    const rocks = Array.isArray(o.rocks) ? o.rocks : null;

    const ft = o.fishTarget;
    const st = o.shellTarget;
    let firstGoal = null;
    if (ft && typeof ft.x === "number" && typeof ft.z === "number") {
      const fy = typeof ft.y === "number" ? ft.y : -Math.max(0.5, ft.d || 1);
      firstGoal = { x: ft.x, y: fy, z: ft.z };
    } else if (st && !st.fishOnly && typeof st.x === "number" && typeof st.z === "number") {
      firstGoal = { x: st.x, y: shellY(st), z: st.z };
    }

    if (firstGoal && rocks && rocks.length > 0) {
      const planned = planPath3D({ start: startPt, goal: firstGoal, rocks, floorFn });
      for (let i = 1; i < planned.points.length; i++) {
        pts.push(planned.points[i]);
      }
      if (ft && st && !st.fishOnly && typeof st.x === "number" && typeof st.z === "number") {
        pts.push({ x: st.x, y: shellY(st), z: st.z });
      }
    } else {
      if (ft && typeof ft.x === "number" && typeof ft.z === "number") {
        const fy = typeof ft.y === "number" ? ft.y : -Math.max(0.5, ft.d || 1);
        pts.push({ x: ft.x, y: fy, z: ft.z });
      }
      if (st && !st.fishOnly && typeof st.x === "number" && typeof st.z === "number") {
        pts.push({ x: st.x, y: shellY(st), z: st.z });
      }
    }

    const rem = Array.isArray(o.remainingShells) ? o.remainingShells : [];
    for (let i = 0; i < rem.length; i++) {
      const s = rem[i];
      if (!s || typeof s.x !== "number" || typeof s.z !== "number") continue;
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
  function buildRouteRibbonVertices(pts, halfWidth, outArr, maxVertices) {
    if (!Array.isArray(pts) || pts.length < 2) return 0;
    const hw = typeof halfWidth === "number" && halfWidth > 0 ? halfWidth : 0.22;
    const maxSeg = maxVertices ? Math.floor(maxVertices / 12) : pts.length - 1;
    const segCount = Math.min(pts.length - 1, maxSeg);
    let idx = 0;

    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const hLen = Math.hypot(dx, dz);
      // Vektor tegak lurus di bidang XZ untuk pita horizontal
      const px = hLen > 1e-4 ? (-dz / hLen) * hw : hw;
      const pz = hLen > 1e-4 ? (dx / hLen) * hw : 0;

      // 1. Pita horizontal (terlihat tebal dari atas/bawah)
      const aLx = a.x - px, aLz = a.z - pz;
      const aRx = a.x + px, aRz = a.z + pz;
      const bLx = b.x - px, bLz = b.z - pz;
      const bRx = b.x + px, bRz = b.z + pz;

      // Tri 1: aL, aR, bR
      outArr[idx++] = aLx; outArr[idx++] = a.y; outArr[idx++] = aLz;
      outArr[idx++] = aRx; outArr[idx++] = a.y; outArr[idx++] = aRz;
      outArr[idx++] = bRx; outArr[idx++] = b.y; outArr[idx++] = bRz;
      // Tri 2: aL, bR, bL
      outArr[idx++] = aLx; outArr[idx++] = a.y; outArr[idx++] = aLz;
      outArr[idx++] = bRx; outArr[idx++] = b.y; outArr[idx++] = bRz;
      outArr[idx++] = bLx; outArr[idx++] = b.y; outArr[idx++] = bLz;

      // 2. Pita vertikal (terlihat tebal dari samping)
      const aTy = a.y + hw, aBy = a.y - hw;
      const bTy = b.y + hw, bBy = b.y - hw;

      // Tri 3: aT, aB, bB
      outArr[idx++] = a.x; outArr[idx++] = aTy; outArr[idx++] = a.z;
      outArr[idx++] = a.x; outArr[idx++] = aBy; outArr[idx++] = a.z;
      outArr[idx++] = b.x; outArr[idx++] = bBy; outArr[idx++] = b.z;
      // Tri 4: aT, bB, bT
      outArr[idx++] = a.x; outArr[idx++] = aTy; outArr[idx++] = a.z;
      outArr[idx++] = b.x; outArr[idx++] = bBy; outArr[idx++] = b.z;
      outArr[idx++] = b.x; outArr[idx++] = bTy; outArr[idx++] = b.z;
    }

    return segCount * 12;
  }

  const LANGKA_SPAWN_WINDOWS = [[7, 14], [15, 22]];
  const BIASA_SPAWN_WINDOWS = [[6, 10], [9, 13], [12, 16], [15, 19], [18, 22]];

  function expectedSpawnedInWindows(windows, wibHour) {
    let sum = 0;
    for (let i = 0; i < windows.length; i++) {
      const [startH, endH] = windows[i];
      if (wibHour >= endH) sum += 1;
      else if (wibHour > startH) sum += (wibHour - startH) / Math.max(1, endH - startH);
    }
    return sum;
  }

  /**
   * Hitung estimasi probabilitas per kerang untuk mutiara langka (300) dan biasa (100)
   * berdasarkan sisa kerang, kuota mutiara, tracker user, dan jadwal jam spawn WIB.
   */
  function computePearlProbabilities(opts) {
    const o = opts || {};
    const langkaAvail = Math.max(0, Number(o.langkaAvailable) || 0);
    const biasaAvail = Math.max(0, Number(o.biasaAvailable) || 0);
    const m = o.mutiara && typeof o.mutiara === "object" ? o.mutiara : null;
    const tr = o.trackerStats && typeof o.trackerStats === "object" ? o.trackerStats : null;
    const nowMs = Number.isFinite(Number(o.nowMs)) ? Number(o.nowMs) : Date.now();
    const wibDate = new Date(nowMs + 7 * 3600 * 1000);
    const wibHour = wibDate.getUTCHours() + wibDate.getUTCMinutes() / 60;

    const serverTotal = m && Number.isFinite(Number(m.perHari)) ? Math.max(0, Number(m.perHari)) : 7;
    const ketemu = m && Number.isFinite(Number(m.ketemu)) ? Math.max(0, Number(m.ketemu)) : 0;
    const serverRemaining = m ? Math.max(0, serverTotal - ketemu) : null;

    const langkaMax = m && Number.isFinite(Number(m.langka?.perHari)) ? Math.max(0, Number(m.langka.perHari)) : 2;
    const biasaMax = Math.max(0, serverTotal - langkaMax);

    const trackerLangkaFound = tr && Number.isFinite(Number(tr.langkaFound)) ? Math.max(0, Number(tr.langkaFound)) : 0;
    const trackerBiasaFound = tr && Number.isFinite(Number(tr.biasaFound)) ? Math.max(0, Number(tr.biasaFound)) : 0;
    const apiLangkaFound = m && Number.isFinite(Number(m.langka?.ketemu)) ? Math.max(0, Number(m.langka.ketemu)) : 0;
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
  function estimateRouteEtaSeconds(opts) {
    const o = opts || {};
    const totalDist = Math.max(0, Number(o.totalDist) || 0);
    const shellCount = Math.max(0, Number(o.shellCount) || 0);
    const swimSpeedMult = Math.max(0.5, Number(o.swimSpeedMult) || 1);
    const teleport = Boolean(o.teleport);
    const avgDepth = Math.max(0, Number(o.avgDepth) || 25);
    const measuredSpeedMps = Number.isFinite(Number(o.measuredSpeedMps)) && Number(o.measuredSpeedMps) > 0.4
      ? Number(o.measuredSpeedMps)
      : null;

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
});
