// KampungSebelah - TPU & Pusaka Mbah Rukmi Radar (v1.1.0)
// Fitur: HUD Radar 12 Perabot Rumah Mbah Rukmi, Live Tracker Jam Angker (23.00-03.00 WIB),
// Transparansi Probabilitas Pusaka Server (1:200), Full Auto-Geledah Rute Optimal (Mode Kilat / Jalan)
import { escapeHtml as escapeLogHtml } from "../../shared/html.ts";

const api = (function () {
  console.log("[TpuRadar] Modul TPU & Pusaka Mbah Rukmi Radar v1.1.0 loaded");

  // Definisi 12 Perabot Resmi KampungSebelah di TPU & Rumah Mbah Rukmi
  // Koordinat kotak & center diambil langsung dari modul game tpu-rules (id: 437156)
  // standX & standY: titik berdiri aman dengan jarak <= 1.1m (jarak_geledah resmi game)
  const BENDA_TPU = [
    // --- 7 Perabot di Dalam Rumah Mbah Rukmi ---
    {
      id: "dipan",
      nama: "Dipan kayu",
      luar: false,
      x: 44.3,
      y: 13.15,
      kotak: { x0: 43.75, y0: 12.1, x1: 44.85, y1: 14.2 },
      standX: 45.3,
      standY: 13.15,
      icon: "🛏️"
    },
    {
      id: "lemari",
      nama: "Lemari tua",
      luar: false,
      x: 49.92,
      y: 13.15,
      kotak: { x0: 49.55, y0: 12.4, x1: 50.3, y1: 13.9 },
      standX: 49.0,
      standY: 13.15,
      icon: "🚪"
    },
    {
      id: "peti",
      nama: "Peti kayu",
      luar: false,
      x: 44.35,
      y: 15.75,
      kotak: { x0: 43.8, y0: 15.3, x1: 44.9, y1: 16.2 },
      standX: 45.2,
      standY: 15.75,
      icon: "📦"
    },
    {
      id: "tungku",
      nama: "Tungku dapur",
      luar: false,
      x: 44.52,
      y: 8.8,
      kotak: { x0: 43.75, y0: 8.3, x1: 45.3, y1: 9.3 },
      standX: 45.8,
      standY: 8.8,
      icon: "🔥"
    },
    {
      id: "gentong",
      nama: "Gentong air",
      luar: false,
      x: 49.8,
      y: 8.7,
      kotak: { x0: 49.4, y0: 8.3, x1: 50.2, y1: 9.1 },
      standX: 48.8,
      standY: 8.7,
      icon: "🏺"
    },
    {
      id: "meja",
      nama: "Meja kecil",
      luar: false,
      x: 49.2,
      y: 15.6,
      kotak: { x0: 48.8, y0: 15.32, x1: 49.6, y1: 15.88 },
      standX: 48.2,
      standY: 15.6,
      icon: "🪵"
    },
    {
      id: "bale",
      nama: "Bale bambu",
      luar: false,
      x: 49.0,
      y: 17.25,
      kotak: { x0: 48.05, y0: 16.85, x1: 49.95, y1: 17.65 },
      standX: 47.5,
      standY: 17.25,
      icon: "🛖"
    },
    // --- 5 Benda di Pekarangan Luar Rumah Mbah Rukmi ---
    {
      id: "tong",
      nama: "Tong kayu",
      luar: true,
      x: 44.7,
      y: 7.45,
      kotak: { x0: 44.3, y0: 7.05, x1: 45.1, y1: 7.85 },
      standX: 44.7,
      standY: 6.5,
      icon: "🪣"
    },
    {
      id: "kayu",
      nama: "Kayu bakar",
      luar: true,
      x: 48.55,
      y: 7.47,
      kotak: { x0: 47.5, y0: 7.1, x1: 49.6, y1: 7.85 },
      standX: 48.55,
      standY: 6.5,
      icon: "🪵"
    },
    {
      id: "kandang",
      nama: "Kandang ayam",
      luar: true,
      x: 53.85,
      y: 10.4,
      kotak: { x0: 53.0, y0: 9.8, x1: 54.7, y1: 11.0 },
      standX: 52.3,
      standY: 10.4,
      icon: "🐔"
    },
    {
      id: "lesung",
      nama: "Lesung batu",
      luar: true,
      x: 52.9,
      y: 15.62,
      kotak: { x0: 52.2, y0: 15.3, x1: 53.6, y1: 15.95 },
      standX: 51.5,
      standY: 15.62,
      icon: "🪨"
    },
    {
      id: "sumur",
      nama: "Sumur tua",
      luar: true,
      x: 39.5,
      y: 21.5,
      kotak: { x0: 38.55, y0: 20.55, x1: 40.45, y1: 22.45 },
      standX: 39.5,
      standY: 20.0,
      icon: "🪣"
    }
  ];

  // Hitung jarak ke kotak interaksi benda (mengikuti rumus jarak_geledah game di modul 265409)
  function distanceToBox(px, py, kotak) {
    const dx = Math.max(kotak.x0 - px, 0, px - kotak.x1);
    const dy = Math.max(kotak.y0 - py, 0, py - kotak.y1);
    return Math.hypot(dx, dy);
  }

  // Periksa apakah waktu saat ini masuk Jam Angker (23:00 - 03:00 WIB)
  function checkJamAngker(customDate = null) {
    const now = customDate || new Date();
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    const wib = new Date(utc + 7 * 3600000);
    const hour = wib.getHours();
    const min = wib.getMinutes();
    const isAngker = hour >= 23 || hour < 3;
    const timeStr = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")} WIB`;
    return { isAngker, hour, min, timeStr };
  }

  // Rute optimal penggeledahan (urutkan dari luar pekarangan hingga dalam rumah)
  function getOptimalSearchRoute(unsearchedIds = []) {
    const orderPreference = [
      "sumur", "lesung", "kandang", "tong", "kayu",
      "bale", "meja", "peti", "dipan", "lemari", "tungku", "gentong"
    ];
    return unsearchedIds.sort((a, b) => {
      const idxA = orderPreference.indexOf(a);
      const idxB = orderPreference.indexOf(b);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });
  }

  // Hitung input virtual joystick (sx, sy) relative terhadap kamera (yaw) pemain
  // Game 3D third-person: e.h = yaw - atan2(sx, sy) -> sx = sin(yaw - targetAngle), sy = cos(yaw - targetAngle)
  function calculateStick(targetX, targetY, px, py, playerYaw) {
    const dx = targetX - px;
    const dy = targetY - py;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.1) return { sx: 0, sy: 0, dist };

    const targetAngle = Math.atan2(dx, dy);
    const relAngle = playerYaw - targetAngle;
    const sx = Math.sin(relAngle);
    const sy = Math.cos(relAngle);
    return { sx, sy, dist, targetAngle };
  }

  // --- Deterministic TPU World & A* Pathfinder (exact port of game module 437156) ---
  let cachedTpuWorld = null;
  let cachedTpuNavGrid = null;
  const TPU_NAV_CELL = 0.25;
  const TPU_NAV_MARGIN = 0.32;

  function tpuRoadDist(jalan, bundaran, x, y) {
    let minD = Math.hypot(x - bundaran.x, y - bundaran.y) - bundaran.r;
    for (const seg of jalan) {
      for (let i = 1; i < seg.pts.length; i++) {
        const a = seg.pts[i - 1];
        const b = seg.pts[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)) - seg.lebar / 2;
        if (d < minD) minD = d;
      }
    }
    return minD;
  }

  function buildTpuWorld() {
    if (cachedTpuWorld) return cachedTpuWorld;
    const meterPerPetak = 7;
    const w = 9 * meterPerPetak; // 63
    const h = 22 * meterPerPetak; // 154
    const gx = (-4 - -8 + 0.5) * meterPerPetak; // 31.5

    let seed = 0x128cced;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t ^ (t + Math.imul(t ^ (t >>> 7), 61 | t))) >>> 0;
      return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
    };

    const bundaran = { x: gx, y: 96, r: 5.2 };
    const jalan = [
      { pts: [{ x: gx, y: h + 6 }, { x: gx, y: 36 }], lebar: 2.6 },
      { pts: [{ x: 5, y: 96 }, { x: w - 5, y: 96 }], lebar: 2 },
      { pts: [{ x: 5, y: 52 }, { x: w - 5, y: 52 }], lebar: 2 },
      { pts: [{ x: gx, y: 36 }, { x: 36.5, y: 31 }, { x: 42, y: 26.5 }, { x: 46.2, y: 22 }, { x: 47, y: 18.7 }], lebar: 1.3 },
      { pts: [{ x: gx, y: 36 }, { x: 24, y: 31 }, { x: 16.5, y: 28.5 }], lebar: 1.1 }
    ];

    const rumah = {
      x0: 43.5, y0: 8, x1: 50.5, y1: 16.5,
      teras: 18.7,
      pintu: { x0: 46.4, x1: 47.6 },
      sekat: { y: 11.4, x0: 48.1, x1: 49.3 }
    };
    const sumur = { x: 39.5, y: 21.5, r: 0.95 };
    const pos = { x0: 38, y0: 146.2, x1: 42.6, y1: 150.2 };
    const cungkup = [
      { x0: 10.2, y0: 115.9, x1: 13.8, y1: 120.1 },
      { x0: 49.2, y0: 71.9, x1: 52.8, y1: 76.1 }
    ];
    const pohon = [
      { x: gx, y: 96, jenis: "beringin", r: 1.7 },
      { x: 13, y: 24, jenis: "beringin", r: 1.5 },
      { x: 55.5, y: 28, jenis: "randu", r: 0.7 },
      { x: 57.5, y: 6, jenis: "bambu", r: 1.5 },
      { x: 59, y: 20.5, jenis: "bambu", r: 1.3 },
      { x: 38, y: 5.5, jenis: "bambu", r: 1.4 },
      { x: 5.5, y: 70, jenis: "randu", r: 0.6 }
    ];

    const blockedArea = (x, y, pad) =>
      (x > 34.5 && y < 33) ||
      Math.hypot(x - sumur.x, y - sumur.y) < sumur.r + pad ||
      [pos, ...cungkup].some(b => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad) ||
      (Math.abs(x - gx) < 5.5 && y > h - 9);

    for (const ay of [43, 61, 74, 86, 106, 119, 132, 145]) {
      for (const ex of [7.5, 20.5, 42.5, 55.5]) {
        if (rand() < 0.3) continue;
        const tx = ex + (rand() - 0.5) * 4;
        const ty = ay + (rand() - 0.5) * 4;
        if (blockedArea(tx, ty, 2.5) || tpuRoadDist(jalan, bundaran, tx, ty) < 1.6) continue;
        if (!pohon.some(p => Math.hypot(p.x - tx, p.y - ty) < 7)) {
          pohon.push({ x: tx, y: ty, jenis: "kamboja", r: 0.35 });
        }
      }
    }

    const makam = [];
    for (let ay = 5; ay < h - 4; ay += 3.9) {
      for (let ex = 3.6; ex < w - 3; ex += 2.4) {
        const isOld = ay < 48;
        const n = rand();
        const i = rand();
        const rx = (rand() - 0.5) * (isOld ? 0.7 : 0.35);
        const ry = (rand() - 0.5) * (isOld ? 0.8 : 0.4);
        rand(); // rot
        const o = rand();
        if (n < (isOld ? 0.26 : 0.13)) continue;
        const mx = ex + rx;
        const my = ay + ry;
        if (
          blockedArea(mx, my, 1.6) ||
          tpuRoadDist(jalan, bundaran, mx, my) < 1.45 ||
          pohon.some(p => Math.hypot(p.x - mx, p.y - my) < p.r + (p.jenis === "beringin" ? 3.2 : 1.5))
        ) continue;
        // s = 0.92 + 0.16 * o
        makam.push({ x: mx, y: my, s: 0.92 + 0.16 * o });
      }
    }

    const kisi = new Map();
    const cellIdx = (v) => Math.floor(v / 4);
    const addBox = (box) => {
      for (let cx = cellIdx(box.x0 - 0.5); cx <= cellIdx(box.x1 + 0.5); cx++) {
        for (let cy = cellIdx(box.y0 - 0.5); cy <= cellIdx(box.y1 + 0.5); cy++) {
          const key = `${cx},${cy}`;
          const arr = kisi.get(key) || [];
          arr.push(box);
          kisi.set(key, arr);
        }
      }
    };

    for (const m of makam) {
      addBox({ x0: m.x - 0.5 * m.s, x1: m.x + 0.5 * m.s, y0: m.y - 1.02 * m.s, y1: m.y + 1.02 * m.s });
    }
    for (const b of [pos, ...cungkup]) {
      addBox({ x0: b.x0 + 0.9, x1: b.x1 - 0.9, y0: b.y0 + 0.9, y1: b.y1 - 0.9 });
    }
    // House walls & sekat partition
    const houseWalls = [
      { x0: rumah.x0 - 0.12, x1: rumah.x0 + 0.12, y0: rumah.y0, y1: rumah.y1 },
      { x0: rumah.x1 - 0.12, x1: rumah.x1 + 0.12, y0: rumah.y0, y1: rumah.y1 },
      { x0: rumah.x0, x1: rumah.x1, y0: rumah.y0 - 0.12, y1: rumah.y0 + 0.12 },
      { x0: rumah.x0, x1: rumah.pintu.x0, y0: rumah.y1 - 0.12, y1: rumah.y1 + 0.12 },
      { x0: rumah.pintu.x1, x1: rumah.x1, y0: rumah.y1 - 0.12, y1: rumah.y1 + 0.12 },
      { x0: rumah.x0, x1: rumah.sekat.x0, y0: rumah.sekat.y - 0.12, y1: rumah.sekat.y + 0.12 },
      { x0: rumah.sekat.x1, x1: rumah.x1, y0: rumah.sekat.y - 0.12, y1: rumah.sekat.y + 0.12 },
      // Terrace walls
      { x0: rumah.x0 - 0.12, x1: rumah.x0 + 0.12, y0: rumah.y1, y1: rumah.teras },
      { x0: rumah.x1 - 0.12, x1: rumah.x1 + 0.12, y0: rumah.y1, y1: rumah.teras },
      { x0: rumah.x0, x1: rumah.pintu.x0 - 0.25, y0: rumah.teras - 0.12, y1: rumah.teras + 0.12 },
      { x0: rumah.pintu.x1 + 0.25, x1: rumah.x1, y0: rumah.teras - 0.12, y1: rumah.teras + 0.12 }
    ];
    for (const wall of houseWalls) addBox(wall);
    for (const b of BENDA_TPU) {
      if (b.id !== "sumur") addBox(b.kotak);
    }

    const bulat = [...pohon.map(p => ({ x: p.x, y: p.y, r: p.r })), sumur];
    cachedTpuWorld = { w, h, gerbang: { x: gx, y: h, lebar: 3.4 }, kisi, bulat };
    return cachedTpuWorld;
  }

  function isTpuPassable(world, x, y, margin = 0.3) {
    const w = world || buildTpuWorld();
    const g = w.gerbang;
    if (y > w.h - 0.7) {
      if (Math.abs(x - g.x) > g.lebar / 2 - margin || y > w.h + 5.5) return false;
    } else if (x < 0.7 || x > w.w - 0.7 || y < 0.7) {
      return false;
    }
    for (const c of w.bulat) {
      if (Math.hypot(x - c.x, y - c.y) < c.r + margin) return false;
    }
    const list = w.kisi.get(`${Math.floor(x / 4)},${Math.floor(y / 4)}`);
    if (list) {
      for (const a of list) {
        if (x > a.x0 - margin && x < a.x1 + margin && y > a.y0 - margin && y < a.y1 + margin) {
          return false;
        }
      }
    }
    return true;
  }

  function ensureTpuNavGrid(world = buildTpuWorld()) {
    if (cachedTpuNavGrid) return cachedTpuNavGrid;
    const cols = Math.ceil(world.w / TPU_NAV_CELL);
    const rows = Math.ceil((world.h + 6) / TPU_NAV_CELL);
    const grid = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const wy = (r + 0.5) * TPU_NAV_CELL;
      for (let c = 0; c < cols; c++) {
        const wx = (c + 0.5) * TPU_NAV_CELL;
        grid[r * cols + c] = isTpuPassable(world, wx, wy, TPU_NAV_MARGIN) ? 0 : 1;
      }
    }
    cachedTpuNavGrid = { cols, rows, cellSize: TPU_NAV_CELL, grid, world };
    return cachedTpuNavGrid;
  }

  function hasTpuLineOfSight(world, ax, ay, bx, by, margin = TPU_NAV_MARGIN) {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(2, Math.ceil(dist / 0.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!isTpuPassable(world, ax + (bx - ax) * t, ay + (by - ay) * t, margin)) {
        return false;
      }
    }
    return true;
  }

  function findNearestPassableTpuCell(nav, cx, cz, maxRadius = 8) {
    const { cols, rows, grid } = nav;
    const clampC = Math.max(0, Math.min(cols - 1, cx));
    const clampR = Math.max(0, Math.min(rows - 1, cz));
    if (grid[clampR * cols + clampC] === 0) return { c: clampC, r: clampR };
    for (let rad = 1; rad <= maxRadius; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const nc = clampC + dc;
          const nr = clampR + dr;
          if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && grid[nr * cols + nc] === 0) {
            return { c: nc, r: nr };
          }
        }
      }
    }
    return null;
  }

  function findTpuPath(startX, startY, goalX, goalY, world = buildTpuWorld()) {
    if (hasTpuLineOfSight(world, startX, startY, goalX, goalY, TPU_NAV_MARGIN)) {
      return { points: [{ x: startX, y: startY }, { x: goalX, y: goalY }], reachable: true };
    }

    const nav = ensureTpuNavGrid(world);
    const { cols, rows, cellSize, grid } = nav;
    const sCell = findNearestPassableTpuCell(nav, Math.floor(startX / cellSize), Math.floor(startY / cellSize));
    const gCell = findNearestPassableTpuCell(nav, Math.floor(goalX / cellSize), Math.floor(goalY / cellSize));
    if (!sCell || !gCell) {
      return { points: [{ x: startX, y: startY }, { x: goalX, y: goalY }], reachable: false };
    }

    const startIdx = sCell.r * cols + sCell.c;
    const goalIdx = gCell.r * cols + gCell.c;
    const total = cols * rows;
    const gScore = new Float32Array(total).fill(Infinity);
    const parent = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    gScore[startIdx] = 0;

    // Binary min-heap [f, idx]
    const heap = [];
    const pushHeap = (f, idx) => {
      heap.push([f, idx]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        const tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    };
    const popHeap = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const n = heap.length;
        while (true) {
          let best = i;
          const l = 2 * i + 1;
          const r = 2 * i + 2;
          if (l < n && heap[l][0] < heap[best][0]) best = l;
          if (r < n && heap[r][0] < heap[best][0]) best = r;
          if (best === i) break;
          const tmp = heap[i];
          heap[i] = heap[best];
          heap[best] = tmp;
          i = best;
        }
      }
      return top;
    };

    const hEst = (c, r) => Math.hypot(c - gCell.c, r - gCell.r);
    pushHeap(hEst(sCell.c, sCell.r), startIdx);

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];

    let found = false;
    while (heap.length > 0) {
      const [, cur] = popHeap();
      if (cur === goalIdx) {
        found = true;
        break;
      }
      if (closed[cur]) continue;
      closed[cur] = 1;

      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      for (const [dc, dr, cost] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nIdx = nr * cols + nc;
        if (closed[nIdx] || grid[nIdx] !== 0) continue;
        // Prevent diagonal corner cutting
        if (dc !== 0 && dr !== 0) {
          if (grid[cr * cols + nc] !== 0 || grid[nr * cols + cc] !== 0) continue;
        }
        const tentG = gScore[cur] + cost;
        if (tentG < gScore[nIdx]) {
          gScore[nIdx] = tentG;
          parent[nIdx] = cur;
          pushHeap(tentG + hEst(nc, nr), nIdx);
        }
      }
    }

    if (!found) {
      return { points: [{ x: startX, y: startY }, { x: goalX, y: goalY }], reachable: false };
    }

    const raw = [];
    let cur = goalIdx;
    while (cur !== -1) {
      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      raw.push({ x: (cc + 0.5) * cellSize, y: (cr + 0.5) * cellSize });
      cur = parent[cur];
    }
    raw.reverse();
    raw[0] = { x: startX, y: startY };
    raw[raw.length - 1] = { x: goalX, y: goalY };

    // Line-of-sight path smoothing (string pulling)
    const smooth = [raw[0]];
    let anchor = 0;
    while (anchor < raw.length - 1) {
      let far = raw.length - 1;
      while (far > anchor + 1) {
        if (hasTpuLineOfSight(world, raw[anchor].x, raw[anchor].y, raw[far].x, raw[far].y, TPU_NAV_MARGIN)) {
          break;
        }
        far--;
      }
      smooth.push(raw[far]);
      anchor = far;
    }

    return { points: smooth, reachable: true };
  }

  let activeTpuPath = null;

  // Waypoint navigator TPU berbasis A* pathfinder (hindari nisan, pohon, tembok, & sekat rumah)
  function getNextWaypoint(px, py, target) {
    const goalX = target.standX;
    const goalY = target.standY;

    const needRecompute =
      !activeTpuPath ||
      Math.hypot(goalX - activeTpuPath.goalX, goalY - activeTpuPath.goalY) > 0.5 ||
      activeTpuPath.idx >= activeTpuPath.points.length ||
      Math.hypot(
        activeTpuPath.points[activeTpuPath.idx].x - px,
        activeTpuPath.points[activeTpuPath.idx].y - py
      ) > 10;

    if (needRecompute) {
      const res = findTpuPath(px, py, goalX, goalY);
      activeTpuPath = {
        points: res.points,
        idx: res.points.length > 1 ? 1 : 0,
        goalX,
        goalY,
        reachable: res.reachable
      };
    }

    while (activeTpuPath.idx < activeTpuPath.points.length - 1) {
      const wp = activeTpuPath.points[activeTpuPath.idx];
      const nextWp = activeTpuPath.points[activeTpuPath.idx + 1];
      const distWp = Math.hypot(wp.x - px, wp.y - py);
      const passed =
        (nextWp.x - wp.x) * (px - wp.x) + (nextWp.y - wp.y) * (py - wp.y) > 0 &&
        distWp < 2.2;
      if (distWp < 0.7 || passed) {
        activeTpuPath.idx++;
      } else {
        break;
      }
    }

    return activeTpuPath.points[Math.min(activeTpuPath.idx, activeTpuPath.points.length - 1)];
  }

  // Status & State
  const tpuState = {
    active: false,
    autoGeledah: false,
    mode: "kilat", // "kilat" (teleport instant ke target) atau "jalan" (navigasi waypoint)
    playerX: 0,
    playerY: 0,
    playerYaw: 0,
    sudahDigeledah: new Set(),
    currentTargetId: null,
    phase: "IDLE", // IDLE, NAVIGATING, SEARCHING, DONE
    lastActionTime: 0,
    stuckCheckTime: 0,
    lastPos: { x: 0, y: 0 },
    pusakaDitemukan: null,
    logs: []
  };

  // Helper Logging ke HUD
  function addLog(msg) {
    const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
    tpuState.logs.unshift(`[${time}] ${msg}`);
    if (tpuState.logs.length > 8) tpuState.logs.pop();
    renderLogs();
  }

  // Dispatch Stick Navigation ke 3D Controller
  function sendStick(turn, forward) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("ks_tpu_set_stick", {
        detail: { turn, forward }
      }));
    }
  }

  function stopNavigation() {
    activeTpuPath = null;
    sendStick(0, 0);
  }

  // Dispatch Teleport ke 3D Controller
  function teleportTo(x, y, h = null) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("ks_tpu_teleport", {
        detail: { x, y, h }
      }));
    }
  }

  // Listener data posisi live dari game-bridge/page.js
  

  // UI / HUD Controller
  let tpuHudContainer = null;

  function initTpuHud() {
    if (tpuHudContainer || typeof document === "undefined") return;

    tpuHudContainer = document.createElement("div");
    tpuHudContainer.id = "ks-tpu-hud-panel";
    tpuHudContainer.className = "ks-hud";
    tpuHudContainer.role = "region";
    tpuHudContainer.setAttribute("aria-labelledby", "ks-tpu-title");
    tpuHudContainer.style.cssText = "position:fixed;--hud-top:min(75px,18dvh);top:var(--hud-top);left:var(--hud-gutter,20px);width:350px;z-index:999999;display:none;";

    // Restore saved position from localStorage
    try {
      const saved = localStorage.getItem("ks_tpu_hud_pos");
      if (saved) {
        const { left, top } = JSON.parse(saved);
        if (typeof left === "number" && typeof top === "number") {
          tpuHudContainer.style.left = `${Math.max(10, Math.min(window.innerWidth - 340, left))}px`;
          tpuHudContainer.style.top = `${Math.max(10, Math.min(window.innerHeight - 200, top))}px`;
        }
      }
      const savedMode = localStorage.getItem("ks_tpu_mode");
      if (savedMode === "jalan" || savedMode === "kilat") {
        tpuState.mode = savedMode;
      }
    } catch (e) {}

    // Rancang DOM struktur SEKALI SAJA (Anti-InnerHTML Wipeout saat Click)
    tpuHudContainer.innerHTML = `
      <header id="ks-tpu-drag-handle" class="ks-hud__header">
        <div class="ks-hud__heading">
          <h2 id="ks-tpu-title" class="ks-hud__title">Radar TPU</h2>
          <span id="ks-tpu-jam-badge" class="ks-hud__badge">Menunggu jam server</span>
        </div>
        <button id="ks-tpu-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-tpu-body" aria-expanded="true"></button>
      </header>
      <div id="ks-tpu-body" class="ks-hud__body ks-hud__stack">
        <div class="ks-hud__stats">
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">Jam server</span>
            <span id="ks-tpu-waktu-server" class="ks-hud__stat-value">--:-- WIB</span>
          </div>
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">Sisa benda</span>
            <span id="ks-tpu-sisa-benda" class="ks-hud__stat-value">12 / 12 Benda</span>
          </div>
        </div>

        <div class="ks-hud__status" role="status">
          <div id="ks-tpu-terdekat-nama">📍 Terdekat: -</div>
          <div class="ks-hud__row ks-hud__meta">
            <span><b id="ks-tpu-terdekat-jarak">-</b> <span id="ks-tpu-siap-geledah" style="color:var(--hud-success);display:none;">· siap geledah</span></span>
            <span id="ks-tpu-terdekat-status">Belum Diperiksa</span>
          </div>
        </div>

        <div class="ks-hud__actions" style="grid-template-columns:1fr 1fr;">
          <button type="button" id="ks-btn-auto-geledah" class="ks-hud__primary">▶ Geledah 12 Benda</button>
          <button type="button" id="ks-btn-mode-tpu" title="Kilat: pindah instan. Jalan: navigasi alami.">⚡ Kilat</button>
          <button type="button" id="ks-btn-reset-tpu" title="Reset daftar periksa 12 benda">🔄 Reset</button>
        </div>

        <div id="ks-tpu-grid-benda" class="ks-tpu-grid" aria-label="Checklist perabot">
          ${BENDA_TPU.map(b => `
            <div id="ks-item-${b.id}" class="ks-tpu-item">
              <span>${b.icon} ${b.nama}</span>
              <span id="ks-check-${b.id}" aria-hidden="true">○</span>
            </div>
          `).join("")}
        </div>

        <div id="ks-tpu-log-list" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite">
          <span>Belum ada aktivitas</span>
        </div>
      </div>
    `;

    // Pasang Event Tombol SEKALI SAJA
    const btnAuto = tpuHudContainer.querySelector("#ks-btn-auto-geledah");
    if (btnAuto) {
      btnAuto.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        tpuState.autoGeledah = !tpuState.autoGeledah;
        if (tpuState.autoGeledah) {
          tpuState.phase = "IDLE";
          tpuState.currentTargetId = null;
          tpuState.stuckCheckTime = Date.now();
          tpuState.lastPos = { x: tpuState.playerX, y: tpuState.playerY };
          addLog(`▶ Auto-geledah dimulai (Mode: ${tpuState.mode.toUpperCase()})`);
        } else {
          stopNavigation();
          addLog("⏹ Auto-geledah dihentikan manual");
        }
        updateTpuHud();
      };
    }

    const btnMode = tpuHudContainer.querySelector("#ks-btn-mode-tpu");
    if (btnMode) {
      btnMode.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        tpuState.mode = tpuState.mode === "kilat" ? "jalan" : "kilat";
        try {
          localStorage.setItem("ks_tpu_mode", tpuState.mode);
        } catch (err) {}
        addLog(`Switched mode ke: ${tpuState.mode === "kilat" ? "⚡ KILAT (Instant Warp)" : "🚶 JALAN (Navigasi Alami)"}`);
        updateTpuHud();
      };
    }

    const btnReset = tpuHudContainer.querySelector("#ks-btn-reset-tpu");
    if (btnReset) {
      btnReset.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        tpuState.sudahDigeledah.clear();
        tpuState.currentTargetId = null;
        tpuState.phase = "IDLE";
        addLog("🔄 Status 12 benda di-reset");
        updateTpuHud();
      };
    }

    const body = tpuHudContainer.querySelector("#ks-tpu-body");
    const toggle = tpuHudContainer.querySelector("#ks-tpu-min");
    toggle.onclick = () => {
      body.hidden = !body.hidden;
      toggle.ariaExpanded = String(!body.hidden);
    };

    // Make Draggable
    setupDraggable(tpuHudContainer, "ks_tpu_hud_pos");

    document.body.appendChild(tpuHudContainer);
    updateTpuHud();
  }

  function setupDraggable(el, storageKey) {
    if (typeof window === "undefined") return;
    let isDragging = false;
    let startX = 0, startY = 0, initialLeft = 0, initialTop = 0;

    el.querySelector("#ks-tpu-drag-handle").addEventListener("mousedown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = el.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let newLeft = initialLeft + dx;
      let newTop = initialTop + dy;
      newLeft = Math.max(10, Math.min(window.innerWidth - el.offsetWidth - 10, newLeft));
      newTop = Math.max(10, Math.min(window.innerHeight - el.offsetHeight - 10, newTop));
      el.style.left = `${newLeft}px`;
      el.style.top = `${newTop}px`;
    });

    window.addEventListener("mouseup", () => {
      if (isDragging) {
        isDragging = false;
        try {
          const rect = el.getBoundingClientRect();
          localStorage.setItem(storageKey, JSON.stringify({ left: rect.left, top: rect.top }));
        } catch (e) {}
      }
    });
  }

  function renderLogs() {
    if (!tpuHudContainer) return;
    const logList = tpuHudContainer.querySelector("#ks-tpu-log-list");
    if (logList) {
      if (tpuState.logs.length === 0) {
        logList.innerHTML = "<span>Belum ada aktivitas</span>";
      } else {
        logList.innerHTML = tpuState.logs.map(l => `<div>${escapeLogHtml(l)}</div>`).join("");
      }
    }
  }

  // Update elemen secara presisi tanpa mengganti innerHTML container
  // Log memuat teks dari server (nama toko, pesan error): selalu di-escape sebelum masuk innerHTML.
  function updateTpuHud() {
    if (!tpuHudContainer || typeof document === "undefined") return;

    const inTpu = !!document.querySelector('[data-testid="jelajah-tpu"]') || !!document.querySelector('[data-testid="tpu-panel"]');
    if (!inTpu) {
      if (tpuHudContainer.style.display !== "none") tpuHudContainer.style.display = "none";
      return;
    }
    if (tpuHudContainer.style.display !== "block") tpuHudContainer.style.display = "block";

    const jam = checkJamAngker();
    const px = tpuState.playerX;
    const py = tpuState.playerY;

    // 1. Update Jam Badge
    const jamBadge = tpuHudContainer.querySelector("#ks-tpu-jam-badge");
    if (jamBadge) {
      jamBadge.dataset.live = String(jam.isAngker);
      jamBadge.textContent = jam.isAngker ? "Jam angker" : "Di luar jam";
    }

    // 2. Update Waktu Server & Sisa
    const waktuEl = tpuHudContainer.querySelector("#ks-tpu-waktu-server");
    if (waktuEl) waktuEl.textContent = jam.timeStr;

    const sisaCount = BENDA_TPU.length - tpuState.sudahDigeledah.size;
    const sisaEl = tpuHudContainer.querySelector("#ks-tpu-sisa-benda");
    if (sisaEl) sisaEl.textContent = `${sisaCount} / 12 Benda`;

    // 3. Update Tombol Auto & Mode
    const btnAuto = tpuHudContainer.querySelector("#ks-btn-auto-geledah");
    if (btnAuto) {
      btnAuto.dataset.action = tpuState.autoGeledah ? "stop" : "";
      btnAuto.textContent = tpuState.autoGeledah ? "⏹ Berhenti" : "▶ Geledah 12 Benda";
    }

    const btnMode = tpuHudContainer.querySelector("#ks-btn-mode-tpu");
    if (btnMode) {
      btnMode.textContent = tpuState.mode === "kilat" ? "⚡ Kilat" : "🚶 Jalan";
    }

    // 4. Hitung Benda Terdekat
    const bendaWithDist = BENDA_TPU.map(b => {
      const dist = distanceToBox(px, py, b.kotak);
      const sudah = tpuState.sudahDigeledah.has(b.id);
      return { ...b, dist: Math.round(dist * 10) / 10, sudah };
    }).sort((a, b) => a.dist - b.dist);

    const terdekat = bendaWithDist[0] || null;

    const terdekatNama = tpuHudContainer.querySelector("#ks-tpu-terdekat-nama");
    if (terdekatNama) {
      terdekatNama.textContent = `📍 Terdekat: ${terdekat ? `${terdekat.icon} ${terdekat.nama}` : "-"}`;
    }

    const terdekatJarak = tpuHudContainer.querySelector("#ks-tpu-terdekat-jarak");
    if (terdekatJarak) {
      terdekatJarak.textContent = terdekat ? `${terdekat.dist}m` : "-";
    }

    const siapGeledah = tpuHudContainer.querySelector("#ks-tpu-siap-geledah");
    if (siapGeledah) {
      siapGeledah.style.display = (terdekat && terdekat.dist <= 1.1) ? "inline" : "none";
    }

    const terdekatStatus = tpuHudContainer.querySelector("#ks-tpu-terdekat-status");
    if (terdekatStatus) {
      if (terdekat && terdekat.sudah) {
        terdekatStatus.style.color = "var(--hud-success)";
        terdekatStatus.textContent = "Sudah Diperiksa";
      } else {
        terdekatStatus.style.color = "var(--hud-warning)";
        terdekatStatus.textContent = "Belum Diperiksa";
      }
    }

    // 5. Update Grid Checklist 12 Benda
    for (const b of BENDA_TPU) {
      const itemEl = tpuHudContainer.querySelector(`#ks-item-${b.id}`);
      const checkEl = tpuHudContainer.querySelector(`#ks-check-${b.id}`);
      if (!itemEl || !checkEl) continue;

      const sudah = tpuState.sudahDigeledah.has(b.id);
      const isTarget = tpuState.currentTargetId === b.id;

      itemEl.dataset.state = isTarget ? "target" : sudah ? "done" : "";
      checkEl.textContent = sudah ? "✓" : "○";
    }
  }

  // Engine Auto-Geledah Loop (dijalankan di browser)
  

  function startRuntime() {
  if (typeof window !== "undefined") {
    window.addEventListener("ks_tpu_data_update", (e) => {
      const d = e.detail || {};
      if (typeof d.x === "number" && typeof d.y === "number") {
        tpuState.playerX = d.x;
        tpuState.playerY = d.y;
        tpuState.playerYaw = typeof d.yaw === "number" ? d.yaw : 0;
        updateTpuHud();
      }
    });
  }

  if (typeof window !== "undefined") {
    setInterval(() => {
      // Sync apakah TPU sedang terbuka
      const jelajahEl = document.querySelector('[data-testid="jelajah-tpu"]') || document.querySelector('[data-testid="tpu-panel"]');
      if (!jelajahEl) {
        if (tpuState.autoGeledah) {
          tpuState.autoGeledah = false;
          stopNavigation();
        }
        updateTpuHud();
        return;
      }

      // Deteksi jika benda saat ini sudah digeledah menurut tanda game
      const sudahEl = document.querySelector('[data-testid="tpu-sudah"]');
      if (sudahEl && tpuState.currentTargetId) {
        tpuState.sudahDigeledah.add(tpuState.currentTargetId);
      }

      // Periksa jika hasil geledah sedang terbuka ([data-testid="tpu-hasil-cari"])
      const hasilModal = document.querySelector('[data-testid="tpu-hasil-cari"]');
      if (hasilModal) {
        const tutupBtn = document.querySelector('[data-testid="tpu-hasil-tutup"]');
        if (tutupBtn) {
          const temuanText = hasilModal.innerText || "";
          if (temuanText.includes("Kamu menemukan")) {
            addLog("🎉 PUSAKA DITEMUKAN! Pusaka masuk tas!");
          } else {
            addLog("Hasil geledah selesai: Kosong");
          }
          if (tpuState.currentTargetId) {
            tpuState.sudahDigeledah.add(tpuState.currentTargetId);
          }
          tutupBtn.click();
          tpuState.phase = "IDLE";
          tpuState.currentTargetId = null;
          tpuState.lastActionTime = Date.now();
          updateTpuHud();
          return;
        }
      }

      // Jika sedang dalam modal menggeledah (progress bar 5 detik)
      const menggeledahModal = document.querySelector('[data-testid="tpu-menggeledah"]');
      if (menggeledahModal) {
        stopNavigation();
        tpuState.phase = "SEARCHING";
        return;
      }

      if (!tpuState.autoGeledah) {
        updateTpuHud();
        return;
      }

      // State Machine Auto-Geledah
      const now = Date.now();
      if (now - tpuState.lastActionTime < 150) return;

      const px = tpuState.playerX;
      const py = tpuState.playerY;

      // 1. Fase IDLE: Pilih target perabot berikutnya
      if (tpuState.phase === "IDLE") {
        const sisa = BENDA_TPU.filter(b => !tpuState.sudahDigeledah.has(b.id)).map(b => b.id);
        if (sisa.length === 0) {
          tpuState.autoGeledah = false;
          tpuState.phase = "DONE";
          stopNavigation();
          addLog("🏆 SEMUA 12 BENDA SELESAI DIGELEDAH!");
          updateTpuHud();
          return;
        }

        const sortedRoute = getOptimalSearchRoute(sisa);
        tpuState.currentTargetId = sortedRoute[0];
        const targetBenda = BENDA_TPU.find(b => b.id === tpuState.currentTargetId);
        addLog(`🎯 Target berikutnya: ${targetBenda.icon} ${targetBenda.nama}`);
        tpuState.phase = "NAVIGATING";
        tpuState.lastActionTime = now;
        tpuState.stuckCheckTime = now;
        tpuState.lastPos = { x: px, y: py };
        updateTpuHud();
        return;
      }

      // 2. Fase NAVIGATING: Menuju target
      if (tpuState.phase === "NAVIGATING") {
        const target = BENDA_TPU.find(b => b.id === tpuState.currentTargetId);
        if (!target) {
          tpuState.phase = "IDLE";
          return;
        }

        const dist = distanceToBox(px, py, target.kotak);
        const btnGeledah = document.querySelector('[data-testid="tpu-geledah-btn"]');

        // Jika sudah di samping benda atau tombol Geledah sudah muncul
        if (dist <= 1.15 || (btnGeledah && !btnGeledah.disabled)) {
          stopNavigation();
          tpuState.phase = "SEARCHING";

          if (btnGeledah && !btnGeledah.disabled) {
            addLog(`🔍 Tiba di ${target.nama}. Memulai geledah...`);
            btnGeledah.click();
          } else {
            addLog(`📍 Tiba di ${target.nama}. Menunggu tombol geledah...`);
          }
          tpuState.lastActionTime = now;
          updateTpuHud();
          return;
        }

        // Eksekusi Perpindahan ke Target
        if (tpuState.mode === "kilat") {
          // Mode Kilat (Instant Warp): Langsung teleport ke koordinat interaksi benda
          teleportTo(target.standX, target.standY);
          tpuState.lastActionTime = now;
        } else {
          // Mode Jalan (Navigasi Alami A* Pathfinder)
          const nextWp = getNextWaypoint(px, py, target);
          const stick = calculateStick(nextWp.x, nextWp.y, px, py, tpuState.playerYaw);
          sendStick(stick.sx, stick.sy);

          // Proteksi Anti-Stuck: jika diam > 1.5s hitung ulang rute A*, > 3.5s auto-nudge
          const movedDist = Math.hypot(px - tpuState.lastPos.x, py - tpuState.lastPos.y);
          if (movedDist < 0.15) {
            const stuckMs = now - tpuState.stuckCheckTime;
            if (stuckMs > 3500) {
              addLog(`⚠️ Terhalang rintangan, auto-nudge ke samping ${target.nama}...`);
              activeTpuPath = null;
              teleportTo(target.standX, target.standY);
              tpuState.stuckCheckTime = now;
            } else if (stuckMs > 1500 && activeTpuPath) {
              activeTpuPath = null;
            }
          } else {
            tpuState.lastPos = { x: px, y: py };
            tpuState.stuckCheckTime = now;
          }
        }
      }
    }, 100);

    // Inisialisasi saat DOM siap
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initTpuHud);
    } else {
      initTpuHud();
    }

    // Watcher untuk mendeteksi kapan modal TPU dibuka
    // Game mengubah DOM ratusan kali per detik; gabungkan pembaruan HUD maksimal sekali per 100ms.
    let hudUpdateTimer = 0;
    const observer = new MutationObserver((mutations) => {
      if (hudUpdateTimer) return;
      // Rendering the HUD also changes the DOM. Only react to changes outside the HUD.
      if (!mutations.some(({ target }) => !tpuHudContainer?.contains(target))) return;
      hudUpdateTimer = setTimeout(() => {
        hudUpdateTimer = 0;
        updateTpuHud();
      }, 100);
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }
  }

  return {
    startRuntime,
    BENDA_TPU,
    distanceToBox,
    checkJamAngker,
    getOptimalSearchRoute,
    calculateStick,
    getNextWaypoint,
    buildTpuWorld,
    isTpuPassable,
    hasTpuLineOfSight,
    findTpuPath,
    teleportTo,
    sendStick,
    stopNavigation,
    tpuState
  };
})();


/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start() {
  api.startRuntime();
}

export default api;
