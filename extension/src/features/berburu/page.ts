// KampungSebelah Berburu Radar & Sniper - Main World Injector (v2.4.0)
// Mengaitkan langsung ke instance 3D Hutan Berburu (class A) untuk radar satwa, LOS pohon, & kalkulator balistik.
//
// Objek game (instance hutan, satwa, kamera, mesh) dan detail event ks_berburu_cmd tidak tepercaya:
// bentuknya diperiksa di runtime sebelum dibaca atau diubah. Balistik di ballistics.ts, navigasi
// (grid rintangan berbiaya, label wilayah, jalur berbobot) di nav.ts, medan (sungai/kubangan) di
// terrain.ts; modul ini menyambungkannya ke instance game dan ke content script.
import { watchGameContext } from "../../shared/game-context.ts";
import { startFeature, type Disposer, type Lifecycle } from "../../shared/lifecycle.ts";
import { SENAPAN, getZeroOffset, solveBallisticAim, stepBullet, type Vec3 } from "./ballistics.ts";
import {
  NAV_CELL_SIZE,
  buildObstacleGrid,
  buildWorldPathPositions,
  distanceToRegion,
  findForestPath,
  pickClearWalkYaw,
  regionAt,
  resampleArea,
  samplePathPoints,
  type CostFn,
  type NavGrid,
  type PassableFn,
  type PointXZ
} from "./nav.ts";
import { parseHutanTerrain, walkCostPerMeter } from "./terrain.ts";

// --- Bentuk objek game (bagian yang dipakai) ---

interface VectorLike {
  x: number;
  y: number;
  z: number;
  set?: (x: number, y: number, z: number) => unknown;
  clone?: () => VectorLike;
  project?: (cam: unknown) => unknown;
}

type VectorCtor = new (x?: number, y?: number, z?: number) => VectorLike;

interface CameraLike {
  position?: VectorLike;
  getWorldDirection?: (dir: VectorLike) => unknown;
  updateMatrixWorld?: () => unknown;
}

interface Object3DLike {
  updateMatrixWorld?: (force?: boolean) => unknown;
  getWorldPosition?: (target: VectorLike) => unknown;
  traverse?: (cb: (node: unknown) => void) => unknown;
  position?: VectorLike;
}

interface ColorLike {
  setHex?: (hex: number) => unknown;
  copy?: (other: unknown) => unknown;
  clone?: () => unknown;
}

interface MaterialLike {
  clone?: () => MaterialLike;
  color?: ColorLike | null;
  emissive?: ColorLike | null;
  emissiveIntensity?: unknown;
  map?: unknown;
  vertexColors?: unknown;
  transparent?: boolean;
  opacity?: number;
  depthTest?: unknown;
  depthWrite?: boolean;
  fog?: unknown;
  side?: number;
  needsUpdate?: boolean;
  isMeshBasicMaterial?: unknown;
  type?: unknown;
}

interface GeometryLike {
  type?: unknown;
  attributes?: { position?: { array?: unknown } | null } | null;
  setAttribute?: (name: string, attr: unknown) => unknown;
  computeBoundingSphere?: () => unknown;
  dispose?: () => unknown;
}

interface MeshLike {
  isMesh?: unknown;
  geometry?: GeometryLike | null;
  material?: MaterialLike | Array<MaterialLike | null> | null;
  renderOrder?: unknown;
  frustumCulled?: unknown;
  visible?: boolean;
  parent?: unknown;
  name?: string;
}

interface SceneLike {
  traverse?: (cb: (obj: unknown) => void) => unknown;
  add?: (obj: unknown) => unknown;
  remove?: (obj: unknown) => unknown;
}

interface RawSatwa {
  i?: unknown;
  jenis?: unknown;
  x: number;
  y?: unknown;
  z: number;
  keadaan?: unknown;
  waspada?: unknown;
  laju?: unknown;
  hadap?: unknown;
  tunda?: unknown;
  obj?: Object3DLike | null;
  m?: { kepala?: unknown; dada?: unknown } | null;
  a?: { tinggi?: unknown; nama?: unknown; seruduk?: unknown; energi_kepala?: unknown } | null;
}

