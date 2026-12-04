// Pembaca scene diving game dan logika murni auto-pilot diving (tanpa DOM/chrome). Scene, daftar
// kerang, ikan, dan batu berasal dari engine game; detail perintah dari content script diving.
// Semuanya tidak tepercaya dan dibaca lewat guard di sini.
import { callMethod, clamp, isFiniteNum, isNum, isObj, isVec3, numOr, type Obj, type Vec3 } from "./guards.ts";
import type { DivingData } from "./globals.ts";

// ---------------------------------------------------------------------------------------------
// Scene

export type FloorFn = (x: number, z: number) => number;

export interface Rock { x: number; y: number; z: number; r: number }

const isRock = (r: unknown): r is Rock =>
  isObj(r) && isNum(r.x) && isNum(r.y) && isNum(r.z) && isNum(r.r);

/** Posisi pemain (sc.p, THREE.Vector3) bila x/y/z angka. */
export function scenePos(sc: unknown): (Obj & Vec3) | null {
  const p = isObj(sc) ? sc.p : null;
  return isVec3(p) ? p : null;
}

/** sc.dunia.batuBesar mentah (diteruskan ke modul diving yang memvalidasi sendiri). */
export function sceneRocksRaw(sc: Obj): unknown {
  const dunia = isObj(sc.dunia) ? sc.dunia : null;
  return dunia ? dunia.batuBesar : undefined;
}

/** Batu besar yang bentuknya valid. */
export function sceneRocks(sc: Obj): Rock[] {
  const raw = sceneRocksRaw(sc);
  return Array.isArray(raw) ? raw.filter(isRock) : [];
}

/** Tinggi dasar laut dari sc.dunia.tinggi(x, z), atau null bila tidak ada. */
export function sceneFloorFn(sc: Obj): FloorFn | null {
  const dunia = isObj(sc.dunia) ? sc.dunia : null;
  if (!dunia || typeof dunia.tinggi !== "function") return null;
  return (x, z) => Number(callMethod(dunia, "tinggi", x, z));
}

/** Batas permukaan dari sc.pen.apung. */
export function sceneSurfaceY(sc: Obj): number | undefined {
  const pen = isObj(sc.pen) ? sc.pen : null;
  return pen && typeof pen.apung === "number" ? pen.apung : undefined;
}

export function sceneDay(sc: Obj): unknown {
  return isObj(sc.opts) ? sc.opts.hari : undefined;
}

export function sceneKerang(sc: Obj): unknown[] | null {
  return Array.isArray(sc.kerang) ? sc.kerang : null;
}

/** Entri sc.tangkapan.ekor bila ada. */
export function sceneFishEntries(sc: unknown): unknown[] | null {
  const tangkapan = isObj(sc) && isObj(sc.tangkapan) ? sc.tangkapan : null;
  return tangkapan && Array.isArray(tangkapan.ekor) ? tangkapan.ekor : null;
}

/** Instance scene diving dari ref React fiber. */
export function isDivingFiberInstance(inst: Obj): boolean {
  return isObj(inst.p) && typeof inst.p.x === "number";
}

// ---------------------------------------------------------------------------------------------
// Data live (window.__KS_DIVING_DATA / ks_diving_tick)

/** Perbarui data dari hasil keadaan()/posisi() scene. Mengembalikan true bila hasil berisi x/z. */
export function applyHookPose(data: DivingData, self: Obj, res: unknown, source: "keadaan" | "posisi"): boolean {
  if (!isObj(res) || !isNum(res.x) || !isNum(res.z)) return false;
  data.x = res.x;
  data.z = res.z;
  data.kedalaman = isNum(res.kedalaman) ? res.kedalaman : (source === "keadaan" ? numOr(res.d, 0) || 0 : 0);
  data.arah = isNum(res.arah) ? res.arah : 0;
  data.yaw = isNum(self.yaw) ? self.yaw : data.arah;
  data.pitch = isNum(self.pitch) ? self.pitch : 0;
  data.valid = true;
  data.source = source;
  return true;
}

