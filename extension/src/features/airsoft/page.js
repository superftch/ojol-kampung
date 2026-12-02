// KampungSebelah Airsoft Radar & Sniper - Main World Injector (v1.0.0)
// Mengaitkan langsung ke instance 3D Lapangan Airsoft (class q & class D) via React Fiber
// untuk radar lawan/sasaran, cek LOS rintangan, ESP 2D, Chams 3D, Auto-Bidik, & Auto-Tembak.

export function start() {
  // Dimuat di semua halaman game (SPA); loop & snapshot idle di luar /airsoft.
  console.log("[AirsoftInject] Main world injector initializing...");

  // Data rintangan & aturan dari config bundle 0-o_ktygygnmk.js modul 898886 / 876503
  const AIRSOFT_CONST = {
    jarakMaks: 60,
    magasin: 30,
    mataBerdiri: 1.6,
    mataJongkok: 1.0,
    tinggiBerdiri: 1.75,
    tinggiJongkok: 1.15,
    jariPemain: 0.35,
    pitchMax: 1.4,
    arenaW: 44,
    arenaD: 28,
    pagar: 2.6,
    rintangan: [
      { j: "bambu", x: -16, z: -5, w: 0.25, d: 5, h: 2.1 },
      { j: "bambu", x: -16, z: 5, w: 0.25, d: 5, h: 2.1 },
      { j: "karung", x: -16, z: 0, w: 0.7, d: 2.4, h: 1.1 },
      { j: "rumah", x: -8.5, z: -8.5, w: 4, d: 3, h: 2.7 },
      { j: "peti", x: -9, z: 3.2, w: 1.3, d: 1.3, h: 1.7 },
      { j: "peti", x: -7.7, z: 4.4, w: 1.2, d: 1.2, h: 1 },
      { j: "drum", x: -11.5, z: 10, w: 1.6, d: 0.8, h: 0.95 },
      { j: "ban", x: -4.5, z: -2.8, w: 1.2, d: 1.2, h: 1 },
      { j: "karung", x: -3.5, z: 7.5, w: 3.2, d: 0.7, h: 1.1 },
      { j: "karung", x: -12.5, z: -2.5, w: 0.7, d: 2.6, h: 1.1 },
      { j: "bambu", x: -5, z: -12, w: 3.5, d: 0.25, h: 2.1 },
      { j: "peti", x: 0, z: 0, w: 2.4, d: 2.4, h: 1.8 },
      { j: "bambu", x: 0, z: -8, w: 0.25, d: 4, h: 2.1 },
      { j: "bambu", x: 0, z: 8, w: 0.25, d: 4, h: 2.1 },
      { j: "drum", x: 0, z: -3.6, w: 0.8, d: 0.8, h: 0.95 },
      { j: "drum", x: 0, z: 3.6, w: 0.8, d: 0.8, h: 0.95 },
      { j: "bambu", x: 16, z: 5, w: 0.25, d: 5, h: 2.1 },
      { j: "bambu", x: 16, z: -5, w: 0.25, d: 5, h: 2.1 },
      { j: "karung", x: 16, z: 0, w: 0.7, d: 2.4, h: 1.1 },
      { j: "rumah", x: 8.5, z: 8.5, w: 4, d: 3, h: 2.7 },
      { j: "peti", x: 9, z: -3.2, w: 1.3, d: 1.3, h: 1.7 },
      { j: "peti", x: 7.7, z: -4.4, w: 1.2, d: 1.2, h: 1 },
      { j: "drum", x: 11.5, z: -10, w: 1.6, d: 0.8, h: 0.95 },
      { j: "ban", x: 4.5, z: 2.8, w: 1.2, d: 1.2, h: 1 },
      { j: "karung", x: 3.5, z: -7.5, w: 3.2, d: 0.7, h: 1.1 },
      { j: "karung", x: 12.5, z: 2.5, w: 0.7, d: 2.6, h: 1.1 },
      { j: "bambu", x: 5, z: 12, w: 3.5, d: 0.25, h: 2.1 }
    ]
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function normAngle(a) {
    if (!Number.isFinite(a)) return 0;
    a %= Math.PI * 2;
    if (a > Math.PI) a -= Math.PI * 2;
    if (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function rayBoxHitDist(origin, dir, box, maxDist) {
    let tMin = 0;
    let tMax = maxDist;
    const minB = [box.x - box.w / 2, 0, box.z - box.d / 2];
    const maxB = [box.x + box.w / 2, box.h, box.z + box.d / 2];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(dir[i]) < 1e-9) {
        if (origin[i] < minB[i] || origin[i] > maxB[i]) return null;
        continue;
      }
      let t1 = (minB[i] - origin[i]) / dir[i];
      let t2 = (maxB[i] - origin[i]) / dir[i];
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }
    return tMin;
  }

  function checkLos(fromPos, toPos) {
    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const dz = toPos.z - fromPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.05) return true;
    const dir = [dx / dist, dy / dist, dz / dist];
    const origin = [fromPos.x, fromPos.y, fromPos.z];
    for (const box of AIRSOFT_CONST.rintangan) {
      const hit = rayBoxHitDist(origin, dir, box, dist);
      if (hit !== null && hit < dist - 0.05) {
        return false;
      }
    }
    return true;
  }

  function isValidAirsoftInstance(inst) {
    return Boolean(
      inst &&
      inst.me &&
      typeof inst.me.x === "number" &&
      typeof inst.me.h === "number" &&
      typeof inst.poseLain === "function" &&
      typeof inst.keadaan === "function" &&
      typeof inst.setTembak === "function" &&
      (!inst.arena?.renderer?.domElement || inst.arena.renderer.domElement.isConnected)
    );
  }

  function scanAirsoftFiber() {
    if (isValidAirsoftInstance(window.__KS_AIRSOFT_INSTANCE)) {
      return window.__KS_AIRSOFT_INSTANCE;
    }
    window.__KS_AIRSOFT_INSTANCE = null;

    try {
      const canvas = document.querySelector("canvas");
      const candidates = [
        document.querySelector('[data-testid="airsoft"]'),
        canvas,
        canvas?.parentElement
      ];
      for (const el of candidates) {
        if (!el) continue;
        const key = Object.keys(el).find(
          (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")
        );
        if (!key) continue;

        let fiber = el[key];
        let depth = 0;
        while (fiber && depth++ < 50) {
          let hook = fiber.memoizedState;
          while (hook) {
            const s = hook.memoizedState;
            if (s && s.current && isValidAirsoftInstance(s.current)) {
              window.__KS_AIRSOFT_INSTANCE = s.current;
              console.log("[AirsoftInject] Hooked Airsoft 3D instance via React Fiber!");
              return s.current;
            }
            hook = hook.next;
          }
          fiber = fiber.return;
        }
      }
    } catch (e) {
      console.warn("[AirsoftInject] Fiber scan error:", e);
    }
    return null;
  }

  // Fallback prototype hook pada properti "sasaran" milik class q
  try {
    const desc = Object.getOwnPropertyDescriptor(Object.prototype, "sasaran");
    if (!desc) {
      Object.defineProperty(Object.prototype, "sasaran", {
        configurable: true,
        enumerable: false,
        get() {
          return this.__ks_sasaran_val;
        },
        set(val) {
          this.__ks_sasaran_val = val;
          if (isValidAirsoftInstance(this)) {
            window.__KS_AIRSOFT_INSTANCE = this;
          }
        }
      });
    }
  } catch (e) {
    console.warn("[AirsoftInject] Failed to hook sasaran:", e);
  }

  function getEyePos(inst) {
    const me = inst.me;
    return {
      x: me.x,
      y: me.jk ? AIRSOFT_CONST.mataJongkok : AIRSOFT_CONST.mataBerdiri,
      z: me.z
    };
  }

  function getTargetAimPos(target, zona = "dada") {
    const jk = !!target.jongkok;
    if (zona === "kepala") {
      return { x: target.x, y: jk ? 0.96 : 1.5, z: target.z };
    }
    return { x: target.x, y: jk ? 0.68 : 1.08, z: target.z };
  }

  function collectTargets(inst) {
    const now = performance.now();
    const eye = getEyePos(inst);
    const list = [];

    if (inst.mode === "latihan") {
      const arr = Array.isArray(inst.sasaran) ? inst.sasaran : [];
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (!s || s.kena) continue;
        const aimPos = getTargetAimPos({ x: s.x, z: s.z, jongkok: false }, "dada");
        const headPos = getTargetAimPos({ x: s.x, z: s.z, jongkok: false }, "kepala");
        const dx = s.x - eye.x;
        const dz = s.z - eye.z;
        const dist = Math.hypot(dx, dz);
        const bearing = Math.atan2(dz, dx);
        const relAngle = normAngle(bearing - inst.me.h);
        const los = checkLos(eye, aimPos) || checkLos(eye, headPos);
        list.push({
          id: i,
          kind: "sasaran",
          nama: `Sasaran #${i + 1}`,
          team: 1,
          x: s.x,
          z: s.z,
          jongkok: false,
          hidup: true,
          isi: false,
          dist,
          bearing,
          relAngle,
          los,
          aimPos,
          headPos
        });
      }
      list.sort((a, b) => a.dist - b.dist);
      return list;
    }

    // Mode "laga"
    const myId = inst.saya;
    const myTeam = myId != null ? (myId >= 5 ? 1 : 0) : null;
    let poses = [];
    try {
      poses = inst.poseLain(now) || [];
    } catch {
      poses = [];
    }
    const kursi = Array.isArray(inst.lobi?.kursi) ? inst.lobi.kursi : [];
    const nameById = new Map();
    for (const k of kursi) {
      if (k && k.id != null) nameById.set(k.id, k.nama || `Pemain #${k.id}`);
    }

    for (const p of poses) {
      if (!p || !p.hidup) continue;
      if (myId != null && p.id === myId) continue;
      const pTeam = p.id >= 5 ? 1 : 0;
      if (myTeam != null && pTeam === myTeam) continue;

      const aimPos = getTargetAimPos(p, "dada");
      const headPos = getTargetAimPos(p, "kepala");
      const dx = p.x - eye.x;
      const dz = p.z - eye.z;
      const dist = Math.hypot(dx, dz);
      const bearing = Math.atan2(dz, dx);
      const relAngle = normAngle(bearing - inst.me.h);
      const los = checkLos(eye, aimPos) || checkLos(eye, headPos);
      list.push({
        id: p.id,
        kind: "lawan",
        nama: nameById.get(p.id) || `Lawan #${p.id}`,
        team: pTeam,
        x: p.x,
        z: p.z,
        jongkok: !!p.jongkok,
        hidup: true,
        isi: !!p.isi,
        dist,
        bearing,
        relAngle,
        los,
        aimPos,
        headPos
      });
    }

    list.sort((a, b) => a.dist - b.dist);
    return list;
  }

  function buildSnapshot() {
    const inst = scanAirsoftFiber();
    if (!inst || !inst.me) return { ready: false };

    let fase = "siap";
    try {
      if (typeof inst.fase === "function") fase = inst.fase();
    } catch {}

    const targets = collectTargets(inst);
    const myTeam = inst.saya != null ? (inst.saya >= 5 ? 1 : 0) : null;

    return {
      ready: true,
      mode: inst.mode || "laga",
      st: inst.st || "tunggu",
      fase,
      kamera: inst.kamera || "menara",
      hidup: !!inst.hidup,
      myId: inst.saya ?? null,
      myTeam,
      peluru: inst.peluru ?? 0,
      reloading: !!inst.isiSampai,
      me: {
        x: inst.me.x,
        z: inst.me.z,
        h: inst.me.h,
        dg: inst.me.dg,
        jk: !!inst.me.jk,
        laju: inst.me.laju || 0
      },
      targets
    };
  }

  // ==========================================
  // AIM LOCK, AUTO SHOOT & AUTO RELOAD
  // ==========================================
  let aimLockState = null; // { targetId, zona }
  let autoShootActive = false;

  function computeAimAngles(eyePos, targetPos) {
    const dx = targetPos.x - eyePos.x;
    const dy = targetPos.y - eyePos.y;
    const dz = targetPos.z - eyePos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 0.05) return { h: 0, dg: 0, horizDist: 0 };
    const h = Math.atan2(dz, dx);
    const dg = clamp(Math.atan2(dy, horizDist), -AIRSOFT_CONST.pitchMax, AIRSOFT_CONST.pitchMax);
    return { h, dg, horizDist };
  }

  function findLiveTarget(inst, targetId) {
    const targets = collectTargets(inst);
    if (targetId != null) {
      const exact = targets.find((t) => t.id === targetId);
      if (exact) return exact;
    }
    return null;
  }

  function aimAtTarget(inst, targetId, zona) {
    if (!inst || !inst.me || !inst.hidup || inst.st !== "main") return false;
    const t = findLiveTarget(inst, targetId);
    if (!t) return false;
    const eye = getEyePos(inst);
    const aimPos = zona === "kepala" ? t.headPos : t.aimPos;
    const { h, dg } = computeAimAngles(eye, aimPos);
    inst.me.h = normAngle(h);
    inst.me.dg = dg;
    return t;
  }

  // ==========================================
  // 2D ESP & 3D CHAMS (WALLHACK)
  // ==========================================
  const visualState = {
    esp2d: false,
    chams3d: false
  };

  function projectWorldToScreen(cam, worldPos, width, height) {
    if (!cam || !worldPos || !cam.position) return null;
    try {
      const Ctor = cam.position.constructor;
      const v = new Ctor(worldPos.x, worldPos.y, worldPos.z);
      if (typeof v.project !== "function") return null;

      if (typeof cam.getWorldDirection === "function") {
        const dir = new Ctor();
        cam.getWorldDirection(dir);
        const dx = worldPos.x - cam.position.x;
        const dy = worldPos.y - cam.position.y;
        const dz = worldPos.z - cam.position.z;
        if (dx * dir.x + dy * dir.y + dz * dir.z <= 0.1) return null;
      }

      v.project(cam);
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
    let overlay = document.getElementById("ks-airsoft-esp-overlay");
    if (!overlay) {
      overlay = document.createElement("canvas");
      overlay.id = "ks-airsoft-esp-overlay";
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
    const overlay = document.getElementById("ks-airsoft-esp-overlay");
    if (overlay) {
      const ctx = overlay.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.display = "none";
    }
  }

  function renderEsp2D(inst) {
    if (!visualState.esp2d || !inst || !inst.arena?.cam) {
      hideEspCanvas();
      return;
    }
    const targetCanvas = inst.arena.renderer?.domElement || document.querySelector("canvas");
    const info = ensureEspCanvas(targetCanvas);
    if (!info) return;
    const { overlay, w, h } = info;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const cam = inst.arena.cam;
    if (typeof cam.updateMatrixWorld === "function") cam.updateMatrixWorld();

    const targets = collectTargets(inst);
    for (const t of targets) {
      const basePos = { x: t.x, y: 0, z: t.z };
      const topPos = { x: t.x, y: t.jongkok ? AIRSOFT_CONST.tinggiJongkok : AIRSOFT_CONST.tinggiBerdiri, z: t.z };
      const pBase = projectWorldToScreen(cam, basePos, w, h);
      const pTop = projectWorldToScreen(cam, topPos, w, h);
      const pHead = projectWorldToScreen(cam, t.headPos, w, h);
      if (!pBase && !pHead && !pTop) continue;

      const anchor = pHead || pTop || pBase;
      const dist = Math.round(t.dist);
      const inRange = t.dist <= AIRSOFT_CONST.jarakMaks;
      const color = !inRange ? "#94a3b8" : t.los ? "#4ade80" : "#f59e0b";

      const boxH = pBase && pTop
        ? Math.max(18, Math.min(220, Math.abs(pBase.y - pTop.y) * 1.05))
        : Math.max(16, Math.min(140, 850 / Math.max(3, dist)));
      const boxW = boxH * 0.52;
      const bx = anchor.x - boxW / 2;
      const by = pTop ? pTop.y : anchor.y - boxH * 0.35;

      ctx.strokeStyle = color;
      ctx.lineWidth = t.los ? 2 : 1.4;
      ctx.strokeRect(bx, by, boxW, boxH);

      if (pHead) {
        ctx.fillStyle = t.los ? "#ef4444" : "#f59e0b";
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const tags = [t.los ? "LOS" : "TERHALANG"];
      if (t.jongkok) tags.push("JK");
      if (t.isi) tags.push("ISI");
      const label = `${t.nama} ${dist}m [${tags.join("·")}]`;
      ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = anchor.x - tw / 2 - 4;
      const ly = by - 17;
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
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
          fog: mat.fog
        });
        mat.needsUpdate = true;
      }
      mat.depthTest = false;
      mat.fog = false;
    }
    chamsModifiedNodes.add(node);
  }

  function syncChams3D(inst) {
    if (!visualState.chams3d || !inst || !inst.arena) {
      if (chamsModifiedNodes.size > 0) {
        for (const node of Array.from(chamsModifiedNodes)) {
          restoreChamsNode(node);
        }
      }
      return;
    }

    const activeNodes = new Set();
    const targets = collectTargets(inst);

    if (inst.mode === "latihan" && Array.isArray(inst.arena.sasaran)) {
      for (const t of targets) {
        const group = inst.arena.sasaran[t.id]?.g;
        if (group && typeof group.traverse === "function") {
          group.traverse((node) => {
            if (node.isMesh && node.material) {
              activeNodes.add(node);
              applyChamsNode(node);
            }
          });
        }
      }
    } else if (inst.arena.tokoh instanceof Map) {
      for (const t of targets) {
        const entry = inst.arena.tokoh.get(t.id);
        const group = entry?.g;
        if (group && typeof group.traverse === "function") {
          group.traverse((node) => {
            if (node.isMesh && node.material) {
              activeNodes.add(node);
              applyChamsNode(node);
            }
          });
        }
      }
    }

    for (const node of Array.from(chamsModifiedNodes)) {
      if (!activeNodes.has(node)) {
        restoreChamsNode(node);
      }
    }
  }

  // SPA: setelah pindah dari /airsoft, loop per-frame & snapshot berhenti bekerja
  // (cek ulang tiap 500ms) agar tidak membebani mode lain.
  const onAirsoftPage = () => window.location.pathname.startsWith("/airsoft");
  let offPageIdle = false;
  function renderFrameLoop() {
    if (!onAirsoftPage()) {
      if (!offPageIdle) {
        offPageIdle = true;
        aimLockState = null;
        autoShootActive = false;
        renderEsp2D(null);
        syncChams3D(null);
      }
      setTimeout(() => requestAnimationFrame(renderFrameLoop), 500);
      return;
    }
    offPageIdle = false;
    const inst = window.__KS_AIRSOFT_INSTANCE;
    if (inst && aimLockState) {
      aimAtTarget(inst, aimLockState.targetId, aimLockState.zona);
    }
    renderEsp2D(inst);
    syncChams3D(inst);
    requestAnimationFrame(renderFrameLoop);
  }
  requestAnimationFrame(renderFrameLoop);

  window.addEventListener("ks_airsoft_cmd", (e) => {
    const cmd = e.detail || {};
    if (cmd.action === "setVisual") {
      if (typeof cmd.esp2d === "boolean") visualState.esp2d = cmd.esp2d;
      if (typeof cmd.chams3d === "boolean") visualState.chams3d = cmd.chams3d;
      const curInst = window.__KS_AIRSOFT_INSTANCE;
      renderEsp2D(curInst);
      syncChams3D(curInst);
      return;
    }

    const inst = window.__KS_AIRSOFT_INSTANCE || scanAirsoftFiber();
    if (!inst) return;

    switch (cmd.action) {
      case "aim":
        aimLockState = { targetId: cmd.targetId, zona: cmd.zona || "dada" };
        aimAtTarget(inst, aimLockState.targetId, aimLockState.zona);
        break;
      case "stopAim":
        aimLockState = null;
        if (autoShootActive) {
          autoShootActive = false;
          inst.setTembak(false);
        }
        break;
      case "shoot":
        autoShootActive = !!cmd.value;
        inst.setTembak(autoShootActive);
        break;
      case "reload":
        if (typeof inst.isiUlang === "function") inst.isiUlang();
        break;
      case "crouch":
        if (typeof inst.setJongkok === "function") inst.setJongkok(!!cmd.value);
        break;
    }
  });

  // Broadcast live snapshot at 10Hz when on /airsoft
  setInterval(() => {
    if (!onAirsoftPage()) return;
    const snap = buildSnapshot();
    window.__KS_AIRSOFT_STATE = snap;
    window.dispatchEvent(new CustomEvent("ks_airsoft_state", { detail: snap }));
  }, 100);

  window.__KS_AIRSOFT_SOLVER = {
    AIRSOFT_CONST,
    checkLos,
    computeAimAngles,
    normAngle
  };
}
