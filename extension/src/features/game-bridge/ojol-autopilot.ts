// Auto-pilot Ojol mode kendarai di peta desa 3D: mengemudi WASD murni mengikuti rute jalan game
// (nav.route.pts). Langkah navigasi murni ada di `ojolNavStep`; runtime menulis hasilnya ke walker game.
import type { Disposer, Lifecycle } from "../../shared/lifecycle.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isKeySet, isNum, isObj, type Obj } from "./guards.ts";

export interface RoutePoint extends Obj { x: number; y: number }

const isRoutePoint = (v: unknown): v is RoutePoint => isObj(v) && isNum(v.x) && isNum(v.y);

/** Rute aktif dari inst.nav atau inst.kemudiTujuan.nav; null bila belum ada/rusak. */
export function readOjolRoute(inst: Obj): { pts: RoutePoint[]; to: RoutePoint } | null {
  const tujuan = isObj(inst.kemudiTujuan) ? inst.kemudiTujuan : null;
  const nav = isObj(inst.nav) ? inst.nav : (tujuan && isObj(tujuan.nav) ? tujuan.nav : null);
  const route = nav && isObj(nav.route) ? nav.route : null;
  if (!route || !Array.isArray(route.pts) || route.pts.length === 0 || !route.to) return null;
  if (!isRoutePoint(route.to) || !route.pts.every(isRoutePoint)) return null;
  return { pts: route.pts.filter(isRoutePoint), to: route.to };
}

export interface OjolStuck { lastX: number | null; lastY: number | null; stuckTicks: number }

export interface OjolStepResult {
  arrived: boolean;
  distToFinal: number;
  /** Nilai baru walker (x/y bisa digeser ke tengah jalan atau didorong saat macet). */
  x: number;
  y: number;
  heading: number;
  seg: number;
  checkpoint: RoutePoint | null;
}

/**
 * Satu tick 50 ms: cari segmen terdekat, ikuti checkpoint berurutan (tanpa potong diagonal), jaga
 * posisi di tengah aspal, belok halus (maks 0,35 rad/tick), dan dorong searah jalan bila macet
 * ~300 ms. `stuck` diperbarui di tempat.
 */
export function ojolNavStep(cur: { x: number; y: number; heading: number }, pts: RoutePoint[], to: RoutePoint, stuck: OjolStuck): OjolStepResult {
  const curX = cur.x;
  const curY = cur.y;
  const distToFinal = Math.hypot(to.x - curX, to.y - curY);
  // Sampai di tujuan (< 1.4 petak - threshold resmi game)
  if (distToFinal <= 1.4 || pts.length < 2) {
    return { arrived: distToFinal <= 1.4, distToFinal, x: curX, y: curY, heading: cur.heading, seg: 0, checkpoint: null };
  }

  // 1. Cari segmen jalan terdekat di rute
  let activeSeg = 0;
  let minOff = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const pA = pts[i];
    const pB = pts[i + 1];
    if (!pA || !pB) continue;
    const ux = pB.x - pA.x;
    const uy = pB.y - pA.y;
    const lenSq = ux * ux + uy * uy;
    const t = lenSq ? Math.max(0, Math.min(1, ((curX - pA.x) * ux + (curY - pA.y) * uy) / lenSq)) : 0;
    const off = Math.hypot(curX - (pA.x + ux * t), curY - (pA.y + uy * t));
    if (off < minOff - 1e-4) {
      minOff = off;
      activeSeg = i;
    }
  }

  // 2. Ikuti per checkpoint secara sekuensial (dilarang loncat/potong diagonal)
  let targetSeg = activeSeg;
  let pA = pts[targetSeg];
  let pB = pts[targetSeg + 1];
  if (!pA || !pB) return { arrived: false, distToFinal, x: curX, y: curY, heading: cur.heading, seg: 0, checkpoint: null };
  const distToB = Math.hypot(pB.x - curX, pB.y - curY);
  // Sudah tiba di checkpoint tikungan (radius <= 0.5) dan masih ada checkpoint berikutnya
  const nextA = pts[targetSeg + 1];
  const nextB = pts[targetSeg + 2];
  if (distToB <= 0.5 && targetSeg + 1 < pts.length - 1 && nextA && nextB) {
    targetSeg += 1;
    pA = nextA;
    pB = nextB;
  }

  // 3. Jaga posisi tetap di tengah aspal jalan (tidak menabrak rumah)
  const isVertical = Math.abs(pB.x - pA.x) < 0.1;
  const isHorizontal = Math.abs(pB.y - pA.y) < 0.1;
  let x = curX;
  let y = curY;
  if (isVertical) {
    if (Math.abs(curX - pB.x) > 0.25) x = pB.x + Math.sign(curX - pB.x) * 0.25;
  } else if (isHorizontal) {
    if (Math.abs(curY - pB.y) > 0.25) y = pB.y + Math.sign(curY - pB.y) * 0.25;
  }

  // 4. Hitung sudut kemudi dan belok halus ke arah checkpoint jalan berikutnya
  const dx = pB.x - curX;
  const dy = pB.y - curY;
  const targetBearing = Math.atan2(dx, dy);
  const diff = Math.atan2(Math.sin(targetBearing - cur.heading), Math.cos(targetBearing - cur.heading));
  const maxTurn = 0.35; // Putaran halus ~7 rad/detik
  const heading = Math.abs(diff) <= maxTurn ? targetBearing : cur.heading + Math.sign(diff) * maxTurn;

  // 5. Deteksi & penanganan anti-macet (hanya dorong searah sumbu jalan)
  if (stuck.lastX !== null && stuck.lastY !== null) {
    const moved = Math.hypot(curX - stuck.lastX, curY - stuck.lastY);
    if (moved < 0.08) {
      stuck.stuckTicks++;
      if (stuck.stuckTicks >= 6) { // ~300ms tanpa pergerakan
        if (isVertical) {
          x = pB.x;
          y += Math.sign(dy || 1) * 0.35;
        } else if (isHorizontal) {
          y = pB.y;
          x += Math.sign(dx || 1) * 0.35;
        } else {
          const len = Math.hypot(dx, dy) || 1;
          x += (dx / len) * 0.35;
          y += (dy / len) * 0.35;
        }
        stuck.stuckTicks = 0;
      }
    } else {
      stuck.stuckTicks = 0;
    }
  }
  stuck.lastX = curX;
  stuck.lastY = curY;

  return { arrived: false, distToFinal, x, y, heading, seg: targetSeg, checkpoint: pB };
}