/** Perbarui data langsung dari scene (sc.p, sc.hadap, sc.yaw). */
export function applyScenePose(data: DivingData, sc: Obj, p: Vec3, source: "fiber_ref" | "direct_scene"): void {
  data.x = p.x;
  data.z = p.z;
  data.kedalaman = Math.max(0, -p.y - 0.35);
  data.arah = isNum(sc.hadap) ? sc.hadap : numOr(sc.yaw, 0) || 0;
  data.yaw = isNum(sc.yaw) ? sc.yaw : numOr(sc.hadap, 0) || 0;
  data.valid = true;
  data.source = source;
}

// ---------------------------------------------------------------------------------------------
// Kerang

export interface RealShell { i: unknown; x: number; z: number; d: number; y: unknown; dibuka: boolean; unreachable: boolean }

/** Tanda status buka kerang ("1"/"0" per kerang) untuk mendeteksi perubahan. */
export function shellOpenSignature(kerang: unknown[]): string {
  return kerang.map((k) => (isObj(k) && k.dibuka ? "1" : "0")).join("");
}

export type ReachableFn = (pos: Vec3, rocks: unknown, floorFn: FloorFn | null) => boolean;

/** Kerang asli dari scene + peta i -> dapat dicapai (kerang di dalam batu = tidak). */
export function buildRealKerangList(sc: Obj, isReachable: ReachableFn | null): { list: RealShell[]; reach: Map<unknown, boolean> } {
  const kerang = sceneKerang(sc) ?? [];
  const rocks = sceneRocksRaw(sc);
  const rocksArr = Array.isArray(rocks) ? rocks : null;
  const floorFn = sceneFloorFn(sc);
  const reach = new Map<unknown, boolean>();
  const list = kerang.map((raw): RealShell => {
    const item = isObj(raw) ? raw : {};
    const k = isObj(item.k) ? item.k : {};
    const kx = numOr(k.x, 0);
    const kz = numOr(k.z, 0);
    const d = isNum(k.d) ? k.d : Math.abs(numOr(item.y, 0) || 0);
    const shellY = (isNum(item.y) ? item.y : -d) + 0.3;
    const reachable = !isReachable || !rocksArr ? true : isReachable({ x: kx, y: shellY, z: kz }, rocksArr, floorFn);
    if (Number.isInteger(k.i)) reach.set(k.i, reachable);
    return {
      i: k.i,
      x: Math.round(kx * 10) / 10,
      z: Math.round(kz * 10) / 10,
      d: Math.round(d * 10) / 10,
      y: item.y,
      dibuka: Boolean(item.dibuka),
      unreachable: !reachable
    };
  });
  return { list, reach };
}

/** Indeks kerang mutiara (sc.mutiara.i) atau null. */
export function pearlShellIndex(sc: Obj): number | null {
  const m = isObj(sc.mutiara) ? sc.mutiara : null;
  return m && typeof m.i === "number" ? m.i : null;
}

export interface ShellItem { raw: Obj; x: number; z: number; y: number | undefined; dibuka: boolean }

/** Kerang target di scene: indeks & koordinat harus cocok, hari harus sama bila keduanya ada. */
export function findShellItem(sc: Obj, target: { i: number; x: number; z: number; hari: unknown }): ShellItem | null {
  const kerang = sceneKerang(sc);
  const day = sceneDay(sc);
  if (!kerang || (target.hari && day && target.hari !== day)) return null;
  const kOf = (v: unknown): Obj | null => (isObj(v) && isObj(v.k) ? v.k : null);
  const indexed = kerang[target.i];
  const raw = kOf(indexed)?.i === target.i ? indexed : kerang.find((v) => kOf(v)?.i === target.i);
  const k = kOf(raw);
  if (!isObj(raw) || !k || !isNum(k.x) || !isNum(k.z)) return null;
  if (Math.round(k.x * 10) !== Math.round(target.x * 10) || Math.round(k.z * 10) !== Math.round(target.z * 10)) return null;
  return { raw, x: k.x, z: k.z, y: isNum(raw.y) ? raw.y : undefined, dibuka: Boolean(raw.dibuka) };
}

// ---------------------------------------------------------------------------------------------
// Ikan

export interface FishInfo { i: unknown; jenis: string; nama: string; cara: string; x: number; y: number; z: number; d: number; sudah: boolean }

