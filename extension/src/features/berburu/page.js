// KampungSebelah Berburu Radar & Sniper - Main World Injector (v2.4.0)
// Mengaitkan langsung ke instance 3D Hutan Berburu (class A) untuk radar satwa, LOS pohon, & kalkulator balistik.

export function start() {
  // Dimuat di semua halaman game (SPA); loop & snapshot idle di luar /berburu.
  console.log("[BerburuInject] Main world injector initializing...");

  const SENAPAN = {
    laju: 270,
    redam_m: 135,
    nol_m: 25,
    gravitasi: 9.81,
    angin: 0.9,
    jangkau_m: 160
  };

  function stepBullet(p, dt, wind) {
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    const drag = Math.exp((-speed * dt) / SENAPAN.redam_m);
    const vx2 = p.vx * drag + (wind.x || 0) * SENAPAN.angin * dt;
    const vy2 = p.vy * drag - SENAPAN.gravitasi * dt;
    const vz2 = p.vz * drag + (wind.z || 0) * SENAPAN.angin * dt;
    const x2 = p.x + ((p.vx + vx2) * 0.5) * dt;
    const y2 = p.y + ((p.vy + vy2) * 0.5) * dt;
    const z2 = p.z + ((p.vz + vz2) * 0.5) * dt;
    return {
      x: x2,
      y: y2,
      z: z2,
      vx: vx2,
      vy: vy2,
      vz: vz2,
      t: p.t + dt,
      jarak: p.jarak + Math.hypot(x2 - p.x, y2 - p.y, z2 - p.z)
    };
  }

  let cachedZeroOffset = null;
  function getZeroOffset() {
    if (cachedZeroOffset !== null) return cachedZeroOffset;
    let p = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: SENAPAN.laju, t: 0, jarak: 0 };
    const dt = 1 / 480;
    while (p.z < SENAPAN.nol_m && p.t < 3) {
      const next = stepBullet(p, dt, { x: 0, z: 0 });
      if (next.z >= SENAPAN.nol_m) {
        const frac = (SENAPAN.nol_m - p.z) / (next.z - p.z);
        const drop = -(p.y + (next.y - p.y) * frac);
        cachedZeroOffset = Math.atan2(drop, SENAPAN.nol_m);
        return cachedZeroOffset;
      }
      p = next;
    }
    cachedZeroOffset = Math.atan2(-p.y, SENAPAN.nol_m);
    return cachedZeroOffset;
  }

  function simulateToHorizDist(camPos, yaw, launchPitch, targetHorizDist, wind) {
    const cosP = Math.cos(launchPitch);
    let p = {
      x: camPos.x,
      y: camPos.y,
      z: camPos.z,
      vx: Math.sin(yaw) * cosP * SENAPAN.laju,
      vy: Math.sin(launchPitch) * SENAPAN.laju,
      vz: Math.cos(yaw) * cosP * SENAPAN.laju,
      t: 0,
      jarak: 0
    };
    const dt = 1 / 300;
    while (p.t < 2.5 && p.jarak <= SENAPAN.jangkau_m) {
      const next = stepBullet(p, dt, wind);
      const hDistPrev = Math.hypot(p.x - camPos.x, p.z - camPos.z);
      const hDistNext = Math.hypot(next.x - camPos.x, next.z - camPos.z);
      if (hDistNext >= targetHorizDist) {
        const denom = Math.max(1e-6, hDistNext - hDistPrev);
        const frac = (targetHorizDist - hDistPrev) / denom;
        const ix = p.x + (next.x - p.x) * frac;
        const iy = p.y + (next.y - p.y) * frac;
        const iz = p.z + (next.z - p.z) * frac;
        const ivx = p.vx + (next.vx - p.vx) * frac;
        const ivy = p.vy + (next.vy - p.vy) * frac;
        const ivz = p.vz + (next.vz - p.vz) * frac;
        const energy = (ivx * ivx + ivy * ivy + ivz * ivz) / (SENAPAN.laju * SENAPAN.laju);
        return { x: ix, y: iy, z: iz, energy };
      }
      p = next;
    }
    return { x: p.x, y: p.y, z: p.z, energy: 0 };
  }

  function solveBallisticAim(camPos, targetPos, wind) {
    const dx = targetPos.x - camPos.x;
    const dy = targetPos.y - camPos.y;
    const dz = targetPos.z - camPos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 0.2) {
      return { yaw: 0, pitch: 0, energy: 1, horizDist };
    }
    const zero = getZeroOffset();
    let yaw = Math.atan2(dx, dz);
    let pitch = Math.atan2(dy, horizDist) - zero;
    let energy = 1;

    for (let iter = 0; iter < 5; iter++) {
      const sim = simulateToHorizDist(camPos, yaw, pitch + zero, horizDist, wind);
      energy = sim.energy;
      const simYaw = Math.atan2(sim.x - camPos.x, sim.z - camPos.z);
      const yawErr = Math.atan2(Math.sin(yaw - simYaw), Math.cos(yaw - simYaw));
      const targetYaw = Math.atan2(dx, dz);
      yaw = targetYaw + yawErr;
      const yErr = targetPos.y - sim.y;
      pitch += Math.atan2(yErr, horizDist);
    }

    return { yaw, pitch, energy, horizDist };
  }

  function isValidBerburuInstance(inst) {
    return Boolean(
      inst &&
      Array.isArray(inst.satwa) &&
      typeof inst.tembak === "function" &&
      typeof inst.keadaan === "function" &&
      inst.me &&
      inst.cam &&
      (!inst.renderer?.domElement || inst.renderer.domElement.isConnected)
    );
  }

  function scanBerburuFiber() {
    if (isValidBerburuInstance(window.__KS_BERBURU_INSTANCE)) return window.__KS_BERBURU_INSTANCE;
    window.__KS_BERBURU_INSTANCE = null;

    try {
      const candidates = [
        document.querySelector('[data-testid="berburu-canvas"]'),
        document.querySelector('[data-testid="berburu"]'),
        document.querySelector("canvas")
      ];
      for (const el of candidates) {
        if (!el) continue;
        const key = Object.keys(el).find(
          (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")
        );
        if (!key) continue;

        let fiber = el[key];
        let depth = 0;
        while (fiber && depth++ < 45) {
          let hook = fiber.memoizedState;
          while (hook) {
            const s = hook.memoizedState;
            if (s && s.current && isValidBerburuInstance(s.current)) {
              window.__KS_BERBURU_INSTANCE = s.current;
              console.log("[BerburuInject] Hooked Berburu 3D instance via React Fiber!");
              return s.current;
            }
            hook = hook.next;
          }
          fiber = fiber.return;
        }
      }
    } catch (e) {
      console.warn("[BerburuInject] Fiber scan error:", e);
    }
    return null;
  }

  // Fallback prototype hook (if property is assigned directly)
  try {
    const desc = Object.getOwnPropertyDescriptor(Object.prototype, "satwa");
    if (!desc) {
      Object.defineProperty(Object.prototype, "satwa", {
        configurable: true,
        enumerable: false,
        get() {
          return this.__ks_satwa_val;
        },
        set(val) {
          this.__ks_satwa_val = val;
          if (isValidBerburuInstance(this)) {
            window.__KS_BERBURU_INSTANCE = this;
          }
        }
      });
    }
  } catch (e) {
    console.warn("[BerburuInject] Failed to hook satwa:", e);
  }

  function getWorldPos(obj) {
    if (!obj || typeof obj.getWorldPosition !== "function") return null;
    try {
      const Ctor = obj.position && obj.position.constructor;
      const v = Ctor ? new Ctor() : { x: 0, y: 0, z: 0, set() {} };
      obj.getWorldPosition(v);
      return { x: v.x, y: v.y, z: v.z };
    } catch {
      return null;
    }
  }

  function makeVecLike(camPos, x, y, z) {
    if (camPos && typeof camPos.clone === "function") {
      const v = camPos.clone();
      v.set(x, y, z);
      return v;
    }
    return { x, y, z };
  }

  function buildSnapshot() {
    const inst = scanBerburuFiber();
    if (!inst || !inst.me || !Array.isArray(inst.satwa)) {
      return { ready: false };
    }
    ensureObstacleGrid(inst);
    let state = null;
    try {
      state = inst.keadaan();
    } catch {
      return { ready: false };
    }
    const camPos = inst.cam && inst.cam.position
      ? { x: inst.cam.position.x, y: inst.cam.position.y, z: inst.cam.position.z }
      : { x: inst.me.x, y: inst.me.y + inst.me.mata, z: inst.me.z };
    const wind = (inst.L && inst.L.angin) ? {
      x: inst.L.angin.x || 0,
      z: inst.L.angin.z || 0,
      arah: inst.L.angin.arah || 0,
      laju: inst.L.angin.laju || 0
    } : { x: 0, z: 0, arah: 0, laju: 0 };

    let camYaw = inst.yaw || 0;
    let camPitch = inst.pitch || 0;
    if (inst.cam && typeof inst.cam.getWorldDirection === "function" && inst.cam.position) {
      try {
        const Ctor = inst.cam.position.constructor;
        const dir = new Ctor();
        inst.cam.getWorldDirection(dir);
        camYaw = Math.atan2(dir.x, dir.z);
        camPitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
      } catch {}
    }

    const animals = [];
    for (const s of inst.satwa) {
      if (!s || s.keadaan === "diambil" || s.keadaan === "sembunyi") continue;
      const dx = s.x - inst.me.x;
      const dz = s.z - inst.me.z;
      const dist = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz);
      const relAngle = Math.atan2(Math.sin(bearing - inst.yaw), Math.cos(bearing - inst.yaw));

      let headPos = null;
      let chestPos = null;
      if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
        s.obj.updateMatrixWorld(true);
      }
      if (s.m) {
        headPos = getWorldPos(s.m.kepala);
        chestPos = getWorldPos(s.m.dada);
      }
      if (!headPos) {
        headPos = { x: s.x, y: (s.y || 0) + (s.a?.tinggi || 0.4), z: s.z };
      }
      if (!chestPos) {
        chestPos = { x: s.x, y: (s.y || 0) + (s.a?.tinggi || 0.4) * 0.7, z: s.z };
      }

      let los = true;
      if (s.keadaan !== "mati" && typeof inst.potongBatang === "function" && inst.cam?.position) {
        try {
          const p0 = inst.cam.position;
          const p1 = makeVecLike(p0, headPos.x, headPos.y, headPos.z);
          los = inst.potongBatang(p0, p1) == null;
          if (los && dist > 15) {
            const perpX = Math.cos(bearing) * 0.12;
            const perpZ = -Math.sin(bearing) * 0.12;
            const p1L = makeVecLike(p0, headPos.x + perpX, headPos.y, headPos.z + perpZ);
            const p1R = makeVecLike(p0, headPos.x - perpX, headPos.y, headPos.z - perpZ);
            if (inst.potongBatang(p0, p1L) != null || inst.potongBatang(p0, p1R) != null) {
              los = false;
            }
          }
        } catch {
          los = true;
        }
      }

      const speed = s.laju || 0;
      const flightTime = dist / SENAPAN.laju;
      const leadHeadPos = (speed > 0.1 && typeof s.hadap === "number")
        ? {
            x: headPos.x + Math.sin(s.hadap) * speed * flightTime,
            y: headPos.y,
            z: headPos.z + Math.cos(s.hadap) * speed * flightTime
          }
        : headPos;
      const aimHead = solveBallisticAim(camPos, leadHeadPos, wind);
      const yawDiff = Math.atan2(Math.sin(aimHead.yaw - camYaw), Math.cos(aimHead.yaw - camYaw));
      const pitchDiff = aimHead.pitch - camPitch;
      const aimErr = Math.hypot(yawDiff * Math.cos(camPitch), pitchDiff);

      animals.push({
        i: s.i,
        jenis: s.jenis,
        nama: s.a?.nama || s.jenis,
        x: Math.round(s.x * 100) / 100,
        y: Math.round((s.y || 0) * 100) / 100,
        z: Math.round(s.z * 100) / 100,
        dist: Math.round(dist * 10) / 10,
        bearing,
        relAngle,
        keadaan: s.keadaan,
        waspada: s.waspada || 0,
        laju: Math.round(speed * 100) / 100,
        hidup: s.keadaan !== "mati",
        sekarat: s.tunda != null && s.tunda > 0,
        seruduk: !!s.a?.seruduk,
        energiKepala: s.a?.energi_kepala || 0.3,
        energiSampai: Math.round(aimHead.energy * 100) / 100,
        aimErr: Math.round(aimErr * 10000) / 10000,
        los,
        headPos,
        chestPos
      });
    }

    return {
      ready: true,
      hutan: inst.H ? { id: inst.H.id, nama: inst.H.nama, luas_m: inst.H.luas_m, masuk: inst.H.masuk } : null,
      me: {
        x: Math.round(inst.me.x * 100) / 100,
        y: Math.round(inst.me.y * 100) / 100,
        z: Math.round(inst.me.z * 100) / 100,
        v: inst.me.v || 0,
        yaw: inst.yaw,
        pitch: inst.pitch,
        aimLockedId: aimLockState ? aimLockState.satwaId : null
      },
      camPos,
      wind,
      state,
      animals
    };
  }

  let autoWalkTarget = null;
  let walkInterval = null;
  let cachedNavGrid = null;
  let activeWalkPath = null;

  const NAV_CELL_SIZE = 2;

  function buildObstacleGrid(width, height, cellSize = NAV_CELL_SIZE, isPassableFn = () => true) {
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

  function ensureObstacleGrid(inst) {
    if (!inst?.H?.luas_m || typeof inst.bebas !== "function") return null;
    const hutanId = inst.H.id || `${inst.H.luas_m.w}x${inst.H.luas_m.h}`;
    if (cachedNavGrid && cachedNavGrid.hutanId === hutanId) return cachedNavGrid;
    const built = buildObstacleGrid(inst.H.luas_m.w, inst.H.luas_m.h, NAV_CELL_SIZE, (x, z) => inst.bebas(x, z));
    cachedNavGrid = { hutanId, ...built };
    return cachedNavGrid;
  }

  function findNearestPassableCell(nav, cx, cz, maxRadius = 6) {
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

  function hasGridLineOfSight(nav, ax, az, bx, bz, isPassableFn) {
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

  function smoothPathPoints(nav, rawPoints, isPassableFn) {
    if (rawPoints.length <= 2) return rawPoints;
    const out = [rawPoints[0]];
    let anchor = 0;
    while (anchor < rawPoints.length - 1) {
      let farthest = anchor + 1;
      for (let probe = rawPoints.length - 1; probe > anchor + 1; probe--) {
        if (hasGridLineOfSight(nav, rawPoints[anchor].x, rawPoints[anchor].z, rawPoints[probe].x, rawPoints[probe].z, isPassableFn)) {
          farthest = probe;
          break;
        }
      }
      out.push(rawPoints[farthest]);
      anchor = farthest;
    }
    return out;
  }

  function findForestPath(nav, startX, startZ, goalX, goalZ, isPassableFn = null) {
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
    const heapF = [];
    const heapIdx = [];
    const pushHeap = (f, idx) => {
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
    const popHeap = () => {
      const top = heapIdx[0];
      const lastF = heapF.pop();
      const lastIdx = heapIdx.pop();
      if (heapF.length > 0) {
        heapF[0] = lastF;
        heapIdx[0] = lastIdx;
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

    gScore[startIdx] = 0;
    pushHeap(octile(startCell.gx, startCell.gz, goalCell.gx, goalCell.gz), startIdx);

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
    ];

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
      const curG = gScore[cur];

      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (closed[nIdx] || grid[nIdx] === 0) continue;
        if (dx !== 0 && dz !== 0) {
          if (grid[cz * cols + nx] === 0 || grid[nz * cols + cx] === 0) continue;
        }
        const ng = curG + cost;
        if (ng < gScore[nIdx]) {
          gScore[nIdx] = ng;
          parent[nIdx] = cur;
          pushHeap(ng + octile(nx, nz, goalCell.gx, goalCell.gz), nIdx);
        }
      }
    }

    if (!found) {
      return { points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }], reachable: false };
    }

    const raw = [];
    let cur = goalIdx;
    while (cur !== -1) {
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      raw.push({ x: (cx + 0.5) * cellSize, z: (cz + 0.5) * cellSize });
      if (cur === startIdx) break;
      cur = parent[cur];
    }
    raw.reverse();
    raw[0] = { x: startX, z: startZ };
    raw[raw.length - 1] = { x: goalX, z: goalZ };

    const smooth = smoothPathPoints(nav, raw, isPassableFn);
    if (smooth.length >= 3) {
      const a = smooth[0];
      const b = smooth[1];
      const c = smooth[2];
      const dot = (c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z);
      if (dot < 0 && Math.hypot(b.x - a.x, b.z - a.z) < 5) {
        smooth.splice(1, 1);
      }
    }
    return { points: smooth, reachable: true };
  }

  function stopWalk() {
    autoWalkTarget = null;
    activeWalkPath = null;
    if (walkInterval) {
      clearInterval(walkInterval);
      walkInterval = null;
    }
    const inst = window.__KS_BERBURU_INSTANCE;
    if (inst && inst.input) {
      inst.input.sx = 0;
      inst.input.sy = 0;
    }
    if (inst && typeof inst.setLari === "function") {
      inst.setLari(false);
    }
  }

  function pickClearWalkYaw(cur, targetYaw) {
    if (typeof cur.bebas !== "function") return targetYaw;
    const offsets = [0, 0.4, -0.4, 0.85, -0.85, 1.3, -1.3, 1.8, -1.8];
    for (const off of offsets) {
      const ang = targetYaw + off;
      const nx = cur.me.x + Math.sin(ang) * 1.1;
      const nz = cur.me.z + Math.cos(ang) * 1.1;
      if (cur.bebas(nx, nz)) return ang;
    }
    return targetYaw;
  }

  function refreshWalkPath(inst, targetX, targetZ) {
    const nav = ensureObstacleGrid(inst);
    const passFn = typeof inst.bebas === "function" ? (x, z) => inst.bebas(x, z) : null;
    const res = findForestPath(nav, inst.me.x, inst.me.z, targetX, targetZ, passFn);
    activeWalkPath = {
      points: res.points,
      idx: 1,
      goalX: targetX,
      goalZ: targetZ,
      reachable: res.reachable,
      computedAt: Date.now()
    };
  }

  function startWalk(targetX, targetZ, stopRadius = 2.0, crouch = false, run = false) {
    const inst = window.__KS_BERBURU_INSTANCE;
    if (!inst) return;
    autoWalkTarget = { x: targetX, z: targetZ, stopRadius, crouch, run };
    let offPath = false;
    if (activeWalkPath && Array.isArray(activeWalkPath.points) && activeWalkPath.points.length >= 2) {
      const wpCur = activeWalkPath.points[Math.min(activeWalkPath.idx, activeWalkPath.points.length - 1)];
      if (Math.hypot(wpCur.x - inst.me.x, wpCur.z - inst.me.z) > 12 && (Date.now() - activeWalkPath.computedAt > 2500)) {
        offPath = true;
      }
    }
    const needRecompute =
      !activeWalkPath ||
      Math.hypot(targetX - activeWalkPath.goalX, targetZ - activeWalkPath.goalZ) > 3.5 ||
      offPath;
    if (needRecompute) {
      refreshWalkPath(inst, targetX, targetZ);
    }
    if (typeof inst.setBidik === "function" && inst.mauBidik) {
      inst.setBidik(false);
    }
    if (typeof inst.setJongkok === "function" && inst.jongkok !== !!crouch) {
      inst.setJongkok(!!crouch);
    }
    if (typeof inst.setLari === "function") {
      inst.setLari(!!run && !crouch);
    }
    if (walkInterval) return;

    walkInterval = setInterval(() => {
      const cur = window.__KS_BERBURU_INSTANCE;
      if (!cur || !autoWalkTarget || cur.kunci || cur.jatuh > 0) {
        stopWalk();
        return;
      }
      const dxGoal = autoWalkTarget.x - cur.me.x;
      const dzGoal = autoWalkTarget.z - cur.me.z;
      const distGoal = Math.hypot(dxGoal, dzGoal);
      if (distGoal <= autoWalkTarget.stopRadius) {
        stopWalk();
        return;
      }

      let steerX = autoWalkTarget.x;
      let steerZ = autoWalkTarget.z;
      if (activeWalkPath && Array.isArray(activeWalkPath.points) && activeWalkPath.points.length >= 2) {
        while (activeWalkPath.idx < activeWalkPath.points.length - 1) {
          const wpCur = activeWalkPath.points[activeWalkPath.idx];
          const wpNext = activeWalkPath.points[activeWalkPath.idx + 1];
          const distWp = Math.hypot(wpCur.x - cur.me.x, wpCur.z - cur.me.z);
          const passed =
            (wpNext.x - wpCur.x) * (cur.me.x - wpCur.x) + (wpNext.z - wpCur.z) * (cur.me.z - wpCur.z) > 0 &&
            distWp < 6;
          if (distWp < 2.2 || passed) {
            activeWalkPath.idx++;
          } else {
            break;
          }
        }
        const wp = activeWalkPath.points[Math.min(activeWalkPath.idx, activeWalkPath.points.length - 1)];
        steerX = wp.x;
        steerZ = wp.z;
      }

      const desiredYaw = Math.atan2(steerX - cur.me.x, steerZ - cur.me.z);
      cur.yaw = pickClearWalkYaw(cur, desiredYaw);
      cur.pitch = 0;
      if (cur.input) {
        cur.input.sx = 0;
        cur.input.sy = 1;
      }
    }, 50);
  }

  function aimAt(satwaId, zona = "kepala", openScope = true, holdBreath = true) {
    const inst = window.__KS_BERBURU_INSTANCE;
    if (!inst || !Array.isArray(inst.satwa)) return false;
    const s = inst.satwa.find(item => item.i === satwaId);
    if (!s) return false;

    if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
      s.obj.updateMatrixWorld(true);
    }
    const targetObj = zona === "dada" ? s.m?.dada : s.m?.kepala;
    const targetPos = getWorldPos(targetObj) || {
      x: s.x,
      y: (s.y || 0) + (s.a?.tinggi || 0.4) * (zona === "dada" ? 0.7 : 1.0),
      z: s.z
    };

    // Lead moving target slightly based on bullet travel time
    const dist = Math.hypot(targetPos.x - inst.me.x, targetPos.z - inst.me.z);
    const flightTime = dist / SENAPAN.laju;
    const speed = s.laju || 0;
    if (speed > 0.1 && typeof s.hadap === "number") {
      targetPos.x += Math.sin(s.hadap) * speed * flightTime;
      targetPos.z += Math.cos(s.hadap) * speed * flightTime;
    }

    const camPos = inst.cam?.position
      ? { x: inst.cam.position.x, y: inst.cam.position.y, z: inst.cam.position.z }
      : { x: inst.me.x, y: inst.me.y + inst.me.mata, z: inst.me.z };
    const wind = (inst.L && inst.L.angin) ? inst.L.angin : { x: 0, z: 0 };

    const sol = solveBallisticAim(camPos, targetPos, wind);

    // Compensate for scope sway & recoil between inst.yaw/pitch and actual camera direction
    let swayYaw = 0;
    let swayPitch = 0;
    if (inst.cam && typeof inst.cam.getWorldDirection === "function") {
      try {
        const Ctor = inst.cam.position.constructor;
        const dir = new Ctor();
        inst.cam.getWorldDirection(dir);
        const camYaw = Math.atan2(dir.x, dir.z);
        const camPitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
        swayYaw = Math.atan2(Math.sin(camYaw - inst.yaw), Math.cos(camYaw - inst.yaw));
        swayPitch = camPitch - inst.pitch;
      } catch {}
    }

    inst.yaw = sol.yaw - swayYaw;
    inst.pitch = sol.pitch - swayPitch;
    if (openScope && typeof inst.setBidik === "function" && !inst.mauBidik) {
      inst.setBidik(true);
    }
    if (typeof inst.setTahan === "function") {
      if (inst.senapan?.mengokang) {
        if (inst.tahan) inst.setTahan(false);
      } else if (holdBreath && inst.bidik > 0.93) {
        inst.setTahan(true);
      }
    }
    return true;
  }

  let aimLockState = null;
  function startAimLock(satwaId, zona = "kepala", openScope = true, holdBreath = true) {
    aimLockState = { satwaId, zona, openScope, holdBreath };
  }
  function stopAimLock() {
    aimLockState = null;
  }

  // --- Wallhack: 2D ESP Overlay + 3D Chams (both default OFF) ---
  const wallhackState = {
    esp2d: false,
    chams3d: false,
    filter: "babi"
  };

  function matchesWallhackFilter(s, filterMode) {
    if (!s || s.keadaan === "diambil" || s.keadaan === "sembunyi") return false;
    if (s.keadaan === "mati") return true; // Always show corpses to loot
    if (filterMode === "all") return true;
    if (filterMode === "high-roi") return s.jenis === "celeng" || s.jenis === "babi-hutan" || s.jenis === "ayam-hutan";
    if (filterMode === "celeng") return s.jenis === "celeng";
    if (filterMode === "babi") return s.jenis === "babi-hutan";
    if (filterMode === "ayam") return s.jenis === "ayam-hutan";
    if (filterMode === "hama") return s.jenis === "tupai-kelapa" || s.jenis === "tikus-sawah";
    return true;
  }

  function projectWorldToScreen(inst, worldPos, width, height) {
    if (!inst?.cam || !worldPos || !inst.cam.position) return null;
    try {
      const Ctor = inst.cam.position.constructor;
      const v = new Ctor(worldPos.x, worldPos.y, worldPos.z);
      if (typeof v.project !== "function") return null;

      // Check if point is in front of camera
      if (typeof inst.cam.getWorldDirection === "function") {
        const dir = new Ctor();
        inst.cam.getWorldDirection(dir);
        const dx = worldPos.x - inst.cam.position.x;
        const dy = worldPos.y - inst.cam.position.y;
        const dz = worldPos.z - inst.cam.position.z;
        if (dx * dir.x + dy * dir.y + dz * dir.z <= 0.1) return null;
      }

      v.project(inst.cam);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z) || v.z > 1) {
        return null;
      }
      return {
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height
      };
    } catch {
      return null;
    }
  }

  function ensureEspCanvas(targetCanvas) {
    let overlay = document.getElementById("ks-berburu-esp-overlay");
    if (!overlay) {
      overlay = document.createElement("canvas");
      overlay.id = "ks-berburu-esp-overlay";
      overlay.style.cssText = [
        "position:fixed",
        "pointer-events:none",
        "z-index:2147483639",
        "display:none"
      ].join(";");
      document.body.appendChild(overlay);
    }
    if (!targetCanvas) {
      overlay.style.display = "none";
      return null;
    }
    const rect = targetCanvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      overlay.style.display = "none";
      return null;
    }
    overlay.style.display = "block";
    overlay.style.left = `${rect.left}px`;
    overlay.style.top = `${rect.top}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
    return { overlay, w, h };
  }

  function hideEspCanvas() {
    const overlay = document.getElementById("ks-berburu-esp-overlay");
    if (overlay) {
      const ctx = overlay.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.display = "none";
    }
  }

  function getGroundY(inst, x, z) {
    if (inst?.L && typeof inst.L.tinggi === "function") {
      try {
        const y = inst.L.tinggi(x, z);
        if (Number.isFinite(y)) return y;
      } catch {}
    }
    return Number.isFinite(inst?.me?.y) ? inst.me.y : 0;
  }

  function renderWalkPath3D(inst, ctx, w, h) {
    if (!activeWalkPath || !Array.isArray(activeWalkPath.points) || activeWalkPath.points.length < 2) return;
    const pts = [
      { x: inst.me.x, z: inst.me.z },
      ...activeWalkPath.points.slice(Math.min(activeWalkPath.idx, activeWalkPath.points.length - 1))
    ];
    if (pts.length < 2) return;

    const sampled = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segDist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segDist / 2.5));
      for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
        const t = s / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        sampled.push({ x, y: getGroundY(inst, x, z) + 0.18, z });
      }
    }

    const projected = sampled.map((p) => projectWorldToScreen(inst, p, w, h));
    const isRun = !!autoWalkTarget?.run;
    const strokeColor = isRun ? "#4ade80" : "#38bdf8";

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const drawPolyline = (color, width, dashed) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [8, 6] : []);
      ctx.beginPath();
      let penDown = false;
      for (const p of projected) {
        if (!p) {
          penDown = false;
          continue;
        }
        if (!penDown) {
          ctx.moveTo(p.x, p.y);
          penDown = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
    };

    drawPolyline("rgba(6, 17, 26, 0.78)", 5.5, false);
    drawPolyline(strokeColor, 2.5, true);
    ctx.setLineDash([]);

    // Draw turn waypoints
    for (let i = 1; i < pts.length - 1; i++) {
      const wp = pts[i];
      const p = projectWorldToScreen(inst, { x: wp.x, y: getGroundY(inst, wp.x, wp.z) + 0.2, z: wp.z }, w, h);
      if (!p) continue;
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw destination ring
    const goal = pts[pts.length - 1];
    const pGoal = projectWorldToScreen(inst, { x: goal.x, y: getGroundY(inst, goal.x, goal.z) + 0.2, z: goal.z }, w, h);
    if (pGoal) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pGoal.x, pGoal.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  let worldPathMesh = null;
  let worldPathCtors = null;
  let lastWorldPathKey = "";

  function findWorldPathConstructors(inst) {
    if (worldPathCtors) return worldPathCtors;
    if (!inst?.scene || typeof inst.scene.traverse !== "function") return null;
    let MeshCtor = null;
    let GeoCtor = null;
    let AttrCtor = null;
    let basicMat = null;
    let anyMat = null;

    inst.scene.traverse((obj) => {
      if (!obj || !obj.isMesh || !obj.geometry || !obj.material) return;
      if (!MeshCtor) MeshCtor = obj.constructor;
      const posAttr = obj.geometry.attributes?.position;
      if (posAttr && posAttr.array instanceof Float32Array) {
        if (!GeoCtor && obj.geometry.type === "BufferGeometry") {
          GeoCtor = obj.geometry.constructor;
        }
        if (!AttrCtor) AttrCtor = posAttr.constructor;
      }
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && typeof mat.clone === "function") {
        if ((mat.isMeshBasicMaterial || mat.type === "MeshBasicMaterial") && !basicMat) {
          basicMat = mat;
        }
        if (!anyMat) anyMat = mat;
      }
    });

    const baseMat = basicMat || anyMat;
    if (!MeshCtor || !GeoCtor || !AttrCtor || !baseMat) return null;
    worldPathCtors = { MeshCtor, GeoCtor, AttrCtor, baseMat };
    return worldPathCtors;
  }

  function buildWorldPathPositions(inst, pts) {
    const sampled = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segDist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segDist / 2.0));
      for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
        const t = s / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        sampled.push({ x, y: getGroundY(inst, x, z) + 0.08, z });
      }
    }
    if (sampled.length < 2) return null;

    const halfW = 0.2;
    const verts = [];
    for (let i = 0; i < sampled.length - 1; i++) {
      const a = sampled[i];
      const b = sampled[i + 1];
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
    const goal = sampled[sampled.length - 1];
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

  function syncWorldWalkPath3D(inst) {
    const hasWalkPath = Boolean(activeWalkPath && Array.isArray(activeWalkPath.points) && activeWalkPath.points.length >= 2);
    if (!hasWalkPath || !inst?.scene || !inst.me) {
      if (worldPathMesh) worldPathMesh.visible = false;
      return false;
    }

    const ctors = findWorldPathConstructors(inst);
    if (!ctors) {
      if (worldPathMesh) worldPathMesh.visible = false;
      return false;
    }

    const colorHex = autoWalkTarget?.run ? 0x4ade80 : 0x38bdf8;
    const pathKey = `${Math.round(inst.me.x * 2)},${Math.round(inst.me.z * 2)}:${activeWalkPath.idx}:${Math.round(activeWalkPath.goalX)},${Math.round(activeWalkPath.goalZ)}:${colorHex}`;

    if (!worldPathMesh) {
      const mat = ctors.baseMat.clone();
      if (mat.color && typeof mat.color.setHex === "function") mat.color.setHex(colorHex);
      if (mat.emissive && typeof mat.emissive.setHex === "function") mat.emissive.setHex(colorHex);
      if ("emissiveIntensity" in mat) mat.emissiveIntensity = 0.85;
      if ("map" in mat) mat.map = null;
      if ("vertexColors" in mat) mat.vertexColors = false;
      mat.transparent = true;
      mat.opacity = 0.78;
      mat.depthTest = true;
      mat.depthWrite = false;
      mat.side = 2;
      mat.needsUpdate = true;

      const geo = new ctors.GeoCtor();
      worldPathMesh = new ctors.MeshCtor(geo, mat);
      worldPathMesh.name = "__ks_berburu_world_path__";
      worldPathMesh.frustumCulled = false;
      worldPathMesh.renderOrder = 1;
      inst.scene.add(worldPathMesh);
    } else if (worldPathMesh.parent !== inst.scene) {
      inst.scene.add(worldPathMesh);
    }

    if (pathKey !== lastWorldPathKey) {
      lastWorldPathKey = pathKey;
      const pts = [
        { x: inst.me.x, z: inst.me.z },
        ...activeWalkPath.points.slice(Math.min(activeWalkPath.idx, activeWalkPath.points.length - 1))
      ];
      const positions = buildWorldPathPositions(inst, pts);
      if (!positions || positions.length === 0) {
        worldPathMesh.visible = false;
        return true;
      }
      const nextGeo = new ctors.GeoCtor();
      nextGeo.setAttribute("position", new ctors.AttrCtor(positions, 3));
      if (typeof nextGeo.computeBoundingSphere === "function") nextGeo.computeBoundingSphere();
      if (worldPathMesh.geometry && typeof worldPathMesh.geometry.dispose === "function") {
        worldPathMesh.geometry.dispose();
      }
      worldPathMesh.geometry = nextGeo;
      if (worldPathMesh.material?.color?.setHex) worldPathMesh.material.color.setHex(colorHex);
      if (worldPathMesh.material?.emissive?.setHex) worldPathMesh.material.emissive.setHex(colorHex);
    }

    worldPathMesh.visible = true;
    return true;
  }

  function renderEsp2D(inst) {
    const worldLineAttached = syncWorldWalkPath3D(inst);
    const hasWalkPath = Boolean(activeWalkPath && Array.isArray(activeWalkPath.points) && activeWalkPath.points.length >= 2);
    const needFallback2DPath = hasWalkPath && !worldLineAttached;
    if ((!wallhackState.esp2d && !needFallback2DPath) || !inst || !inst.cam || !Array.isArray(inst.satwa)) {
      hideEspCanvas();
      return;
    }
    const targetCanvas = inst.renderer?.domElement || document.querySelector("canvas");
    const info = ensureEspCanvas(targetCanvas);
    if (!info) return;
    const { overlay, w, h } = info;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (typeof inst.cam.updateMatrixWorld === "function") {
      inst.cam.updateMatrixWorld();
    }

    if (needFallback2DPath) {
      renderWalkPath3D(inst, ctx, w, h);
    }
    if (!wallhackState.esp2d) return;

    const snapAnimals = window.__KS_BERBURU_STATE?.animals || [];
    const losById = new Map();
    for (const a of snapAnimals) {
      losById.set(a.i, a.los);
    }

    for (const s of inst.satwa) {
      if (!matchesWallhackFilter(s, wallhackState.filter)) continue;
      if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
        s.obj.updateMatrixWorld(true);
      }

      const basePos = { x: s.x, y: s.y || 0, z: s.z };
      const headPos = (s.m && getWorldPos(s.m.kepala)) || {
        x: s.x,
        y: (s.y || 0) + (s.a?.tinggi || 0.4),
        z: s.z
      };
      const topPos = { x: headPos.x, y: headPos.y + 0.25, z: headPos.z };

      const pBase = projectWorldToScreen(inst, basePos, w, h);
      const pTop = projectWorldToScreen(inst, topPos, w, h);
      const pHead = projectWorldToScreen(inst, headPos, w, h);
      if (!pBase && !pHead) continue;

      const anchor = pHead || pBase;
      const dx = s.x - inst.me.x;
      const dz = s.z - inst.me.z;
      const dist = Math.round(Math.hypot(dx, dz));
      const isDead = s.keadaan === "mati";
      const los = losById.has(s.i) ? losById.get(s.i) : true;

      let color = "#c084fc";
      if (isDead) color = "#4ade80";
      else if (s.keadaan === "seruduk") color = "#ef4444";
      else if (!los) color = "#f59e0b";
      else if (s.jenis === "celeng") color = "#f97316";
      else if (s.jenis === "babi-hutan") color = "#22d3ee";
      else if (s.jenis === "ayam-hutan") color = "#facc15";

      const boxH = pBase && pTop ? Math.max(18, Math.min(180, Math.abs(pBase.y - pTop.y) * 1.25)) : Math.max(16, Math.min(120, 900 / Math.max(4, dist)));
      const boxW = boxH * 1.15;
      const bx = anchor.x - boxW / 2;
      const by = (pTop ? pTop.y : anchor.y - boxH * 0.5);

      ctx.strokeStyle = color;
      ctx.lineWidth = isDead || s.keadaan === "seruduk" ? 2 : 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);

      // Head dot
      if (pHead && !isDead) {
        ctx.fillStyle = los ? "#4ade80" : "#ef4444";
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Label
      const statusTxt = isDead ? "MATI" : s.keadaan === "seruduk" ? "SERUDUK!" : los ? "LOS" : "TERHALANG";
      const label = `${s.a?.nama || s.jenis} ${dist}m [${statusTxt}]`;
      ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = anchor.x - tw / 2 - 4;
      const ly = by - 17;
      ctx.fillStyle = "rgba(6, 17, 26, 0.78)";
      ctx.fillRect(lx, ly, tw + 8, 15);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 4, ly + 11);
    }
  }

  const origObjProps = new WeakMap();
  const origMatProps = new WeakMap();
  const chamsModifiedNodes = new Set();

  function restoreChamsNode(node) {
    const objSaved = origObjProps.get(node);
    if (objSaved) {
      node.renderOrder = objSaved.renderOrder;
      node.frustumCulled = objSaved.frustumCulled;
      origObjProps.delete(node);
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      const matSaved = origMatProps.get(mat);
      if (matSaved) {
        mat.depthTest = matSaved.depthTest;
        mat.fog = matSaved.fog;
        if (mat.emissive && matSaved.emissive && typeof mat.emissive.copy === "function") {
          mat.emissive.copy(matSaved.emissive);
        }
        if (typeof matSaved.emissiveIntensity === "number") {
          mat.emissiveIntensity = matSaved.emissiveIntensity;
        }
        mat.needsUpdate = true;
        origMatProps.delete(mat);
      }
    }
    chamsModifiedNodes.delete(node);
  }

  function applyChamsNode(node) {
    if (!node || !node.isMesh || !node.material) return;
    if (!origObjProps.has(node)) {
      origObjProps.set(node, {
        renderOrder: node.renderOrder,
        frustumCulled: node.frustumCulled
      });
    }
    node.renderOrder = 999;
    node.frustumCulled = false;

    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (!origMatProps.has(mat)) {
        origMatProps.set(mat, {
          depthTest: mat.depthTest,
          fog: mat.fog,
          emissive: mat.emissive && typeof mat.emissive.clone === "function" ? mat.emissive.clone() : null,
          emissiveIntensity: mat.emissiveIntensity
        });
        mat.needsUpdate = true;
      }
      mat.depthTest = false;
      mat.fog = false;
    }
    chamsModifiedNodes.add(node);
  }

  function syncChams3D(inst) {
    if (!wallhackState.chams3d || !inst || !Array.isArray(inst.satwa)) {
      if (chamsModifiedNodes.size > 0) {
        for (const node of Array.from(chamsModifiedNodes)) {
          restoreChamsNode(node);
        }
      }
      return;
    }

    const activeNodes = new Set();
    for (const s of inst.satwa) {
      if (!s.obj || typeof s.obj.traverse !== "function") continue;
      if (!matchesWallhackFilter(s, wallhackState.filter)) continue;
      s.obj.traverse((node) => {
        if (node.isMesh && node.material) {
          activeNodes.add(node);
          applyChamsNode(node);
        }
      });
    }

    for (const node of Array.from(chamsModifiedNodes)) {
      if (!activeNodes.has(node)) {
        restoreChamsNode(node);
      }
    }
  }

  // SPA: setelah pindah dari /berburu, loop per-frame & snapshot berhenti bekerja
  // (cek ulang tiap 500ms) agar tidak membebani mode lain.
  const onBerburuPage = () => window.location.pathname.startsWith("/berburu");
  let offPageIdle = false;
  function renderFrameLoop() {
    if (!onBerburuPage()) {
      if (!offPageIdle) {
        offPageIdle = true;
        stopAimLock();
        stopWalk();
        renderEsp2D(null);
        syncChams3D(null);
      }
      setTimeout(() => requestAnimationFrame(renderFrameLoop), 500);
      return;
    }
    offPageIdle = false;
    if (aimLockState) {
      aimAt(aimLockState.satwaId, aimLockState.zona, aimLockState.openScope, aimLockState.holdBreath);
    }
    const inst = window.__KS_BERBURU_INSTANCE;
    renderEsp2D(inst);
    syncChams3D(inst);
    requestAnimationFrame(renderFrameLoop);
  }
  requestAnimationFrame(renderFrameLoop);

  window.addEventListener("ks_berburu_cmd", (e) => {
    const cmd = e.detail || {};
    if (cmd.action === "setWallhack") {
      if (typeof cmd.esp2d === "boolean") wallhackState.esp2d = cmd.esp2d;
      if (typeof cmd.chams3d === "boolean") wallhackState.chams3d = cmd.chams3d;
      if (typeof cmd.filter === "string") wallhackState.filter = cmd.filter;
      const curInst = window.__KS_BERBURU_INSTANCE;
      renderEsp2D(curInst);
      syncChams3D(curInst);
      return;
    }
    const inst = window.__KS_BERBURU_INSTANCE;
    if (!inst) return;
    switch (cmd.action) {
      case "aim":
        startAimLock(cmd.satwaId, cmd.zona || "kepala", cmd.scope !== false, cmd.breath !== false);
        aimAt(cmd.satwaId, cmd.zona || "kepala", cmd.scope !== false, cmd.breath !== false);
        break;
      case "stopAim":
        stopAimLock();
        break;
      case "walk":
        stopAimLock();
        startWalk(cmd.x, cmd.z, cmd.stopRadius ?? 2.0, !!cmd.crouch, !!cmd.run);
        break;
      case "stopWalk":
        stopWalk();
        break;
      case "crouch":
        if (typeof inst.setJongkok === "function") inst.setJongkok(!!cmd.value);
        break;
      case "scope":
        if (typeof inst.setBidik === "function") inst.setBidik(!!cmd.value);
        break;
      case "breath":
        if (typeof inst.setTahan === "function") inst.setTahan(!!cmd.value);
        break;
      case "dodge":
        // Sidestep left/right perpendicular to threat while avoiding trees
        if (inst.input) {
          if (typeof cmd.targetX === "number" && typeof cmd.targetZ === "number" && inst.me) {
            inst.yaw = Math.atan2(cmd.targetX - inst.me.x, cmd.targetZ - inst.me.z);
          }
          let dir = cmd.dir || 1;
          if (typeof inst.bebas === "function" && inst.me) {
            const perpYaw = inst.yaw + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
            const nx = inst.me.x + Math.sin(perpYaw) * 2.2;
            const nz = inst.me.z + Math.cos(perpYaw) * 2.2;
            if (!inst.bebas(nx, nz)) dir = -dir;
          }
          if (typeof inst.setLari === "function") inst.setLari(true);
          inst.input.sx = dir;
          inst.input.sy = 0;
          setTimeout(() => {
            if (inst.input) inst.input.sx = 0;
            if (typeof inst.setLari === "function") inst.setLari(false);
          }, cmd.durationMs || 900);
        }
        break;
    }
  });

  // Broadcast live snapshot at 10Hz when on /berburu
  setInterval(() => {
    if (!onBerburuPage()) return;
    const snap = buildSnapshot();
    window.__KS_BERBURU_STATE = snap;
    window.dispatchEvent(new CustomEvent("ks_berburu_state", { detail: snap }));
  }, 100);

  window.__KS_BERBURU_SOLVER = {
    stepBullet,
    getZeroOffset,
    solveBallisticAim,
    buildObstacleGrid,
    findForestPath
  };
}