/** Detail ks_ojol_autopilot_command: action start/stop, selain itu null. */
export function parseOjolCommand(v: unknown): "start" | "stop" | null {
  const a = isObj(v) ? v.action : undefined;
  return a === "start" || a === "stop" ? a : null;
}

export function installOjolAutopilot(life: Lifecycle): void {
  const state = { active: false, stuck: { lastX: null, lastY: null, stuckTicks: 0 } as OjolStuck };
  const village = (): Obj | null => {
    const v = getInstance("village");
    return isObj(v) ? v : null;
  };

  function stopOjol(reason = "stopped"): void {
    if (!state.active) return;
    state.active = false;
    stopNavLoopNow();
    const inst = village();
    if (inst) {
      try {
        if (isKeySet(inst.keys)) inst.keys.delete("w");
        const walk = isObj(inst.walk) ? inst.walk : null;
        if (walk && isObj(walk.w)) walk.w.speed = 0;
        if (typeof inst.setKemudi === "function") callMethod(inst, "setKemudi", "berhenti");
      } catch { /* instance desa sedang dibongkar */ }
    }
    console.log("[AutoOjol] Autopilot stopped:", reason);
  }

  life.listen<CustomEvent<unknown>>(window, "ks_ojol_autopilot_command", (e) => {
    const action = parseOjolCommand(e.detail);
    if (action === "start") {
      state.active = true;
      state.stuck = { lastX: null, lastY: null, stuckTicks: 0 };
      ensureNavLoop();
      console.log("[AutoOjol] Autopilot started!");
    } else if (action === "stop") {
      stopOjol("manual_stop");
    }
  });

  // Loop navigasi auto-pilot Ojol (50 ms). R6.0: interval hanya hidup selama autopilot aktif (dulu
  // selalu berjalan dan langsung kembali saat tidak aktif); periode 50 ms dan isi tick tidak berubah.
  let stopNavLoop: Disposer | null = null;
  function ensureNavLoop(): void {
    if (!stopNavLoop && !life.disposed) stopNavLoop = life.interval(navTick, 50);
  }
  function stopNavLoopNow(): void {
    stopNavLoop?.();
    stopNavLoop = null;
  }
  function navTick(): void {
    if (!state.active) { stopNavLoopNow(); return; }
    try {
      const inst = village();
      const walk = inst && isObj(inst.walk) ? inst.walk : null;
      const w = walk && isObj(walk.w) ? walk.w : null;
      if (!inst || !walk || !w) return;

      // Matikan kemudi tile bawaan game agar tidak konflik / muter-muter
      if (inst.kemudiPakai) {
        if (typeof inst.setKemudiMode === "function") {
          try { callMethod(inst, "setKemudiMode", false); } catch { /* biarkan */ }
        }
        inst.kemudiPakai = false;
      }
      if (inst.kemudi) inst.kemudi = null;

      const keys = isKeySet(inst.keys) ? inst.keys : null;
      const route = readOjolRoute(inst);
      if (route && isNum(w.x) && isNum(w.y)) {
        const curX = w.x;
        const curY = w.y;
        const res = ojolNavStep({ x: curX, y: curY, heading: isNum(w.heading) ? w.heading : 0 }, route.pts, route.to, state.stuck);
        if (res.arrived) {
          keys?.delete("w");
          w.speed = 0;
          window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
            detail: { curX, curY, distToFinal: res.distToFinal, to: route.to, arrived: true, hasRoute: true }
          }));
          return;
        }
        if (!res.checkpoint) return; // rute satu titik: belum ada segmen untuk diikuti
        w.x = res.x;
        w.y = res.y;
        w.heading = res.heading;
        const obj = isObj(walk.obj) ? walk.obj : null;
        if (obj && isObj(obj.rotation)) obj.rotation.y = res.heading;
        // Tahan tombol W untuk melaju di jalur jalan
        keys?.add("w");
        window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
          detail: {
            curX,
            curY,
            distToFinal: res.distToFinal,
            to: route.to,
            targetCheckpoint: res.checkpoint,
            seg: res.seg,
            totalSegments: route.pts.length - 1,
            arrived: false,
            hasRoute: true
          }
        }));
      } else {
        // Rute belum aktif atau sudah selesai
        keys?.delete("w");
        window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", {
          detail: { curX: w.x, curY: w.y, distToFinal: 0, hasRoute: false }
        }));
      }
    } catch (err) {
      console.warn("[AutoOjol] Error in navigation tick:", err);
    }
  }

  life.add(() => stopOjol("stopped"));
}