/** Ikan/udang/kepiting hidup dari sc.tangkapan.ekor. */
export function extractFishList(sc: unknown): FishInfo[] {
  const ekor = sceneFishEntries(sc) ?? [];
  const list: FishInfo[] = [];
  for (const e of ekor) {
    if (!isObj(e) || !isObj(e.t) || !isObj(e.j) || !isVec3(e.pos)) continue;
    list.push({
      i: e.t.i,
      jenis: typeof e.j.id === "string" ? e.j.id : "",
      nama: typeof e.j.nama === "string" ? e.j.nama : "",
      cara: typeof e.j.cara === "string" ? e.j.cara : "",
      x: e.pos.x,
      y: e.pos.y,
      z: e.pos.z,
      d: Math.max(0, -e.pos.y),
      sudah: Boolean(e.sudah)
    });
  }
  return list;
}

export function countCaught(ekor: unknown[]): number {
  let n = 0;
  for (const e of ekor) if (isObj(e) && e.sudah) n++;
  return n;
}

// ---------------------------------------------------------------------------------------------
// Target & perintah dari content script

export interface AutopilotTarget {
  i: number;
  x: number;
  z: number;
  d: number;
  fishOnly: boolean;
  hari: unknown;
  /** Salinan detail asli; dikirim balik apa adanya di ks_autopilot_status / ks_shell_opened_auto. */
  detail: Obj;
}

/** Target kerang ({i,x,z,d,...}) atau target ikan saja ({i:-1, fishOnly:true}). */
export function parseAutopilotTarget(v: unknown): AutopilotTarget | null {
  if (!isObj(v) || !isFiniteNum(v.i)) return null;
  const fishOnly = Boolean(v.fishOnly);
  if (!fishOnly && !(isFiniteNum(v.x) && isFiniteNum(v.z))) return null;
  return {
    i: v.i,
    x: isFiniteNum(v.x) ? v.x : 0,
    z: isFiniteNum(v.z) ? v.z : 0,
    d: isFiniteNum(v.d) ? v.d : 0,
    fishOnly,
    hari: v.hari,
    detail: { ...v }
  };
}

export interface RemainingShell {
  i: unknown; x: number; z: number; y?: number; d?: number; kedalaman?: number; dibuka?: boolean; kategori?: string;
  /** Entri asli dari content script (dikirim balik apa adanya bila jadi target pengalihan hiu). */
  raw: Obj;
}

/** Daftar kerang tersisa (urutan rute) dari content script: hanya entri ber-x/z angka. */
export function parseShellList(v: unknown): RemainingShell[] {
  if (!Array.isArray(v)) return [];
  const out: RemainingShell[] = [];
  for (const s of v) {
    if (!isObj(s) || !isFiniteNum(s.x) || !isFiniteNum(s.z)) continue;
    const shell: RemainingShell = { i: s.i, x: s.x, z: s.z, raw: s };
    if (isNum(s.y)) shell.y = s.y;
    if (isNum(s.d)) shell.d = s.d;
    if (isNum(s.kedalaman)) shell.kedalaman = s.kedalaman;
    if (typeof s.dibuka === "boolean") shell.dibuka = s.dibuka;
    if (typeof s.kategori === "string") shell.kategori = s.kategori;
    out.push(shell);
  }
  return out;
}

export type FishMode = "all" | "near_route";
export const VALID_SWIM_SPEEDS: ReadonlySet<number> = new Set([1, 1.5, 2, 3]);

export interface FishHuntPatch { enabled?: boolean; mode?: FishMode; force?: boolean; antiRugi?: boolean; remainingShells?: RemainingShell[] }

/** Detail ks_fish_hunt_config: hanya field bertipe benar yang dipakai. */
export function parseFishHuntConfig(v: unknown): FishHuntPatch {
  const d = isObj(v) ? v : {};
  const out: FishHuntPatch = {};
  if (typeof d.enabled === "boolean") out.enabled = d.enabled;
  if (d.mode === "all" || d.mode === "near_route") out.mode = d.mode;
  if (typeof d.force === "boolean") out.force = d.force;
  if (typeof d.antiRugi === "boolean") out.antiRugi = d.antiRugi;
  if (Array.isArray(d.remainingShells)) out.remainingShells = parseShellList(d.remainingShells);
  return out;
}

