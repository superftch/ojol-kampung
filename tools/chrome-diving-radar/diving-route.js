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
   * Bangun titik-titik 3D [x, y, z, ...] untuk garis rute di scene Three.js.
   */
  function buildRoutePoints3D(opts) {
    const o = opts || {};
    const pts = [];
    const p = o.playerPos;
    if (!p || typeof p.x !== "number" || typeof p.z !== "number") return [];

    const py = typeof p.y === "number" ? p.y : -Math.max(0.5, p.d || 1);
    pts.push({ x: p.x, y: py, z: p.z });

    const ft = o.fishTarget;
    if (ft && typeof ft.x === "number" && typeof ft.z === "number") {
      const fy = typeof ft.y === "number" ? ft.y : -Math.max(0.5, ft.d || 1);
      pts.push({ x: ft.x, y: fy, z: ft.z });
    }

    const floorFn = typeof o.floorFn === "function" ? o.floorFn : null;
    const shellY = (s) => (floorFn ? floorFn(s.x, s.z) : -Math.max(1, s.d || 1)) + 0.6;

    const st = o.shellTarget;
    if (st && !st.fishOnly && typeof st.x === "number" && typeof st.z === "number") {
      pts.push({ x: st.x, y: shellY(st), z: st.z });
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

  return { dist3, pathDistance, solveTSP, planRoute, buildRoutePoints3D, buildRouteRibbonVertices };
});
