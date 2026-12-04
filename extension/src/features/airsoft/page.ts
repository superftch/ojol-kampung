// KampungSebelah Airsoft Radar & Sniper - Main World Injector (v1.0.0)
// Mengaitkan langsung ke instance 3D Lapangan Airsoft (class q & class D) via React Fiber
// untuk radar lawan/sasaran, cek LOS rintangan, ESP 2D, Chams 3D, Auto-Bidik, & Auto-Tembak.
//
// Objek game (instance Airsoft, kamera, mesh) dan detail event ks_airsoft_cmd tidak tepercaya:
// bentuknya diperiksa di runtime sebelum dibaca atau diubah.
import { watchGameContext } from "../../shared/game-context.ts";
import { startFeature, type Disposer } from "../../shared/lifecycle.ts";

export interface ObstacleBox {
  readonly j: string;
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type AimZone = "dada" | "kepala";

export interface AirsoftTarget {
  readonly id: number;
  readonly kind: "sasaran" | "lawan";
  readonly nama: string;
  readonly team: 0 | 1;
  readonly x: number;
  readonly z: number;
  readonly jongkok: boolean;
  readonly hidup: boolean;
  readonly isi: boolean;
  readonly dist: number;
  readonly bearing: number;
  readonly relAngle: number;
  readonly los: boolean;
  readonly aimPos: Vec3;
  readonly headPos: Vec3;
}

export type AirsoftSnapshot =
  | { readonly ready: false }
  | {
      readonly ready: true;
      readonly mode: string;
      readonly st: string;
      readonly fase: string;
      readonly kamera: string;
      readonly hidup: boolean;
      readonly myId: number | null;
      readonly myTeam: 0 | 1 | null;
      readonly peluru: number;
      readonly reloading: boolean;
      readonly me: {
        readonly x: number;
        readonly z: number;
        readonly h: number;
        readonly dg: number;
        readonly jk: boolean;
        readonly laju: number;
      };
      readonly targets: AirsoftTarget[];
    };

export interface AirsoftSolver {
  readonly AIRSOFT_CONST: typeof AIRSOFT_CONST;
  checkLos(fromPos: Vec3, toPos: Vec3): boolean;
  computeAimAngles(eyePos: Vec3, targetPos: Vec3): { h: number; dg: number; horizDist: number };
  normAngle(a: number): number;
}

interface AirsoftMe {
  x: number;
  z: number;
  h: number;
  dg: number;
  jk?: unknown;
  laju?: unknown;
}

interface AirsoftPose {
  id: number;
  x: number;
  z: number;
  hidup?: unknown;
  jongkok?: unknown;
  isi?: unknown;
}

interface AirsoftSasaranItem {
  x: number;
  z: number;
  kena?: unknown;
}

interface Vector3Like {
  x: number;
  y: number;
  z: number;
  project?: (cam: unknown) => void;
  constructor: new (x?: number, y?: number, z?: number) => Vector3Like;
}

interface AirsoftCamera {
  position?: Vector3Like;
  getWorldDirection?: (dir: Vector3Like) => void;
  updateMatrixWorld?: () => void;
}

interface ThreeMaterialLike {
  depthTest: boolean;
  fog: boolean;
  needsUpdate: boolean;
}

interface ThreeMeshLike {
  isMesh?: boolean;
  material?: ThreeMaterialLike | Array<ThreeMaterialLike | null> | null;
  renderOrder: number;
  frustumCulled: boolean;
}

interface ThreeGroupLike {
  traverse?: (cb: (node: ThreeMeshLike) => void) => void;
}

interface AirsoftInstance {
  me: AirsoftMe;
  mode?: string;
  st?: string;
  kamera?: string;
  hidup?: unknown;
  saya?: number | null;
  peluru?: number;
  isiSampai?: unknown;
  sasaran?: unknown;
  lobi?: { kursi?: unknown };
  fase?: () => string;
  poseLain: (now: number) => unknown;
  keadaan: () => unknown;
  setTembak: (active: boolean) => void;
  isiUlang?: () => void;
  setJongkok?: (crouch: boolean) => void;
  arena?: {
    cam?: AirsoftCamera;
    renderer?: { domElement?: HTMLCanvasElement | null };
    sasaran?: Array<{ g?: ThreeGroupLike } | null>;
    tokoh?: Map<number, { g?: ThreeGroupLike }>;
  };
}

interface FiberHook {
  memoizedState?: unknown;
  next?: FiberHook | null;
}

interface FiberNode {
  memoizedState?: FiberHook | null;
  return?: FiberNode | null;
}

export type AirsoftCmd =
  | { action: "setVisual"; esp2d?: boolean; chams3d?: boolean }
  | { action: "aim"; targetId: number | null; zona: AimZone }
  | { action: "stopAim" }
  | { action: "shoot"; value: boolean }
  | { action: "reload" }
  | { action: "crouch"; value: boolean };

declare global {
  interface Window {
    __KS_AIRSOFT_INSTANCE?: AirsoftInstance | null;
    __KS_AIRSOFT_STATE?: AirsoftSnapshot;
    __KS_AIRSOFT_SOLVER?: AirsoftSolver;
  }
  interface Object {
    __ks_sasaran_val?: unknown;
  }
}

// Data rintangan & aturan dari config bundle 0-o_ktygygnmk.js modul 898886 / 876503
export const AIRSOFT_CONST = {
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
  ] as readonly ObstacleBox[]
};

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normAngle(a: number): number {
  if (!Number.isFinite(a)) return 0;
  let angle = a % (Math.PI * 2);
  if (angle > Math.PI) angle -= Math.PI * 2;
  if (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function rayBoxHitDist(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  box: ObstacleBox,
  maxDist: number
): number | null {
  let tMin = 0;
  let tMax = maxDist;
  const minB: readonly [number, number, number] = [box.x - box.w / 2, 0, box.z - box.d / 2];
  const maxB: readonly [number, number, number] = [box.x + box.w / 2, box.h, box.z + box.d / 2];
  for (let i = 0; i < 3; i++) {
    const o = origin[i]!;
    const d = dir[i]!;
    const lo = minB[i]!;
    const hi = maxB[i]!;
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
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

export function checkLos(fromPos: Vec3, toPos: Vec3): boolean {
  const dx = toPos.x - fromPos.x;
  const dy = toPos.y - fromPos.y;
  const dz = toPos.z - fromPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const dir: readonly [number, number, number] = [dx / dist, dy / dist, dz / dist];
  const origin: readonly [number, number, number] = [fromPos.x, fromPos.y, fromPos.z];
  for (const box of AIRSOFT_CONST.rintangan) {
    const hit = rayBoxHitDist(origin, dir, box, dist);
    if (hit !== null && hit < dist - 0.05) {
      return false;
    }
  }
  return true;
}

export function computeAimAngles(eyePos: Vec3, targetPos: Vec3): { h: number; dg: number; horizDist: number } {
  const dx = targetPos.x - eyePos.x;
  const dy = targetPos.y - eyePos.y;
  const dz = targetPos.z - eyePos.z;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 0.05) return { h: 0, dg: 0, horizDist: 0 };
  const h = Math.atan2(dz, dx);
  const dg = clamp(Math.atan2(dy, horizDist), -AIRSOFT_CONST.pitchMax, AIRSOFT_CONST.pitchMax);
  return { h, dg, horizDist };
}

export function parseAirsoftCmd(raw: unknown): AirsoftCmd | null {
  if (!isObject(raw) || typeof raw.action !== "string") return null;
  switch (raw.action) {
    case "setVisual":
      return {
        action: "setVisual",
        ...(typeof raw.esp2d === "boolean" ? { esp2d: raw.esp2d } : {}),
        ...(typeof raw.chams3d === "boolean" ? { chams3d: raw.chams3d } : {})
      };
    case "aim":
      return {
        action: "aim",
        targetId: typeof raw.targetId === "number" && Number.isFinite(raw.targetId) ? raw.targetId : null,
        zona: raw.zona === "kepala" ? "kepala" : "dada"
      };
    case "stopAim":
      return { action: "stopAim" };
    case "shoot":
      return { action: "shoot", value: Boolean(raw.value) };
    case "reload":
      return { action: "reload" };
    case "crouch":
      return { action: "crouch", value: Boolean(raw.value) };
    default:
      return null;
  }
}

function isValidAirsoftInstance(inst: unknown): inst is AirsoftInstance {
  if (!isObject(inst) || !isObject(inst.me)) return false;
  const arena = isObject(inst.arena) ? inst.arena : null;
  const renderer = arena && isObject(arena.renderer) ? arena.renderer : null;
  const domEl = renderer && isObject(renderer.domElement) ? renderer.domElement : null;
  return Boolean(
    typeof inst.me.x === "number" &&
    typeof inst.me.z === "number" &&
    typeof inst.me.h === "number" &&
    typeof inst.me.dg === "number" &&
    typeof inst.poseLain === "function" &&
    typeof inst.keadaan === "function" &&
    typeof inst.setTembak === "function" &&
    (!domEl || domEl.isConnected)
  );
}

function getEyePos(inst: AirsoftInstance): Vec3 {
  const me = inst.me;
  return {
    x: me.x,
    y: me.jk ? AIRSOFT_CONST.mataJongkok : AIRSOFT_CONST.mataBerdiri,
    z: me.z
  };
}

function getTargetAimPos(target: { x: number; z: number; jongkok?: unknown }, zona: AimZone = "dada"): Vec3 {
  const jk = Boolean(target.jongkok);
  if (zona === "kepala") {
    return { x: target.x, y: jk ? 0.96 : 1.5, z: target.z };
  }
  return { x: target.x, y: jk ? 0.68 : 1.08, z: target.z };
}

function isSasaranItem(v: unknown): v is AirsoftSasaranItem {
  return isObject(v) && typeof v.x === "number" && typeof v.z === "number";
}

function isPoseItem(v: unknown): v is AirsoftPose {
  return isObject(v) && typeof v.id === "number" && typeof v.x === "number" && typeof v.z === "number";
}

function collectTargets(inst: AirsoftInstance): AirsoftTarget[] {
  const now = performance.now();
  const eye = getEyePos(inst);
  const list: AirsoftTarget[] = [];

  if (inst.mode === "latihan") {
    const arr = Array.isArray(inst.sasaran) ? inst.sasaran : [];
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      if (!isSasaranItem(s) || s.kena) continue;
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
        nama: `Target #${i + 1}`,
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
  const myId = typeof inst.saya === "number" ? inst.saya : null;
  const myTeam: 0 | 1 | null = myId != null ? (myId >= 5 ? 1 : 0) : null;
  let poses: unknown[] = [];
  try {
    const rawPoses = inst.poseLain(now);
    poses = Array.isArray(rawPoses) ? rawPoses : [];
  } catch {
    poses = [];
  }
  const kursi = Array.isArray(inst.lobi?.kursi) ? inst.lobi.kursi : [];
  const nameById = new Map<number, string>();
  for (const k of kursi) {
    if (isObject(k) && typeof k.id === "number") {
      nameById.set(k.id, typeof k.nama === "string" && k.nama ? k.nama : `Player #${k.id}`);
    }
  }

  for (const p of poses) {
    if (!isPoseItem(p) || !p.hidup) continue;
    if (myId != null && p.id === myId) continue;
    const pTeam: 0 | 1 = p.id >= 5 ? 1 : 0;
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
      nama: nameById.get(p.id) || `Enemy #${p.id}`,
      team: pTeam,
      x: p.x,
      z: p.z,
      jongkok: Boolean(p.jongkok),
      hidup: true,
      isi: Boolean(p.isi),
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

export function start(): () => void {
  // Dimuat di semua halaman game (SPA); loop & snapshot idle di luar /airsoft.
  console.log("[AirsoftInject] Main world injector initializing...");
  return startFeature((life) => {
    life.add(() => {
      aimLockState = null;
      if (autoShootActive) {
        autoShootActive = false;
        const inst = window.__KS_AIRSOFT_INSTANCE;
        if (isValidAirsoftInstance(inst)) {
          try { inst.setTembak(false); } catch { /* instance sedang dibongkar */ }
        }
      }
      visualState.esp2d = false;
      visualState.chams3d = false;
      hideEspCanvas();
      const overlay = document.getElementById?.("ks-airsoft-esp-overlay");
      if (overlay && typeof overlay.remove === "function") overlay.remove();
      syncChams3D(null);
    });

    function scanAirsoftFiber(): AirsoftInstance | null {
      if (isValidAirsoftInstance(window.__KS_AIRSOFT_INSTANCE)) {
        return window.__KS_AIRSOFT_INSTANCE;
      }
      window.__KS_AIRSOFT_INSTANCE = null;

      try {
        const canvas = document.querySelector("canvas");
        const candidates: Array<Element | null | undefined> = [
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

          const root: unknown = Reflect.get(el, key);
          let fiber: FiberNode | null = isObject(root) ? root : null;
          let depth = 0;
          while (fiber && depth++ < 50) {
            let hook = fiber.memoizedState;
            while (hook) {
              const s = hook.memoizedState;
              if (isObject(s) && isValidAirsoftInstance(s.current)) {
                window.__KS_AIRSOFT_INSTANCE = s.current;
                console.log("[AirsoftInject] Hooked Airsoft 3D instance via React Fiber!");
                return s.current;
              }
              hook = hook.next;
            }
            fiber = fiber.return ?? null;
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
          get(this: object) {
            return this.__ks_sasaran_val;
          },
          set(this: object, val: unknown) {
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

    function buildSnapshot(): AirsoftSnapshot {
      const inst = scanAirsoftFiber();
      if (!inst || !inst.me) return { ready: false };

      let fase = "siap";
      try {
        if (typeof inst.fase === "function") fase = inst.fase();
      } catch { /* instance sedang dibongkar */ }

      const targets = collectTargets(inst);
      const myId = typeof inst.saya === "number" ? inst.saya : null;
      const myTeam: 0 | 1 | null = myId != null ? (myId >= 5 ? 1 : 0) : null;

      return {
        ready: true,
        mode: inst.mode || "laga",
        st: inst.st || "tunggu",
        fase,
        kamera: inst.kamera || "menara",
        hidup: Boolean(inst.hidup),
        myId,
        myTeam,
        peluru: typeof inst.peluru === "number" ? inst.peluru : 0,
        reloading: Boolean(inst.isiSampai),
        me: {
          x: inst.me.x,
          z: inst.me.z,
          h: inst.me.h,
          dg: inst.me.dg,
          jk: Boolean(inst.me.jk),
          laju: typeof inst.me.laju === "number" ? inst.me.laju : 0
        },
        targets
      };
    }

    // ==========================================
    // AIM LOCK, AUTO SHOOT & AUTO RELOAD
    // ==========================================
    let aimLockState: { targetId: number | null; zona: AimZone } | null = null;
    let autoShootActive = false;

    function findLiveTarget(inst: AirsoftInstance, targetId: number | null): AirsoftTarget | null {
      const targets = collectTargets(inst);
      if (targetId != null) {
        const exact = targets.find((t) => t.id === targetId);
        if (exact) return exact;
      }
      return null;
    }

    function aimAtTarget(inst: AirsoftInstance, targetId: number | null, zona: AimZone): AirsoftTarget | false {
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

    function projectWorldToScreen(
      cam: AirsoftCamera | undefined,
      worldPos: Vec3,
      width: number,
      height: number
    ): { x: number; y: number } | null {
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

    function ensureEspCanvas(targetCanvas: Element | null): { overlay: HTMLCanvasElement; w: number; h: number } | null {
      let overlay = document.getElementById("ks-airsoft-esp-overlay") as HTMLCanvasElement | null;
      if (!overlay) {
        overlay = document.createElement("canvas");
        overlay.id = "ks-airsoft-esp-overlay";
        // Kanvas ESP fungsional di atas game: tata letak saja (tanpa warna/spasi).
        overlay.style.position = "fixed";
        overlay.style.pointerEvents = "none";
        overlay.style.zIndex = "2147483639";
        overlay.style.display = "none";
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

    function hideEspCanvas(): void {
      const overlay = document.getElementById?.("ks-airsoft-esp-overlay") as HTMLCanvasElement | null;
      if (overlay) {
        const ctx = overlay.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
        overlay.style.display = "none";
      }
    }

    function renderEsp2D(inst: AirsoftInstance | null | undefined): void {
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
        const basePos: Vec3 = { x: t.x, y: 0, z: t.z };
        const topPos: Vec3 = { x: t.x, y: t.jongkok ? AIRSOFT_CONST.tinggiJongkok : AIRSOFT_CONST.tinggiBerdiri, z: t.z };
        const pBase = projectWorldToScreen(cam, basePos, w, h);
        const pTop = projectWorldToScreen(cam, topPos, w, h);
        const pHead = projectWorldToScreen(cam, t.headPos, w, h);
        if (!pBase && !pHead && !pTop) continue;

        const anchor = (pHead || pTop || pBase)!;
        const dist = Math.round(t.dist);
        const inRange = t.dist <= AIRSOFT_CONST.jarakMaks;
        const color = !inRange ? "#94a3b8" : t.los ? "#4ade80" : "#f59e0b"; // design-allow: functional ESP box colour on game canvas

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
          ctx.fillStyle = t.los ? "#ef4444" : "#f59e0b"; // design-allow: functional ESP head dot on game canvas
          ctx.beginPath();
          ctx.arc(pHead.x, pHead.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        const tags = [t.los ? "LOS" : "blocked"];
        if (t.jongkok) tags.push("crouching");
        if (t.isi) tags.push("reloading");
        const label = `${t.nama} ${dist}m [${tags.join("·")}]`;
        ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
        const tw = ctx.measureText(label).width;
        const lx = anchor.x - tw / 2 - 4;
        const ly = by - 17;
        ctx.fillStyle = "rgba(15, 23, 42, 0.82)"; // design-allow: functional ESP label backing on game canvas
        ctx.fillRect(lx, ly, tw + 8, 15);
        ctx.fillStyle = color;
        ctx.fillText(label, lx + 4, ly + 11);
      }
    }

    const origObjProps = new WeakMap<ThreeMeshLike, { renderOrder: number; frustumCulled: boolean }>();
    const origMatProps = new WeakMap<ThreeMaterialLike, { depthTest: boolean; fog: boolean }>();
    const chamsModifiedNodes = new Set<ThreeMeshLike>();

    function restoreChamsNode(node: ThreeMeshLike): void {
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

    function applyChamsNode(node: ThreeMeshLike): void {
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

    function syncChams3D(inst: AirsoftInstance | null | undefined): void {
      if (!visualState.chams3d || !inst || !inst.arena) {
        if (chamsModifiedNodes.size > 0) {
          for (const node of Array.from(chamsModifiedNodes)) {
            restoreChamsNode(node);
          }
        }
        return;
      }

      const activeNodes = new Set<ThreeMeshLike>();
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

    // SPA: setelah pindah dari /airsoft, loop per-frame & snapshot berhenti. Frame terakhir di luar rute
    // membersihkan state/overlay lalu loop menunggu event konteks game (R6.0; sebelumnya cek ulang
    // tiap 500 ms) dan menyala lagi saat kembali ke /airsoft.
    const onAirsoftPage = (): boolean => window.location.pathname.startsWith("/airsoft");
    let offPageIdle = false;
    let rafId: number | null = null;
    let waitingForRoute = false;

    life.add(() => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    });

    function renderFrameLoop(): void {
      if (life.disposed) return;
      rafId = null;
      if (!onAirsoftPage()) {
        if (!offPageIdle) {
          offPageIdle = true;
          aimLockState = null;
          autoShootActive = false;
          renderEsp2D(null);
          syncChams3D(null);
        }
        waitingForRoute = true;
        return;
      }
      offPageIdle = false;
      const inst = window.__KS_AIRSOFT_INSTANCE;
      if (inst && aimLockState) {
        aimAtTarget(inst, aimLockState.targetId, aimLockState.zona);
      }
      renderEsp2D(inst);
      syncChams3D(inst);
      if (!life.disposed) {
        rafId = requestAnimationFrame(renderFrameLoop);
      }
    }
    rafId = requestAnimationFrame(renderFrameLoop);

    life.listen<CustomEvent>(window, "ks_airsoft_cmd", (e) => {
      const cmd = parseAirsoftCmd(e.detail);
      if (!cmd) return;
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
          aimLockState = { targetId: cmd.targetId, zona: cmd.zona };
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
          autoShootActive = cmd.value;
          inst.setTembak(autoShootActive);
          break;
        case "reload":
          if (typeof inst.isiUlang === "function") inst.isiUlang();
          break;
        case "crouch":
          if (typeof inst.setJongkok === "function") inst.setJongkok(cmd.value);
          break;
      }
    });

    // Broadcast live snapshot at 10Hz when on /airsoft (interval hanya hidup selama di rute).
    let stopSnapshotLoop: Disposer | null = null;
    function syncAirsoftRoute(): void {
      const on = onAirsoftPage();
      if (on && !stopSnapshotLoop) {
        stopSnapshotLoop = life.interval(() => {
          const snap = buildSnapshot();
          window.__KS_AIRSOFT_STATE = snap;
          window.dispatchEvent(new CustomEvent("ks_airsoft_state", { detail: snap }));
        }, 100);
      } else if (!on && stopSnapshotLoop) {
        stopSnapshotLoop();
        stopSnapshotLoop = null;
      }
      if (on && waitingForRoute && rafId === null && !life.disposed) {
        waitingForRoute = false;
        rafId = requestAnimationFrame(renderFrameLoop);
      }
    }
    watchGameContext(life, syncAirsoftRoute);
    syncAirsoftRoute();

    window.__KS_AIRSOFT_SOLVER = {
      AIRSOFT_CONST,
      checkLos,
      computeAimAngles,
      normAngle
    };

  });
}