export interface AutopilotCommand {
  action: "start" | "stop" | "skip" | null;
  target: AutopilotTarget | null;
  autoOpen: boolean;
  autoChain: boolean;
  humanize?: boolean;
  swimSpeed?: number;
  teleport?: boolean;
  /** fishHunt.enabled & mode selalu ditetapkan bila objek fishHunt ada (sama dengan versi lama). */
  fishHunt?: FishHuntPatch & { enabled: boolean; mode: FishMode };
}

/** Detail ks_autopilot_command. "start" tanpa target valid menjadi action null (diabaikan). */
export function parseAutopilotCommand(v: unknown): AutopilotCommand {
  const d = isObj(v) ? v : {};
  const target = parseAutopilotTarget(d.target);
  const rawAction = d.action;
  let action: AutopilotCommand["action"] = rawAction === "start" || rawAction === "stop" || rawAction === "skip" ? rawAction : null;
  if (action === "start" && !target) action = null;
  const cmd: AutopilotCommand = { action, target, autoOpen: d.autoOpen !== false, autoChain: d.autoChain !== false };
  if (typeof d.humanize === "boolean") cmd.humanize = d.humanize;
  if (typeof d.swimSpeed === "number" && VALID_SWIM_SPEEDS.has(d.swimSpeed)) cmd.swimSpeed = d.swimSpeed;
  if (typeof d.teleport === "boolean") cmd.teleport = d.teleport;
  if (isObj(d.fishHunt)) {
    const f = d.fishHunt;
    const patch = parseFishHuntConfig(f);
    cmd.fishHunt = { ...patch, enabled: Boolean(f.enabled), mode: f.mode === "all" ? "all" : "near_route" };
  }
  return cmd;
}

/** Detail { enabled } (ks_teleport_config, ks_humanize_toggle): selain true dianggap false. */
export function parseEnabledFlag(v: unknown): boolean {
  return isObj(v) && Boolean(v.enabled);
}

/** Detail ks_swim_speed_config: kelipatan valid atau null. */
export function parseSwimSpeed(v: unknown): number | null {
  const m = Number(isObj(v) ? v.mult : undefined);
  return VALID_SWIM_SPEEDS.has(m) ? m : null;
}

/** Nilai kecepatan renang tersimpan di localStorage. */
export function parseStoredSwimSpeed(raw: string | null): number {
  const s = Number(raw);
  return VALID_SWIM_SPEEDS.has(s) ? s : 1;
}

// ---------------------------------------------------------------------------------------------
// Geometri

/** Jarak permukaan batu terdekat dari titik (meter); Infinity bila tidak ada batu. */
export function nearestRockGap(rocks: Rock[], px: number, py: number, pz: number): number {
  let best = Infinity;
  for (const r of rocks) {
    const g = Math.hypot(px - r.x, py - r.y, pz - r.z) - r.r;
    if (g < best) best = g;
  }
  return best;
}

/** Jangkauan buka kerang seluruhnya di dalam batu (game memakai radius batu + 0,45 m). */
export function isOpeningRangeInsideRock(rocks: Rock[], x: number, y: number, z: number, range: number): boolean {
  for (const r of rocks) {
    const d = Math.hypot(x - r.x, y - r.y, z - r.z);
    if (d + range <= r.r + 0.45) return true;
  }
  return false;
}

/** Belok halus: langkah maksimum `maxStep` radian ke arah target (jalur terpendek). */
export function turnAngleSmooth(cur: unknown, target: number, maxStep: number): number {
  if (!isFiniteNum(cur)) return target;
  let diff = target - cur;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff <= -Math.PI) diff += 2 * Math.PI;
  return cur + clamp(diff, -maxStep, maxStep);
}