interface BerburuInstance {
  satwa: unknown[];
  tembak: (...args: never[]) => unknown;
  keadaan: () => unknown;
  me: { x: number; y?: unknown; z: number; mata?: unknown; v?: unknown };
  cam: CameraLike;
  renderer?: { domElement?: HTMLElement | null } | null;
  yaw?: unknown;
  pitch?: unknown;
  L?: { angin?: { x?: unknown; z?: unknown; arah?: unknown; laju?: unknown } | null; tinggi?: (x: number, z: number) => unknown } | null;
  H?: { id?: unknown; nama?: unknown; luas_m?: unknown; masuk?: unknown; benih?: unknown; sungai?: unknown; kubangan?: unknown } | null;
  /** Petak 40 m yang sedang dimuat game (kunci `${cx},${cz}`); batang pohon hanya dikenal `bebas` di sini. */
  petak?: unknown;
  potongBatang?: (from: unknown, to: unknown) => unknown;
  bebas?: (x: number, z: number) => unknown;
  input?: { sx: number; sy: number } | null;
  setLari?: (on: boolean) => unknown;
  setBidik?: (on: boolean) => unknown;
  setJongkok?: (on: boolean) => unknown;
  setTahan?: (on: boolean) => unknown;
  mauBidik?: unknown;
  jongkok?: unknown;
  tahan?: unknown;
  bidik?: unknown;
  senapan?: { mengokang?: unknown } | null;
  kunci?: unknown;
  jatuh?: unknown;
  scene?: SceneLike | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";
/** Angka truthy (seperti `v || fallback` pada kode lama), selain itu fallback. */
const numOr = (v: unknown, fallback: number): number => (typeof v === "number" && v ? v : fallback);
/** Angka apa adanya; selain angka menjadi NaN (aritmetika kode lama atas undefined juga NaN). */
const rawNum = (v: unknown): number => (typeof v === "number" ? v : NaN);

/** Konstruktor objek (mis. THREE.Vector3 milik game) bila ada. */
function ctorOf<T>(v: unknown): T | null {
  if (!isObject(v)) return null;
  const c: unknown = v.constructor;
  return typeof c === "function" ? (c as T) : null;
}

export function isValidBerburuInstance(inst: unknown): inst is BerburuInstance {
  if (!isObject(inst)) return false;
  const me = inst.me;
  const renderer = inst.renderer;
  const dom = isObject(renderer) ? renderer.domElement : null;
  return (
    Array.isArray(inst.satwa) &&
    typeof inst.tembak === "function" &&
    typeof inst.keadaan === "function" &&
    isObject(me) && typeof me.x === "number" && typeof me.z === "number" &&
    Boolean(inst.cam) &&
    (!dom || (isObject(dom) && dom.isConnected === true))
  );
}

function isSatwa(s: unknown): s is RawSatwa {
  return isObject(s) && typeof s.x === "number" && typeof s.z === "number";
}

// --- Perintah dari content script (ks_berburu_cmd) ---

export type AimZona = "kepala" | "dada";

export type BerburuCmd =
  | { action: "setWallhack"; esp2d?: boolean; chams3d?: boolean; filter?: string }
  | { action: "aim"; satwaId: number | null; zona: AimZona; scope: boolean; breath: boolean }
  | { action: "stopAim" }
  | { action: "walk"; x: number; z: number; stopRadius: number; crouch: boolean; run: boolean }
  | { action: "stopWalk" }
  | { action: "crouch" | "scope" | "breath"; value: boolean }
  | { action: "dodge"; dir: number; durationMs: number; targetX?: number; targetZ?: number };

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Validasi detail ks_berburu_cmd (bisa dipalsukan halaman). Perintah tak dikenal/rusak = null. */
export function parseBerburuCmd(raw: unknown): BerburuCmd | null {
  if (!isObject(raw) || typeof raw.action !== "string") return null;
  switch (raw.action) {
    case "setWallhack": {
      const cmd: BerburuCmd = { action: "setWallhack" };
      if (typeof raw.esp2d === "boolean") cmd.esp2d = raw.esp2d;
      if (typeof raw.chams3d === "boolean") cmd.chams3d = raw.chams3d;
      if (typeof raw.filter === "string") cmd.filter = raw.filter;
      return cmd;
    }
    case "aim":
      return {
        action: "aim",
        satwaId: finite(raw.satwaId) ? raw.satwaId : null,
        zona: raw.zona === "dada" ? "dada" : "kepala",
        scope: raw.scope !== false,
        breath: raw.breath !== false
      };
    case "stopAim":
      return { action: "stopAim" };
    case "walk":
      if (!finite(raw.x) || !finite(raw.z)) return null;
      return {
        action: "walk",
        x: raw.x,
        z: raw.z,
        stopRadius: finite(raw.stopRadius) ? raw.stopRadius : 2.0,
        crouch: Boolean(raw.crouch),
        run: Boolean(raw.run)
      };
    case "stopWalk":
      return { action: "stopWalk" };
    case "crouch":
    case "scope":
    case "breath":
      return { action: raw.action, value: Boolean(raw.value) };
    case "dodge": {
      const cmd: BerburuCmd = {
        action: "dodge",
        dir: finite(raw.dir) && raw.dir !== 0 ? raw.dir : 1,
        durationMs: finite(raw.durationMs) && raw.durationMs !== 0 ? raw.durationMs : 900
      };
      if (typeof raw.targetX === "number") cmd.targetX = raw.targetX;
      if (typeof raw.targetZ === "number") cmd.targetZ = raw.targetZ;
      return cmd;
    }
    default:
      return null;
  }
}

// --- Wallhack: 2D ESP Overlay + 3D Chams ---

export interface WallhackState { esp2d: boolean; chams3d: boolean; filter: string }

/** Keadaan awal wallhack: ESP 2D dan Chams 3D selalu mulai OFF. */
export function createWallhackState(): WallhackState {
  return { esp2d: false, chams3d: false, filter: "babi" };
}

export function matchesWallhackFilter(s: { keadaan?: unknown; jenis?: unknown } | null | undefined, filterMode: string): boolean {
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

// --- Snapshot yang dikirim ke content script ---

export interface BerburuPageAnimal {
  i: unknown;
  jenis: unknown;
  nama: unknown;
  x: number;
  y: number;
  z: number;
  dist: number;
  bearing: number;
  relAngle: number;
  keadaan: unknown;
  waspada: number;
  laju: number;
  hidup: boolean;
  sekarat: boolean;
  seruduk: boolean;
  energiKepala: number;
  energiSampai: number;
  aimErr: number;
  los: boolean;
  /** Satu wilayah jalan dengan warga (tidak terpisah sungai/rintangan). */
  reachable: boolean;
  /** Jarak (m) terdekat yang bisa dicapai warga ke satwa ini (0 bila terjangkau). */
  reachDist: number;
  headPos: Vec3;
  chestPos: Vec3;
}

export type BerburuPageSnapshot =
  | { ready: false }
  | {
      ready: true;
      hutan: { id: unknown; nama: unknown; luas_m: unknown; masuk: unknown } | null;
      me: { x: number; y: number; z: number; v: number; yaw: unknown; pitch: unknown; aimLockedId: number | null };
      camPos: Vec3;
      wind: { x: number; z: number; arah: number; laju: number };
      state: unknown;
      animals: BerburuPageAnimal[];
    };

declare global {
  interface Window {
    /** Instance game yang terkait; dibaca ulang lewat isValidBerburuInstance (bisa basi/dipalsukan). */
    __KS_BERBURU_INSTANCE?: unknown;
    __KS_BERBURU_STATE?: BerburuPageSnapshot;
    __KS_BERBURU_SOLVER?: {
      stepBullet: typeof stepBullet;
      getZeroOffset: typeof getZeroOffset;
      solveBallisticAim: typeof solveBallisticAim;
      buildObstacleGrid: typeof buildObstacleGrid;
      findForestPath: typeof findForestPath;
    };
  }
  interface Object {
    __ks_satwa_val?: unknown;
  }
}

const ESP_OVERLAY_ID = "ks-berburu-esp-overlay";

function runInjector(life: Lifecycle): void {
  function currentInstance(): BerburuInstance | null {
    const inst = window.__KS_BERBURU_INSTANCE;
    return isValidBerburuInstance(inst) ? inst : null;
  }

  const passFnOf = (inst: BerburuInstance): PassableFn | null => {
    const bebas = inst.bebas;
    return typeof bebas === "function" ? (x, z) => bebas.call(inst, x, z) : null;
  };

  function scanBerburuFiber(): BerburuInstance | null {
    const existing = currentInstance();
    if (existing) return existing;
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

        let fiber: unknown = Reflect.get(el, key);
        let depth = 0;
        while (isObject(fiber) && depth++ < 45) {
          let hook: unknown = fiber.memoizedState;
          while (isObject(hook)) {
            const s = hook.memoizedState;
            if (isObject(s) && s.current && isValidBerburuInstance(s.current)) {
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

  // Fallback prototype hook (if property is assigned directly). Tidak dicabut saat stop(): instance
  // game menyimpan nilainya lewat accessor ini, jadi mencabutnya akan merusak game yang sedang jalan.
  try {
    const desc = Object.getOwnPropertyDescriptor(Object.prototype, "satwa");
    if (!desc) {
      Object.defineProperty(Object.prototype, "satwa", {
        configurable: true,
        enumerable: false,
        get(this: object) {
          return this.__ks_satwa_val;
        },
        set(this: object, val: unknown) {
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

  function getWorldPos(obj: unknown): Vec3 | null {
    if (!isObject(obj) || typeof obj.getWorldPosition !== "function") return null;
    const o = obj as Object3DLike;
    try {
      const Ctor = ctorOf<VectorCtor>(o.position);
      const v: VectorLike = Ctor ? new Ctor() : { x: 0, y: 0, z: 0, set() {} };
      o.getWorldPosition?.(v);
      return { x: v.x, y: v.y, z: v.z };
    } catch {
      return null;
    }
  }

  function makeVecLike(camPos: VectorLike, x: number, y: number, z: number): VectorLike {
    if (camPos && typeof camPos.clone === "function") {
      const v = camPos.clone();
      v.set?.(x, y, z);
      return v;
    }
    return { x, y, z };
  }

  function camPosOf(inst: BerburuInstance): Vec3 {
    const p = inst.cam.position;
    return p
      ? { x: p.x, y: p.y, z: p.z }
      : { x: inst.me.x, y: rawNum(inst.me.y) + rawNum(inst.me.mata), z: inst.me.z };
  }

  /** Arah kamera sebenarnya (yaw, pitch) bila kamera mendukung getWorldDirection. */
  function cameraDirection(inst: BerburuInstance): { yaw: number; pitch: number } | null {
    const cam = inst.cam;
    if (typeof cam.getWorldDirection !== "function" || !cam.position) return null;
    const Ctor = ctorOf<VectorCtor>(cam.position);
    if (!Ctor) return null;
    const dir = new Ctor();
    cam.getWorldDirection(dir);
    return { yaw: Math.atan2(dir.x, dir.z), pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))) };
  }

  let lastSnapshot: BerburuPageSnapshot = { ready: false };

  function buildSnapshot(): BerburuPageSnapshot {
    const inst = scanBerburuFiber();
    if (!inst) {
      return { ready: false };
    }
    const nav = ensureObstacleGrid(inst);
    const reach = reachInfo(nav, inst.me.x, inst.me.z);
    let state: unknown = null;
    try {
      state = inst.keadaan();
    } catch {
      return { ready: false };
    }
    const camPos = camPosOf(inst);
    const angin = inst.L?.angin;
    const wind = angin ? {
      x: numOr(angin.x, 0),
      z: numOr(angin.z, 0),
      arah: numOr(angin.arah, 0),
      laju: numOr(angin.laju, 0)
    } : { x: 0, z: 0, arah: 0, laju: 0 };

    let camYaw = numOr(inst.yaw, 0);
    let camPitch = numOr(inst.pitch, 0);
    try {
      const dir = cameraDirection(inst);
      if (dir) {
        camYaw = dir.yaw;
        camPitch = dir.pitch;
      }
    } catch { /* kamera sedang dibongkar */ }

    const instYaw = rawNum(inst.yaw);
    const animals: BerburuPageAnimal[] = [];
    for (const s of inst.satwa) {
      if (!isSatwa(s) || s.keadaan === "diambil" || s.keadaan === "sembunyi") continue;
      const dx = s.x - inst.me.x;
      const dz = s.z - inst.me.z;
      const dist = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz);
      const relAngle = Math.atan2(Math.sin(bearing - instYaw), Math.cos(bearing - instYaw));
      const sy = numOr(s.y, 0);
      const tinggi = numOr(s.a?.tinggi, 0.4);

      let headPos: Vec3 | null = null;
      let chestPos: Vec3 | null = null;
      if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
        s.obj.updateMatrixWorld(true);
      }
      if (s.m) {
        headPos = getWorldPos(s.m.kepala);
        chestPos = getWorldPos(s.m.dada);
      }
      const isBesar = s.jenis === "celeng" || s.jenis === "babi-hutan";
      if (!headPos) {
        if (isBesar && typeof s.hadap === "number") {
          // Large horizontal animals: head is forward from body root, below back height
          const fwd = tinggi * 0.5;
          headPos = {
            x: s.x + Math.sin(s.hadap) * fwd,
            y: sy + tinggi * 0.85,
            z: s.z + Math.cos(s.hadap) * fwd
          };
        } else {
          headPos = { x: s.x, y: sy + tinggi, z: s.z };
        }
      } else if (isBesar) {
        // Bone exists: aim slightly higher on the skull for reliable headshot
        headPos = { x: headPos.x, y: headPos.y + 0.06, z: headPos.z };
      }
      if (!chestPos) {
        chestPos = { x: s.x, y: sy + tinggi * 0.7, z: s.z };
      }

      let los = true;
      const potong = inst.potongBatang;
      const p0 = inst.cam.position;
      if (s.keadaan !== "mati" && typeof potong === "function" && p0) {
        try {
          const p1 = makeVecLike(p0, headPos.x, headPos.y, headPos.z);
          los = potong.call(inst, p0, p1) == null;
          if (los && dist > 15) {
            const perpX = Math.cos(bearing) * 0.12;
            const perpZ = -Math.sin(bearing) * 0.12;
            const p1L = makeVecLike(p0, headPos.x + perpX, headPos.y, headPos.z + perpZ);
            const p1R = makeVecLike(p0, headPos.x - perpX, headPos.y, headPos.z - perpZ);
            if (potong.call(inst, p0, p1L) != null || potong.call(inst, p0, p1R) != null) {
              los = false;
            }
          }
        } catch {
          los = true;
        }
      }

      const speed = numOr(s.laju, 0);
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
        y: Math.round(sy * 100) / 100,
        z: Math.round(s.z * 100) / 100,
        dist: Math.round(dist * 10) / 10,
        bearing,
        relAngle,
        keadaan: s.keadaan,
        waspada: numOr(s.waspada, 0),
        laju: Math.round(speed * 100) / 100,
        hidup: s.keadaan !== "mati",
        sekarat: typeof s.tunda === "number" && s.tunda > 0,
        seruduk: !!s.a?.seruduk,
        energiKepala: numOr(s.a?.energi_kepala, 0.3),
        energiSampai: Math.round(aimHead.energy * 100) / 100,
        aimErr: Math.round(aimErr * 10000) / 10000,
        los,
        ...reach(s.x, s.z),
        headPos,
        chestPos
      });
    }

    const H = inst.H;
    return {
      ready: true,
      hutan: H ? { id: H.id, nama: H.nama, luas_m: H.luas_m, masuk: H.masuk } : null,
      me: {
        x: Math.round(inst.me.x * 100) / 100,
        y: Math.round(rawNum(inst.me.y) * 100) / 100,
        z: Math.round(inst.me.z * 100) / 100,
        v: numOr(inst.me.v, 0),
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

  // --- Jalan otomatis ---

  interface WalkTarget { x: number; z: number; stopRadius: number; crouch: boolean; run: boolean }
  interface WalkPath { points: PointXZ[]; idx: number; goalX: number; goalZ: number; reachable: boolean; computedAt: number; navVersion: number }

  let autoWalkTarget: WalkTarget | null = null;
  let stopWalkTimer: (() => void) | null = null;
  /** Ukuran petak game (konstanta f di bundle) untuk sampling ulang petak yang baru dimuat. */
  const GAME_PETAK_M = 40;
  let cachedNavGrid: (NavGrid & { hutanId: unknown; petakSampled: Set<string> }) | null = null;
  /** Naik tiap kali grid berubah (petak baru dimuat) → jalur aktif & cache jarak wilayah basi. */
  let navVersion = 0;
  let reachCache: { navVersion: number; region: number; dist: Float32Array } | null = null;
  let activeWalkPath: WalkPath | null = null;

  // Deteksi macet: bila posisi tidak bergeser STUCK_MOVE_M selama STUCK_MS saat jalan, jalur dihitung
  // ulang dan karakter menyamping sebentar (bergantian kiri/kanan) untuk lepas dari pohon/batu.
  const STUCK_MS = 1500;
  const STUCK_MOVE_M = 0.5;
  const UNSTICK_MS = 600;
  let stuckAnchor: { x: number; z: number; at: number } | null = null;
  let unstickUntil = 0;
  let unstickDir: 1 | -1 = 1;

  const hasWalkPath = (): boolean => Boolean(activeWalkPath && activeWalkPath.points.length >= 2);

  function costFnOf(inst: BerburuInstance): CostFn | null {
    const H = parseHutanTerrain(inst.H);
    return H ? (x, z) => walkCostPerMeter(H, x, z) : null;
  }

  function loadedPetakKeys(inst: BerburuInstance): string[] {
    const petak = inst.petak;
    if (!(petak instanceof Map)) return [];
    const keys: string[] = [];
    for (const k of petak.keys()) {
      if (typeof k === "string" && /^-?\d+,-?\d+$/.test(k)) keys.push(k);
    }
    return keys;
  }

  /**
   * Grid jalan per hutan. Medan (tepi hutan, air dalam) dari `bebas` sudah lengkap sejak awal, tetapi
   * batang pohon hanya dikenal untuk petak yang sedang dimuat game (radius ±104 m), jadi petak yang
   * baru dimuat disampel ulang sekali.
   */
  function ensureObstacleGrid(inst: BerburuInstance): NavGrid | null {
    const luas = inst.H?.luas_m;
    const passFn = passFnOf(inst);
    if (!luas || !passFn) return null;
    const dims = isObject(luas) ? luas : {};
    const hutanId = inst.H?.id || `${String(dims.w)}x${String(dims.h)}`;
    const costFn = costFnOf(inst);
    if (!cachedNavGrid || cachedNavGrid.hutanId !== hutanId) {
      const built = buildObstacleGrid(dims.w, dims.h, NAV_CELL_SIZE, passFn, costFn);
      cachedNavGrid = { hutanId, petakSampled: new Set(loadedPetakKeys(inst)), ...built };
      navVersion++;
      return cachedNavGrid;
    }
    const nav = cachedNavGrid;
    let changed = false;
    for (const key of loadedPetakKeys(inst)) {
      if (nav.petakSampled.has(key)) continue;
      nav.petakSampled.add(key);
      const [cx, cz] = key.split(",").map(Number) as [number, number];
      const x0 = cx * GAME_PETAK_M;
      const z0 = cz * GAME_PETAK_M;
      resampleArea(nav, x0, z0, x0 + GAME_PETAK_M, z0 + GAME_PETAK_M, passFn, costFn);
      changed = true;
    }
    if (changed) navVersion++;
    return nav;
  }

  /** Penilai keterjangkauan satwa dari posisi warga (wilayah grid yang sama + jarak terdekat). */
  function reachInfo(nav: NavGrid | null, meX: number, meZ: number): (x: number, z: number) => { reachable: boolean; reachDist: number } {
    if (!nav) return () => ({ reachable: true, reachDist: 0 });
    const myRegion = regionAt(nav, meX, meZ);
    if (myRegion <= 0) return () => ({ reachable: true, reachDist: 0 });
    if (!reachCache || reachCache.navVersion !== navVersion || reachCache.region !== myRegion) {
      reachCache = { navVersion, region: myRegion, dist: distanceToRegion(nav, myRegion) };
    }
    const dist = reachCache.dist;
    return (x, z) => {
      if (regionAt(nav, x, z) === myRegion) return { reachable: true, reachDist: 0 };
      const gx = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / nav.cellSize)));
      const gz = Math.max(0, Math.min(nav.rows - 1, Math.floor(z / nav.cellSize)));
      const d = dist[gz * nav.cols + gx];
      return { reachable: false, reachDist: d !== undefined && Number.isFinite(d) ? Math.round(d * 10) / 10 : 999 };
    };
  }

  function stopWalk(): void {
    autoWalkTarget = null;
    activeWalkPath = null;
    stuckAnchor = null;
    unstickUntil = 0;
    if (stopWalkTimer) {
      stopWalkTimer();
      stopWalkTimer = null;
    }
    const inst = currentInstance();
    if (inst && inst.input) {
      inst.input.sx = 0;
      inst.input.sy = 0;
    }
    if (inst && typeof inst.setLari === "function") {
      inst.setLari(false);
    }
  }

  function refreshWalkPath(inst: BerburuInstance, targetX: number, targetZ: number): void {
    const nav = ensureObstacleGrid(inst);
    const res = findForestPath(nav, inst.me.x, inst.me.z, targetX, targetZ, passFnOf(inst));
    activeWalkPath = {
      points: res.points,
      idx: 1,
      goalX: targetX,
      goalZ: targetZ,
      reachable: res.reachable,
      computedAt: Date.now(),
      navVersion
    };
  }

  function walkTick(): void {
    const cur = currentInstance();
    if (!cur || !autoWalkTarget || cur.kunci || numOr(cur.jatuh, 0) > 0) {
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

    const now = Date.now();
    // Grid berubah (petak baru dimuat → batang pohon baru dikenal): hitung ulang jalur, paling sering 1x/1,5 dtk.
    if (activeWalkPath && activeWalkPath.navVersion !== navVersion && now - activeWalkPath.computedAt > 1500) {
      refreshWalkPath(cur, autoWalkTarget.x, autoWalkTarget.z);
    }
    // Tujuan di wilayah lain (seberang sungai): jalur berakhir di tepi terdekat. Sampai di sana, diam
    // (tunggu tembakan/target lain) — jangan maju ke air dalam yang tidak bisa diseberangi.
    const pathEnd = activeWalkPath && !activeWalkPath.reachable ? activeWalkPath.points[activeWalkPath.points.length - 1] : null;
    if (activeWalkPath && !activeWalkPath.reachable && (!pathEnd || Math.hypot(pathEnd.x - cur.me.x, pathEnd.z - cur.me.z) < 1.5 || activeWalkPath.points.length < 2)) {
      stuckAnchor = null;
      if (cur.input) {
        cur.input.sx = 0;
        cur.input.sy = 0;
      }
      return;
    }
    if (!stuckAnchor || Math.hypot(cur.me.x - stuckAnchor.x, cur.me.z - stuckAnchor.z) > STUCK_MOVE_M) {
      stuckAnchor = { x: cur.me.x, z: cur.me.z, at: now };
    } else if (now >= unstickUntil && now - stuckAnchor.at > STUCK_MS) {
      unstickDir = unstickDir === 1 ? -1 : 1;
      unstickUntil = now + UNSTICK_MS;
      stuckAnchor = { x: cur.me.x, z: cur.me.z, at: now };
      refreshWalkPath(cur, autoWalkTarget.x, autoWalkTarget.z);
    }
    if (now < unstickUntil) {
      if (cur.input) {
        cur.input.sx = unstickDir;
        cur.input.sy = 0;
      }
      return;
    }

    let steerX = autoWalkTarget.x;
    let steerZ = autoWalkTarget.z;
    const path = activeWalkPath;
    if (path && path.points.length >= 2) {
      while (path.idx < path.points.length - 1) {
        const wpCur = path.points[path.idx]!;
        const wpNext = path.points[path.idx + 1]!;
        const distWp = Math.hypot(wpCur.x - cur.me.x, wpCur.z - cur.me.z);
        const passed =
          (wpNext.x - wpCur.x) * (cur.me.x - wpCur.x) + (wpNext.z - wpCur.z) * (cur.me.z - wpCur.z) > 0 &&
          distWp < 6;
        if (distWp < 2.2 || passed) {
          path.idx++;
        } else {
          break;
        }
      }
      const wp = path.points[Math.min(path.idx, path.points.length - 1)]!;
      steerX = wp.x;
      steerZ = wp.z;
    }

    const desiredYaw = Math.atan2(steerX - cur.me.x, steerZ - cur.me.z);
    cur.yaw = pickClearWalkYaw(cur.me, passFnOf(cur), desiredYaw);
    cur.pitch = 0;
    if (cur.input) {
      cur.input.sx = 0;
      cur.input.sy = 1;
    }
  }

  function startWalk(inst: BerburuInstance, targetX: number, targetZ: number, stopRadius = 2.0, crouch = false, run = false): void {
    autoWalkTarget = { x: targetX, z: targetZ, stopRadius, crouch, run };
    let offPath = false;
    if (activeWalkPath && activeWalkPath.points.length >= 2) {
      const wpCur = activeWalkPath.points[Math.min(activeWalkPath.idx, activeWalkPath.points.length - 1)]!;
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
    if (stopWalkTimer) return;
    stopWalkTimer = life.interval(walkTick, 50);
  }

  // --- Bidik ---

  interface AimLock { satwaId: number | null; zona: AimZona; openScope: boolean; holdBreath: boolean }
  let aimLockState: AimLock | null = null;

  function aimAt(satwaId: number | null, zona: AimZona = "kepala", openScope = true, holdBreath = true): boolean {
    const inst = currentInstance();
    if (!inst) return false;
    const s = inst.satwa.find((item): item is RawSatwa => isSatwa(item) && item.i === satwaId);
    if (!s) return false;

    if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
      s.obj.updateMatrixWorld(true);
    }
    const targetObj = zona === "dada" ? s.m?.dada : s.m?.kepala;
    const bonePos = getWorldPos(targetObj);
    const isBesar = s.jenis === "celeng" || s.jenis === "babi-hutan";
    const tinggiVal = numOr(s.a?.tinggi, 0.4);
    const targetPos: Vec3 = bonePos
      ? (isBesar && zona === "kepala"
          ? { x: bonePos.x, y: bonePos.y + 0.06, z: bonePos.z }
          : { x: bonePos.x, y: bonePos.y, z: bonePos.z })
      : (isBesar && zona === "kepala" && typeof s.hadap === "number"
          ? { x: s.x + Math.sin(s.hadap) * tinggiVal * 0.5, y: numOr(s.y, 0) + tinggiVal * 0.85, z: s.z + Math.cos(s.hadap) * tinggiVal * 0.5 }
          : { x: s.x, y: numOr(s.y, 0) + tinggiVal * (zona === "dada" ? 0.7 : 1.0), z: s.z });

    // Lead moving target slightly based on bullet travel time
    const dist = Math.hypot(targetPos.x - inst.me.x, targetPos.z - inst.me.z);
    const flightTime = dist / SENAPAN.laju;
    const speed = numOr(s.laju, 0);
    if (speed > 0.1 && typeof s.hadap === "number") {
      targetPos.x += Math.sin(s.hadap) * speed * flightTime;
      targetPos.z += Math.cos(s.hadap) * speed * flightTime;
    }

    const camPos = camPosOf(inst);
    const angin = inst.L?.angin;
    const wind = angin
      ? { x: typeof angin.x === "number" ? angin.x : 0, z: typeof angin.z === "number" ? angin.z : 0 }
      : { x: 0, z: 0 };

    const sol = solveBallisticAim(camPos, targetPos, wind);

    // Compensate for scope sway & recoil between inst.yaw/pitch and actual camera direction
    let swayYaw = 0;
    let swayPitch = 0;
    try {
      const dir = cameraDirection(inst);
      if (dir) {
        const instYaw = rawNum(inst.yaw);
        swayYaw = Math.atan2(Math.sin(dir.yaw - instYaw), Math.cos(dir.yaw - instYaw));
        swayPitch = dir.pitch - rawNum(inst.pitch);
      }
    } catch { /* kamera sedang dibongkar */ }

    inst.yaw = sol.yaw - swayYaw;
    inst.pitch = sol.pitch - swayPitch;
    if (openScope && typeof inst.setBidik === "function" && !inst.mauBidik) {
      inst.setBidik(true);
    }
    if (typeof inst.setTahan === "function") {
      if (inst.senapan?.mengokang) {
        if (inst.tahan) inst.setTahan(false);
      } else if (holdBreath && numOr(inst.bidik, 0) > 0.93) {
        inst.setTahan(true);
      }
    }
    return true;
  }

  function startAimLock(satwaId: number | null, zona: AimZona = "kepala", openScope = true, holdBreath = true): void {
    aimLockState = { satwaId, zona, openScope, holdBreath };
  }
  function stopAimLock(): void {
    aimLockState = null;
  }

  // --- Wallhack ---

  const wallhackState = createWallhackState();

  function projectWorldToScreen(inst: BerburuInstance, worldPos: Vec3 | null, width: number, height: number): { x: number; y: number } | null {
    const cam = inst.cam;
    if (!cam || !worldPos || !cam.position) return null;
    try {
      const Ctor = ctorOf<VectorCtor>(cam.position);
      if (!Ctor) return null;
      const v = new Ctor(worldPos.x, worldPos.y, worldPos.z);
      if (typeof v.project !== "function") return null;

      // Check if point is in front of camera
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
    let overlay = document.getElementById(ESP_OVERLAY_ID) as HTMLCanvasElement | null;
    if (!overlay) {
      overlay = document.createElement("canvas");
      overlay.id = ESP_OVERLAY_ID;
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
    const overlay = document.getElementById(ESP_OVERLAY_ID) as HTMLCanvasElement | null;
    if (overlay) {
      const ctx = overlay.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.display = "none";
    }
  }

  function getGroundY(inst: BerburuInstance, x: number, z: number): number {
    const tinggi = inst.L?.tinggi;
    if (typeof tinggi === "function") {
      try {
        const y = tinggi.call(inst.L, x, z);
        if (typeof y === "number" && Number.isFinite(y)) return y;
      } catch { /* terrain belum siap */ }
    }
    const meY = inst.me.y;
    return typeof meY === "number" && Number.isFinite(meY) ? meY : 0;
  }

  /** Titik jalur tersisa, diawali posisi pemain. */
  function remainingPathPoints(inst: BerburuInstance, path: WalkPath): PointXZ[] {
    return [
      { x: inst.me.x, z: inst.me.z },
      ...path.points.slice(Math.min(path.idx, path.points.length - 1))
    ];
  }

  function renderWalkPath3D(inst: BerburuInstance, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const path = activeWalkPath;
    if (!path || path.points.length < 2) return;
    const pts = remainingPathPoints(inst, path);
    if (pts.length < 2) return;

    const sampled = samplePathPoints(pts, 2.5, (x, z) => getGroundY(inst, x, z), 0.18);
    const projected = sampled.map((p) => projectWorldToScreen(inst, p, w, h));
    const isRun = !!autoWalkTarget?.run;
    const strokeColor = isRun ? "#4ade80" : "#38bdf8"; // design-allow: functional ESP path line on game canvas

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const drawPolyline = (color: string, width: number, dashed: boolean): void => {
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

    drawPolyline("rgba(6, 17, 26, 0.78)", 5.5, false); // design-allow: functional ESP path outline on game canvas
    drawPolyline(strokeColor, 2.5, true);
    ctx.setLineDash([]);

    // Draw turn waypoints
    for (let i = 1; i < pts.length - 1; i++) {
      const wp = pts[i]!;
      const p = projectWorldToScreen(inst, { x: wp.x, y: getGroundY(inst, wp.x, wp.z) + 0.2, z: wp.z }, w, h);
      if (!p) continue;
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw destination ring
    const goal = pts[pts.length - 1]!;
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

  interface WorldPathCtors {
    MeshCtor: new (geo: GeometryLike, mat: MaterialLike) => MeshLike;
    GeoCtor: new () => GeometryLike;
    AttrCtor: new (array: Float32Array, itemSize: number) => unknown;
    baseMat: MaterialLike;
  }

  let worldPathMesh: MeshLike | null = null;
  let worldPathCtors: WorldPathCtors | null = null;
  let lastWorldPathKey = "";

  const asMesh = (obj: unknown): MeshLike | null => (typeof obj === "object" && obj !== null ? (obj as MeshLike) : null);
  const materialsOf = (node: MeshLike): Array<MaterialLike | null> =>
    Array.isArray(node.material) ? node.material : [node.material ?? null];

  function findWorldPathConstructors(inst: BerburuInstance): WorldPathCtors | null {
    if (worldPathCtors) return worldPathCtors;
    const scene = inst.scene;
    if (!scene || typeof scene.traverse !== "function") return null;
    const found: {
      MeshCtor: WorldPathCtors["MeshCtor"] | null;
      GeoCtor: WorldPathCtors["GeoCtor"] | null;
      AttrCtor: WorldPathCtors["AttrCtor"] | null;
      basicMat: MaterialLike | null;
      anyMat: MaterialLike | null;
    } = { MeshCtor: null, GeoCtor: null, AttrCtor: null, basicMat: null, anyMat: null };

    scene.traverse((raw) => {
      const obj = asMesh(raw);
      if (!obj || !obj.isMesh || !obj.geometry || !obj.material) return;
      if (!found.MeshCtor) found.MeshCtor = ctorOf<WorldPathCtors["MeshCtor"]>(obj);
      const posAttr = obj.geometry.attributes?.position;
      if (posAttr && posAttr.array instanceof Float32Array) {
        if (!found.GeoCtor && obj.geometry.type === "BufferGeometry") {
          found.GeoCtor = ctorOf<WorldPathCtors["GeoCtor"]>(obj.geometry);
        }
        if (!found.AttrCtor) found.AttrCtor = ctorOf<WorldPathCtors["AttrCtor"]>(posAttr);
      }
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && typeof mat.clone === "function") {
        if ((mat.isMeshBasicMaterial || mat.type === "MeshBasicMaterial") && !found.basicMat) {
          found.basicMat = mat;
        }
        if (!found.anyMat) found.anyMat = mat;
      }
    });

    const { MeshCtor, GeoCtor, AttrCtor } = found;
    const baseMat = found.basicMat || found.anyMat;
    if (!MeshCtor || !GeoCtor || !AttrCtor || !baseMat) return null;
    worldPathCtors = { MeshCtor, GeoCtor, AttrCtor, baseMat };
    return worldPathCtors;
  }

  function syncWorldWalkPath3D(inst: BerburuInstance | null): boolean {
    const path = activeWalkPath;
    if (!path || path.points.length < 2 || !inst?.scene) {
      if (worldPathMesh) worldPathMesh.visible = false;
      return false;
    }
    const scene = inst.scene;

    const ctors = findWorldPathConstructors(inst);
    if (!ctors) {
      if (worldPathMesh) worldPathMesh.visible = false;
      return false;
    }

    const colorHex = autoWalkTarget?.run ? 0x4ade80 : 0x38bdf8;
    const pathKey = `${Math.round(inst.me.x * 2)},${Math.round(inst.me.z * 2)}:${path.idx}:${Math.round(path.goalX)},${Math.round(path.goalZ)}:${colorHex}`;

    if (!worldPathMesh) {
      const mat = ctors.baseMat.clone?.() ?? ctors.baseMat;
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
      scene.add?.(worldPathMesh);
    } else if (worldPathMesh.parent !== scene) {
      scene.add?.(worldPathMesh);
    }

    if (pathKey !== lastWorldPathKey) {
      lastWorldPathKey = pathKey;
      const positions = buildWorldPathPositions(remainingPathPoints(inst, path), (x, z) => getGroundY(inst, x, z));
      if (!positions || positions.length === 0) {
        worldPathMesh.visible = false;
        return true;
      }
      const nextGeo = new ctors.GeoCtor();
      nextGeo.setAttribute?.("position", new ctors.AttrCtor(positions, 3));
      if (typeof nextGeo.computeBoundingSphere === "function") nextGeo.computeBoundingSphere();
      if (worldPathMesh.geometry && typeof worldPathMesh.geometry.dispose === "function") {
        worldPathMesh.geometry.dispose();
      }
      worldPathMesh.geometry = nextGeo;
      const meshMat = Array.isArray(worldPathMesh.material) ? null : worldPathMesh.material;
      if (meshMat?.color?.setHex) meshMat.color.setHex(colorHex);
      if (meshMat?.emissive?.setHex) meshMat.emissive.setHex(colorHex);
    }

    worldPathMesh.visible = true;
    return true;
  }

  function renderEsp2D(inst: BerburuInstance | null): void {
    const worldLineAttached = syncWorldWalkPath3D(inst);
    const needFallback2DPath = hasWalkPath() && !worldLineAttached;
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

    const losById = new Map<unknown, boolean>();
    if (lastSnapshot.ready) {
      for (const a of lastSnapshot.animals) {
        losById.set(a.i, a.los);
      }
    }

    for (const s of inst.satwa) {
      if (!isSatwa(s) || !matchesWallhackFilter(s, wallhackState.filter)) continue;
      if (s.obj && typeof s.obj.updateMatrixWorld === "function") {
        s.obj.updateMatrixWorld(true);
      }

      const sy = numOr(s.y, 0);
      const basePos = { x: s.x, y: sy, z: s.z };
      const headPos = (s.m && getWorldPos(s.m.kepala)) || {
        x: s.x,
        y: sy + numOr(s.a?.tinggi, 0.4),
        z: s.z
      };
      const topPos = { x: headPos.x, y: headPos.y + 0.25, z: headPos.z };

      const pBase = projectWorldToScreen(inst, basePos, w, h);
      const pTop = projectWorldToScreen(inst, topPos, w, h);
      const pHead = projectWorldToScreen(inst, headPos, w, h);
      const anchor = pHead || pBase;
      if (!anchor) continue;

      const dx = s.x - inst.me.x;
      const dz = s.z - inst.me.z;
      const dist = Math.round(Math.hypot(dx, dz));
      const isDead = s.keadaan === "mati";
      const los = losById.has(s.i) ? losById.get(s.i) : true;

      let color = "#c084fc"; // design-allow: functional ESP box colour on game canvas
      if (isDead) color = "#4ade80"; // design-allow: functional ESP box colour on game canvas
      else if (s.keadaan === "seruduk") color = "#ef4444"; // design-allow: functional ESP box colour on game canvas
      else if (!los) color = "#f59e0b"; // design-allow: functional ESP box colour on game canvas
      else if (s.jenis === "celeng") color = "#f97316"; // design-allow: functional ESP box colour on game canvas
      else if (s.jenis === "babi-hutan") color = "#22d3ee"; // design-allow: functional ESP box colour on game canvas
      else if (s.jenis === "ayam-hutan") color = "#facc15"; // design-allow: functional ESP box colour on game canvas

      const boxH = pBase && pTop ? Math.max(18, Math.min(180, Math.abs(pBase.y - pTop.y) * 1.25)) : Math.max(16, Math.min(120, 900 / Math.max(4, dist)));
      const boxW = boxH * 1.15;
      const bx = anchor.x - boxW / 2;
      const by = (pTop ? pTop.y : anchor.y - boxH * 0.5);

      ctx.strokeStyle = color;
      ctx.lineWidth = isDead || s.keadaan === "seruduk" ? 2 : 1.5;
      ctx.strokeRect(bx, by, boxW, boxH);

      // Head dot
      if (pHead && !isDead) {
        ctx.fillStyle = los ? "#4ade80" : "#ef4444"; // design-allow: functional ESP head dot (line of sight)
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Label (canvas fillText: tidak ditafsirkan sebagai HTML)
      const statusTxt = isDead ? "dead" : s.keadaan === "seruduk" ? "charging!" : los ? "LOS" : "blocked";
      const label = `${String(s.a?.nama || s.jenis)} ${dist}m [${statusTxt}]`;
      ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
      const tw = ctx.measureText(label).width;
      const lx = anchor.x - tw / 2 - 4;
      const ly = by - 17;
      ctx.fillStyle = "rgba(6, 17, 26, 0.78)"; // design-allow: functional ESP label backing on game canvas
      ctx.fillRect(lx, ly, tw + 8, 15);
      ctx.fillStyle = color;
      ctx.fillText(label, lx + 4, ly + 11);
    }
  }

  // --- Chams ---

  interface SavedMat { depthTest: unknown; fog: unknown; emissive: unknown; emissiveIntensity: unknown }
  const origObjProps = new WeakMap<object, { renderOrder: unknown; frustumCulled: unknown }>();
  const origMatProps = new WeakMap<object, SavedMat>();
  const chamsModifiedNodes = new Set<MeshLike>();

  function restoreChamsNode(node: MeshLike): void {
    const objSaved = origObjProps.get(node);
    if (objSaved) {
      node.renderOrder = objSaved.renderOrder;
      node.frustumCulled = objSaved.frustumCulled;
      origObjProps.delete(node);
    }
    for (const mat of materialsOf(node)) {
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

  function applyChamsNode(node: MeshLike): void {
    if (!node.isMesh || !node.material) return;
    if (!origObjProps.has(node)) {
      origObjProps.set(node, {
        renderOrder: node.renderOrder,
        frustumCulled: node.frustumCulled
      });
    }
    node.renderOrder = 999;
    node.frustumCulled = false;

    for (const mat of materialsOf(node)) {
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

  function syncChams3D(inst: BerburuInstance | null): void {
    if (!wallhackState.chams3d || !inst || !Array.isArray(inst.satwa)) {
      if (chamsModifiedNodes.size > 0) {
        for (const node of Array.from(chamsModifiedNodes)) {
          restoreChamsNode(node);
        }
      }
      return;
    }

    const activeNodes = new Set<MeshLike>();
    for (const s of inst.satwa) {
      if (!isSatwa(s) || !s.obj || typeof s.obj.traverse !== "function") continue;
      if (!matchesWallhackFilter(s, wallhackState.filter)) continue;
      s.obj.traverse((raw) => {
        const node = asMesh(raw);
        if (node && node.isMesh && node.material) {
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

  // --- Loop per-frame, perintah, dan siaran snapshot ---

  // SPA: setelah pindah dari /berburu, loop per-frame & snapshot berhenti. Frame terakhir di luar rute
  // membersihkan kendali/overlay lalu loop menunggu event konteks game (R6.0; sebelumnya cek ulang
  // tiap 500 ms) dan menyala lagi saat kembali ke /berburu.
  const onBerburuPage = (): boolean => window.location.pathname.startsWith("/berburu");
  let offPageIdle = false;
  let rafId: number | null = null;
  let waitingForRoute = false;

  life.add(() => {
    if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = null;
  });

  function scheduleFrame(): void {
    if (!life.disposed) rafId = requestAnimationFrame(renderFrameLoop);
  }

  function renderFrameLoop(): void {
    rafId = null;
    if (life.disposed) return;
    if (!onBerburuPage()) {
      if (!offPageIdle) {
        offPageIdle = true;
        stopAimLock();
        stopWalk();
        renderEsp2D(null);
        syncChams3D(null);
      }
      waitingForRoute = true;
      return;
    }
    offPageIdle = false;
    if (aimLockState) {
      aimAt(aimLockState.satwaId, aimLockState.zona, aimLockState.openScope, aimLockState.holdBreath);
    }
    const inst = currentInstance();
    renderEsp2D(inst);
    syncChams3D(inst);
    scheduleFrame();
  }
  scheduleFrame();

  life.listen<CustomEvent>(window, "ks_berburu_cmd", (e) => {
    const cmd = parseBerburuCmd(e.detail);
    if (!cmd) return;
    if (cmd.action === "setWallhack") {
      if (typeof cmd.esp2d === "boolean") wallhackState.esp2d = cmd.esp2d;
      if (typeof cmd.chams3d === "boolean") wallhackState.chams3d = cmd.chams3d;
      if (typeof cmd.filter === "string") wallhackState.filter = cmd.filter;
      const curInst = currentInstance();
      renderEsp2D(curInst);
      syncChams3D(curInst);
      return;
    }
    const inst = currentInstance();
    if (!inst) return;
    switch (cmd.action) {
      case "aim":
        startAimLock(cmd.satwaId, cmd.zona, cmd.scope, cmd.breath);
        aimAt(cmd.satwaId, cmd.zona, cmd.scope, cmd.breath);
        break;
      case "stopAim":
        stopAimLock();
        break;
      case "walk":
        stopAimLock();
        startWalk(inst, cmd.x, cmd.z, cmd.stopRadius, cmd.crouch, cmd.run);
        break;
      case "stopWalk":
        stopWalk();
        break;
      case "crouch":
        if (typeof inst.setJongkok === "function") inst.setJongkok(cmd.value);
        break;
      case "scope":
        if (typeof inst.setBidik === "function") inst.setBidik(cmd.value);
        break;
      case "breath":
        if (typeof inst.setTahan === "function") inst.setTahan(cmd.value);
        break;
      case "dodge": {
        // Sidestep left/right perpendicular to threat while avoiding trees
        const input = inst.input;
        if (!input) break;
        if (typeof cmd.targetX === "number" && typeof cmd.targetZ === "number") {
          inst.yaw = Math.atan2(cmd.targetX - inst.me.x, cmd.targetZ - inst.me.z);
        }
        let dir = cmd.dir;
        const bebas = passFnOf(inst);
        if (bebas) {
          const perpYaw = rawNum(inst.yaw) + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
          const nx = inst.me.x + Math.sin(perpYaw) * 2.2;
          const nz = inst.me.z + Math.cos(perpYaw) * 2.2;
          if (!bebas(nx, nz)) dir = -dir;
        }
        if (typeof inst.setLari === "function") inst.setLari(true);
        input.sx = dir;
        input.sy = 0;
        life.timeout(() => {
          if (inst.input) inst.input.sx = 0;
          if (typeof inst.setLari === "function") inst.setLari(false);
        }, cmd.durationMs);
        break;
      }
    }
  });

  // Broadcast live snapshot at 10Hz when on /berburu (interval hanya hidup selama di rute).
  let stopSnapshotLoop: Disposer | null = null;
  function syncBerburuRoute(): void {
    const on = onBerburuPage();
    if (on && !stopSnapshotLoop) {
      stopSnapshotLoop = life.interval(() => {
        const snap = buildSnapshot();
        lastSnapshot = snap;
        window.__KS_BERBURU_STATE = snap;
        window.dispatchEvent(new CustomEvent("ks_berburu_state", { detail: snap }));
      }, 100);
    } else if (!on && stopSnapshotLoop) {
      stopSnapshotLoop();
      stopSnapshotLoop = null;
    }
    if (on && waitingForRoute && rafId === null) {
      waitingForRoute = false;
      scheduleFrame();
    }
  }
  watchGameContext(life, syncBerburuRoute);
  syncBerburuRoute();

  window.__KS_BERBURU_SOLVER = {
    stepBullet,
    getZeroOffset,
    solveBallisticAim,
    buildObstacleGrid,
    findForestPath
  };

  // stop(): lepaskan kendali game (jalan/bidik), matikan ESP/Chams, cabut overlay & mesh jalur.
  // Didaftarkan setelah timer sehingga dijalankan sebelum timer dilepas (urutan terbalik) —
  // stopWalk() sendiri melepas timer jalan.
  life.add(() => {
    stopAimLock();
    if (autoWalkTarget || stopWalkTimer) stopWalk();
    activeWalkPath = null;
    wallhackState.esp2d = false;
    wallhackState.chams3d = false;
    syncWorldWalkPath3D(null);
    hideEspCanvas();
    document.getElementById?.(ESP_OVERLAY_ID)?.remove();
    syncChams3D(null);
    const parent = worldPathMesh?.parent;
    if (isObject(parent) && typeof parent.remove === "function") {
      try { parent.remove.call(parent, worldPathMesh); } catch { /* scene sudah dibongkar */ }
    }
    worldPathMesh = null;
    delete window.__KS_BERBURU_SOLVER;
    delete window.__KS_BERBURU_STATE;
  });
}

/**
 * Pasang injector dunia halaman (dimuat di semua halaman game; loop & snapshot idle di luar /berburu).
 * Mengembalikan stop() yang melepas listener, loop, dan timer serta memulihkan efek visual.
 */
export function start(): () => void {
  console.log("[BerburuInject] Main world injector initializing...");
  return startFeature(runInjector);
}