/** Titik teleport: dalam batas peta, di bawah permukaan, di luar batu, di atas dasar laut. */
export function computeTeleportPosition(tx: number, ty: number, tz: number, env: { surfaceY?: number | undefined; rocks: Rock[]; floorFn: FloorFn | null }): Vec3 {
  let x = clamp(tx, -318, 318);
  let z = clamp(tz, -638, -8);
  const apung = env.surfaceY ?? -0.15;
  let y = Math.min(apung, ty);
  for (const r of env.rocks) {
    const dx = x - r.x, dy = y - r.y, dz = z - r.z;
    const d = Math.hypot(dx, dy, dz);
    const minR = r.r + 0.65;
    if (d < minR) {
      if (d > 1e-4) {
        const s = minR / d;
        x = r.x + dx * s;
        y = r.y + dy * s;
        z = r.z + dz * s;
      } else {
        y = r.y + minR;
      }
    }
  }
  x = clamp(x, -318, 318);
  z = clamp(z, -638, -8);
  const floorY = env.floorFn ? env.floorFn(x, z) : -60;
  y = Math.min(apung, Math.max(floorY + 0.55, y));
  return { x, y, z };
}

// ---------------------------------------------------------------------------------------------
// Mesh overlay milik extension di scene Three.js game (garis rute, chams)

export interface OverlayMeshOpts { maxVertices: number; color: number; opacity: number }

/**
 * Buat mesh segitiga yang digambar menembus dinding (depthTest mati, tanpa kabut). Konstruktor
 * Three.js diambil dari objek tombak game (sc.tangkapan.batang/tali) karena halaman tidak
 * mengekspos modul THREE. Mesh sudah ditambahkan ke sc.scene dan tersembunyi.
 */
export function createSceneOverlayMesh(sc: Obj, opts: OverlayMeshOpts): { mesh: Obj; arr: Float32Array } | null {
  const tangkapan = isObj(sc.tangkapan) ? sc.tangkapan : null;
  if (!isObj(sc.scene) || !tangkapan || !isObj(tangkapan.tali) || !isObj(tangkapan.batang)) return null;
  try {
    const refLine = tangkapan.tali;
    const refMesh = tangkapan.batang;
    const refGeom = isObj(refLine.geometry) ? refLine.geometry : null;
    const refPosAttr = refGeom ? callMethod(refGeom, "getAttribute", "position") : null;
    const refMat = isObj(refMesh.material) ? refMesh.material : null;
    if (!refGeom || !isObj(refPosAttr) || !refMat) return null;
    const MeshCtor = refMesh.constructor;
    const GeomCtor = refGeom.constructor;
    const AttrCtor = refPosAttr.constructor;
    const MatCtor = refMat.constructor;
    if (typeof MeshCtor !== "function" || typeof GeomCtor !== "function" || typeof AttrCtor !== "function" || typeof MatCtor !== "function") return null;

    const arr = new Float32Array(opts.maxVertices * 3);
    const geom: unknown = Reflect.construct(GeomCtor, []);
    callMethod(geom, "setAttribute", "position", Reflect.construct(AttrCtor, [arr, 3]));
    const mat: unknown = Reflect.construct(MatCtor, [{
      color: opts.color,
      emissive: opts.color,
      side: 2,
      transparent: true,
      opacity: opts.opacity,
      depthTest: false,
      depthWrite: false,
      fog: false
    }]);
    const mesh: unknown = Reflect.construct(MeshCtor, [geom, mat]);
    if (!isObj(mesh)) return null;
    mesh.frustumCulled = false;
    mesh.renderOrder = 999;
    mesh.visible = false;
    callMethod(sc.scene, "add", mesh);
    return { mesh, arr };
  } catch {
    return null;
  }
}

/** Tampilkan `vertexCount` vertex pertama mesh overlay (0 = sembunyikan). */
export function commitOverlayMesh(mesh: Obj, vertexCount: number): void {
  if (vertexCount <= 0) {
    mesh.visible = false;
    return;
  }
  callMethod(mesh.geometry, "setDrawRange", 0, vertexCount);
  const posAttr = callMethod(mesh.geometry, "getAttribute", "position");
  if (isObj(posAttr)) posAttr.needsUpdate = true;
  mesh.visible = true;
}

export const DIAMOND_VERTICES = 24;
const DIAMOND_FACES: readonly (readonly [number, number, number])[] = [
  [0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4],
  [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]
];

/**
 * Tulis oktahedron (berlian 3D, 8 segitiga) berpusat di `c` ke `out` mulai vertex `at`.
 * Mengembalikan indeks vertex berikutnya, atau `at` bila kapasitas `out` tidak cukup.
 */
export function writeDiamond(out: Float32Array, at: number, c: Vec3, halfW: number, halfH: number): number {
  if ((at + DIAMOND_VERTICES) * 3 > out.length) return at;
  const corners: readonly Vec3[] = [
    { x: c.x + halfW, y: c.y, z: c.z }, { x: c.x - halfW, y: c.y, z: c.z },
    { x: c.x, y: c.y, z: c.z + halfW }, { x: c.x, y: c.y, z: c.z - halfW },
    { x: c.x, y: c.y + halfH, z: c.z }, { x: c.x, y: c.y - halfH, z: c.z }
  ];
  let o = at * 3;
  for (const face of DIAMOND_FACES) {
    for (const idx of face) {
      const v = corners[idx];
      if (!v) continue;
      out[o++] = v.x;
      out[o++] = v.y;
      out[o++] = v.z;
    }
  }
  return at + DIAMOND_VERTICES;
}

/** Ukuran berlian chams: sebanding panjang ikan, membesar dengan jarak supaya tetap terbaca. */
export function chamsDiamondSize(panjang: unknown, dist: number): { halfW: number; halfH: number } {
  const base = Math.max(0.35, (typeof panjang === "number" && panjang > 0 ? panjang : 0.5) * 0.55);
  const halfW = Math.min(3, Math.max(base, dist * 0.018));
  return { halfW, halfH: halfW * 1.5 };
}

// ---------------------------------------------------------------------------------------------
// Waypoint jalur 3D (A*) dengan cache

export interface DivePathCache {
  points: Vec3[] | null;
  idx: number;
  goalX: number;
  goalZ: number;
  computedAt: number;
  /** false bila A* tidak menemukan jalur ke tujuan terakhir (mis. ikan terkurung batu). */
  reachable: boolean;
}
export const createDivePathCache = (): DivePathCache => ({ points: null, idx: 1, goalX: 0, goalZ: 0, computedAt: 0, reachable: true });

/** Kosongkan cache supaya jalur dihitung ulang pada pemanggilan berikutnya. */
export function resetDivePathCache(cache: DivePathCache): void {
  cache.points = null;
  cache.idx = 1;
  cache.computedAt = 0;
  cache.reachable = true;
}

export type PlanPath = (opts: { start: Vec3; goal: { x: number; z: number; d: number }; rocks: unknown[]; floorFn: FloorFn | null }) =>
  { points: Vec3[]; reachable?: boolean };

export interface DiveGoal { x: number; z: number; d: number; i?: unknown }

/**
 * Waypoint berikutnya menuju `goal` lewat jalur A* yang menghindari batu. Jalur dihitung ulang bila
 * tujuan bergeser > 3,5 m atau pemain jauh dari jalur. Tanpa batu: `goal` apa adanya.
 */
export function resolvePlannedDiveWaypoint(cache: DivePathCache, pos: Vec3, goal: DiveGoal, now: number,
  rocks: unknown, floorFn: FloorFn | null, planPath: PlanPath | null): DiveGoal {
  if (!planPath || !Array.isArray(rocks) || rocks.length === 0) {
    cache.reachable = true;
    return goal;
  }
  const existing = cache.points;
  let offPath = false;
  if (existing && existing.length >= 2) {
    const wpCur = existing[Math.min(cache.idx, existing.length - 1)];
    if (wpCur && Math.hypot(wpCur.x - pos.x, wpCur.z - pos.z) > 16 && now - cache.computedAt > 2500) offPath = true;
  }
  const goalChanged = !existing || Math.hypot(goal.x - cache.goalX, goal.z - cache.goalZ) > 3.5 || offPath;
  if (goalChanged) {
    const res = planPath({ start: { x: pos.x, y: pos.y, z: pos.z }, goal, rocks, floorFn });
    cache.points = res.points;
    cache.idx = 1;
    cache.goalX = goal.x;
    cache.goalZ = goal.z;
    cache.computedAt = now;
    cache.reachable = res.reachable !== false;
  }
  const pts = cache.points;
  if (!pts || pts.length < 2) return goal;
  while (cache.idx < pts.length - 1) {
    const wp = pts[cache.idx];
    const nextWp = pts[cache.idx + 1];
    if (!wp || !nextWp) break;
    const distXZ = Math.hypot(wp.x - pos.x, wp.z - pos.z);
    const passedWaypoint = (nextWp.x - wp.x) * (pos.x - wp.x) + (nextWp.z - wp.z) * (pos.z - wp.z) > 0 && distXZ < 8;
    if (distXZ < 3.5 || passedWaypoint) cache.idx++;
    else break;
  }
  if (cache.idx >= pts.length - 1) return goal;
  const wp = pts[cache.idx];
  if (!wp) return goal;
  return { x: wp.x, z: wp.z, d: Math.max(0.5, -wp.y) };
}

/** Panjang polyline 3D. */
export function polylineLength(points: readonly Vec3[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
}

interface FishPathEntry { dist: number; at: number; px: number; pz: number; fx: number; fz: number }
export type FishPathDistCache = Map<unknown, FishPathEntry>;

export const FISH_PATH_CFG = { ttlMs: 1500, moveTolM: 4 } as const;

/**
 * Jarak tempuh berenang ke ikan lewat jalur A* (bukan garis lurus). Infinity bila A* tidak
 * menemukan jalur. Hasil di-cache per ikan selama `ttlMs` atau sampai pemain/ikan bergeser
 * lebih dari `moveTolM`, karena pemilihan ikan berjalan tiap tick.
 */
export function fishPathDistance(cache: FishPathDistCache, pos: Vec3, fish: { i: unknown; x: number; y: number; z: number },
  now: number, rocks: unknown, floorFn: FloorFn | null, planPath: PlanPath | null): number {
  const straight = Math.hypot(fish.x - pos.x, fish.y - pos.y, fish.z - pos.z);
  if (!planPath || !Array.isArray(rocks) || rocks.length === 0) return straight;
  const hit = cache.get(fish.i);
  if (hit && now - hit.at < FISH_PATH_CFG.ttlMs &&
      Math.hypot(hit.px - pos.x, hit.pz - pos.z) < FISH_PATH_CFG.moveTolM &&
      Math.hypot(hit.fx - fish.x, hit.fz - fish.z) < FISH_PATH_CFG.moveTolM) {
    return hit.dist;
  }
  const goal = { x: fish.x, z: fish.z, d: Math.max(0.5, -fish.y - 0.35) };
  const res = planPath({ start: { x: pos.x, y: pos.y, z: pos.z }, goal, rocks, floorFn });
  const dist = res.reachable === false ? Infinity : Math.max(straight, polylineLength(res.points));
  cache.set(fish.i, { dist, at: now, px: pos.x, pz: pos.z, fx: fish.x, fz: fish.z });
  return dist;
}

// ---------------------------------------------------------------------------------------------
// Status teks HUD

export interface LiveActionInput {
  pos: Vec3 | null;
  tertangkap: boolean;
  kunci: boolean;
  sharkMode: string;
  active: boolean;
  phase: "swim" | "open";
  target: AutopilotTarget | null;
  opener: { state: string; settleUntil: number } | null;
  now: number;
  fishTarget: { x: number; y?: number; z: number; cara?: string; nama?: string; jenis?: string } | null;
  antiRugiActive: boolean;
  teleport: boolean;
  swimSpeedMult: number;
  /** Status ambil-alih manual (WASD) dari ManualOverride.status(). */
  manual?: ManualOverrideStatus;
}

/** Status awal/siap; sama dengan teks awal radar Diving (MESSAGE.readyPressStart). */
export const LIVE_ACTION_READY = "Press Start to begin.";

/** Teks aksi auto-pilot untuk HUD (field liveAction di ks_diving_tick). */
export function computeLiveAction(s: LiveActionInput): string {
  const p = s.pos;
  if (!p) return "Waiting for the Diving scene…";
  if (s.tertangkap) return "Caught by a shark!";
  if (s.kunci) return "Controls locked by the game";
  if (s.sharkMode === "flee") return "Fleeing the shark! Swimming up to < 6 m depth";
  if (s.sharkMode === "hide") return "Hiding from the shark in the safe zone";
  if (!s.active) return LIVE_ACTION_READY;
  const m = s.manual;
  if (m && m.paused) {
    if (m.held) return "Manual control (release keys to resume autopilot)";
    return `Manual control. Autopilot resumes in ${Math.max(0, m.resumeInMs / 1000).toFixed(1)}s`;
  }
  const t = s.target;
  if (s.phase === "open" && t) {
    const st = s.opener;
    if (st && (st.state === "settle" || st.state === "backoff")) {
      const rem = Math.max(0, Math.ceil((st.settleUntil - s.now) / 1000));
      if (rem > 0) return `Waiting ${rem}s before opening Kerang #${t.i}`;
    }
    return `Opening Kerang #${t.i}…`;
  }
  const f = s.fishTarget;
  if (f) {
    const d = Math.hypot(f.x - p.x, (f.y || 0) - p.y, f.z - p.z).toFixed(1);
    const actLabel = f.cara === "tangan" ? "Catching" : "Hunting";
    const prefix = s.antiRugiActive ? "No-loss: " : "";
    return `${prefix}${actLabel} ${f.nama || f.jenis || ""} (${d} m)`;
  }
  if (t && !t.fishOnly) {
    const d = Math.hypot((t.x || 0) - p.x, (t.z || 0) - p.z, -(t.d || 0) - p.y).toFixed(1);
    const spd = s.teleport ? "Teleport" : (s.swimSpeedMult > 1 ? `Swimming ${s.swimSpeedMult}x` : "Swimming");
    return `${spd} to Kerang #${t.i} (${d} m)`;
  }
  return "Looking for the next target…";
}

// ---------------------------------------------------------------------------------------------
// Ambil-alih manual: tombol gerak menjeda auto-pilot, lalu lanjut sendiri setelah dilepas.

/** Tombol gerak yang menjeda auto-pilot selama ditekan. */
export const MANUAL_OVERRIDE_KEYS: ReadonlySet<string> = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"
]);
/** Jeda setelah tombol terakhir dilepas sebelum auto-pilot mengemudi lagi. */
export const MANUAL_RESUME_MS = 1500;
/** Pengaman bila keyup hilang (mis. fokus pindah tanpa event blur): anggap tombol sudah lepas. */
export const MANUAL_STALE_KEY_MS = 30000;

export interface ManualOverrideStatus {
  paused: boolean;
  held: boolean;
  resumeInMs: number;
}

export interface ManualOverride {
  /** Tombol gerak fisik ditekan. Mengembalikan true bila ini memulai jeda baru. */
  press(code: string, now: number): boolean;
  release(code: string, now: number): void;
  /** Semua tombol dianggap lepas (blur / tab tersembunyi). */
  releaseAll(now: number): void;
  status(now: number): ManualOverrideStatus;
  reset(): void;
}

export function createManualOverride(resumeMs = MANUAL_RESUME_MS, staleKeyMs = MANUAL_STALE_KEY_MS): ManualOverride {
  const held = new Map<string, number>();
  let releasedAt = -Infinity;

  function dropStale(now: number): void {
    for (const [code, at] of held) {
      if (now - at > staleKeyMs) {
        held.delete(code);
        releasedAt = Math.max(releasedAt, now);
      }
    }
  }
  function status(now: number): ManualOverrideStatus {
    dropStale(now);
    if (held.size > 0) return { paused: true, held: true, resumeInMs: resumeMs };
    const left = releasedAt + resumeMs - now;
    return left > 0 ? { paused: true, held: false, resumeInMs: left } : { paused: false, held: false, resumeInMs: 0 };
  }
  return {
    press(code, now) {
      if (!MANUAL_OVERRIDE_KEYS.has(code)) return false;
      const wasPaused = status(now).paused;
      held.set(code, now);
      return !wasPaused;
    },
    release(code, now) {
      if (held.delete(code) && held.size === 0) releasedAt = now;
    },
    releaseAll(now) {
      if (held.size > 0) {
        held.clear();
        releasedAt = now;
      }
    },
    status,
    reset() {
      held.clear();
      releasedAt = -Infinity;
    }
  };
}
