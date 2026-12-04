// Runtime diving di dunia halaman: sinkron data scene (ks_diving_tick, ks_real_kerang_loaded),
// auto-pilot berenang & buka kerang, berburu ikan sekalian, kabur dari hiu, garis rute 3D, renang
// cepat & teleport, dan log diagnostik. Logika murni ada di ./diving-scene.ts dan ../diving/*.ts.
import { isExtensionUiKeyTarget } from "../../shared/key-target.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import divingAvoid from "../diving/avoid.ts";
import divingHuman from "../diving/human.ts";
import divingHunt from "../diving/hunt.ts";
import divingOpen from "../diving/open.ts";
import { cruiseTegak } from "../diving/physics.ts";
import divingRoute from "../diving/route.ts";
import divingShark from "../diving/shark.ts";
import { exposeDivingDump, getInstance, initDivingData, setRealKerang, setShellReachable, type DivingData } from "./globals.ts";
import { callMethod, clamp, isFiniteNum, isNum, isObj, isVec3, r1, type Obj, type Vec3 } from "./guards.ts";
import {
  applyScenePose, buildRealKerangList, commitOverlayMesh, computeLiveAction, createManualOverride, computeTeleportPosition, countCaught, createDivePathCache, createSceneOverlayMesh,
  extractFishList, findShellItem, fishPathDistance, isOpeningRangeInsideRock, nearestRockGap, parseAutopilotCommand, parseAutopilotTarget,
  parseEnabledFlag, parseFishHuntConfig, parseStoredSwimSpeed, parseSwimSpeed, pearlShellIndex, resetDivePathCache,
  resolvePlannedDiveWaypoint, sceneDay, sceneFishEntries, sceneFloorFn, sceneKerang, scenePos, sceneRocks, sceneRocksRaw, sceneSurfaceY, shellOpenSignature,
  turnAngleSmooth, type AutopilotTarget, type DiveGoal, type FishHuntPatch, type FishInfo, type FishMode, type FishPathDistCache, type RemainingShell,
  type ShellItem
} from "./diving-scene.ts";
import { createDivingWallhack } from "./diving-wallhack.ts";

type Navigator = ReturnType<typeof divingAvoid.createNavigator>;
type NavResult = ReturnType<Navigator["step"]>;
type Opener = ReturnType<typeof divingOpen.createOpener>;
type Shark = ReturnType<typeof divingShark.createShark>;
type SharkAssessment = ReturnType<Shark["assess"]>;
type Motion = ReturnType<ReturnType<typeof divingHuman.createHuman>["createMotion"]>;

interface SwimCommand { yaw: number; gerak: { x: number; y: number }; tegak: number; mode: string }

interface SelectedShell { i: unknown; x: number; z: number; d?: number; y?: number; fishOnly?: boolean }

/** selectedShell dari ks_route_line_config: kerang ber-x/z angka, selain itu null. */
export function parseSelectedShell(v: unknown): SelectedShell | null {
  if (!isObj(v) || !isFiniteNum(v.x) || !isFiniteNum(v.z)) return null;
  const s: SelectedShell = { i: v.i, x: v.x, z: v.z };
  if (isNum(v.d)) s.d = v.d;
  if (isNum(v.y)) s.y = v.y;
  if (typeof v.fishOnly === "boolean") s.fishOnly = v.fishOnly;
  return s;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const elementDisabled = (el: Element): boolean => Boolean(Reflect.get(el, "disabled"));
const query = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);

function setGerak(sc: Obj, x: number, y: number): void { callMethod(sc, "setGerak", x, y); }
function setTegak(sc: Obj, t: number): void { callMethod(sc, "setTegak", t); }
function halt(sc: Obj): void {
  try {
    setGerak(sc, 0, 0);
    setTegak(sc, 0);
  } catch { /* scene game sedang dibongkar */ }
}

export interface DivingRuntime {
  data: DivingData;
  /** Siarkan daftar kerang bila scene/daftar/hari/status buka berubah. */
  checkKerang(sc: Obj): void;
  /** Siarkan daftar kerang sekarang (scene baru dari fiber). */
  broadcastKerang(sc: Obj): void;
  /** Sinkron data live dari scene (loop 50 ms). */
  liveTick(sc: Obj): void;
  /** Satu tick navigasi auto-pilot (loop 50 ms, didaftarkan sesudah loop sinkron). */
  autopilotTick(): void;
}

export function installDivingRuntime(life: Lifecycle): DivingRuntime {
  const extensionVersion = __EXTENSION_VERSION__;
  const data = initDivingData();
  const scene = (): Obj | null => {
    const sc = getInstance("scene");
    return isObj(sc) ? sc : null;
  };

  // ---- Kerang ----------------------------------------------------------------------------
  let lastShellScene: Obj | null = null;
  let lastShellList: unknown[] | null = null;
  let lastShellDay: unknown = null;
  let lastOpenedSignature = "";
  let reachMap: Map<unknown, boolean> | null = null;

  function broadcastKerang(sc: Obj): void {
    const kerang = sceneKerang(sc);
    if (!kerang || kerang.length === 0) return;
    try {
      const { list, reach } = buildRealKerangList(sc, divingAvoid.isShellReachable);
      reachMap = reach;
      setShellReachable(reach);
      lastOpenedSignature = shellOpenSignature(kerang);
      const day = sceneDay(sc);
      if (sc !== lastShellScene) {
        fishHunt.sessionFoundPearl = false;
        fishHunt.antiRugiActive = false;
      }
      if (sc !== lastShellScene || day !== lastShellDay) {
        // ID ikan berulang per scene/hari: daftar lewati lama tidak berlaku lagi.
        fishHunt.skipped.clear();
        fishHunt.target = null;
        fishDistCache.clear();
      }
      lastShellScene = sc;
      lastShellList = kerang;
      lastShellDay = day;
      setRealKerang(list);
      window.dispatchEvent(new CustomEvent("ks_real_kerang_loaded", {
        detail: { hari: lastShellDay, kerang: list, pearlShellIndex: pearlShellIndex(sc) }
      }));
      console.log("[DivingRadar] Broadcasted", list.length, "real 3D shells (opened sig:", lastOpenedSignature.replace(/0/g, "").length, ")");
    } catch (e) {
      console.warn("[DivingRadar] Failed to extract real shells:", e);
    }
  }

  function checkKerang(sc: Obj): void {
    const kerang = sceneKerang(sc);
    if (!kerang || kerang.length === 0) return;
    const sig = shellOpenSignature(kerang);
    if (sc !== lastShellScene || kerang !== lastShellList || sceneDay(sc) !== lastShellDay || sig !== lastOpenedSignature) {
      broadcastKerang(sc);
    }
  }

  // ---- State auto-pilot ------------------------------------------------------------------
  const manual = createManualOverride();
  const autopilot = {
    active: false,
    target: null as AutopilotTarget | null,
    autoOpen: true,
    autoChain: true,
    phase: "swim" as "swim" | "open",
    opener: null as Opener | null, // diving/open.ts: mesin buka kerang untuk target aktif
    lockedSince: 0,
    lastSnapAt: 0,
    guardUntil: 0, // penjaga hiu aktif sampai waktu ini (performance.now) walau auto-pilot jeda
    lastShellOpenedAt: 0,
    lastShellPos: null as { x: number; z: number; d: number } | null,
    manualPaused: false
  };

  // Berburu ikan sekalian (diving/hunt.ts)
  const fishHunt = {
    enabled: readStorage("ks_diving_fish_hunt") === "1",
    mode: (readStorage("ks_diving_fish_mode") === "all" ? "all" : "near_route") as FishMode,
    force: readStorage("ks_diving_fish_force") === "1",
    antiRugi: readStorage("ks_diving_anti_rugi") === "1",
    antiRugiActive: false,
    sessionFoundPearl: false,
    target: null as FishInfo | null,
    startedAt: 0,
    lastCatchAt: 0,
    lastReselectAt: 0,
    skipped: divingHunt.createSkipList(),
    remainingShells: [] as RemainingShell[]
  };

  /** Setelan berburu yang berlaku (anti-rugi aktif menimpa sementara, setelan pengguna tetap). */
  const huntCfg = () => divingHunt.effectiveHuntSettings(fishHunt, fishHunt.antiRugiActive);

  // Daftar ikan dibaca oleh loop sinkron dan loop auto-pilot pada tick yang sama: pakai ulang.
  let fishListCache: { sc: Obj; at: number; list: FishInfo[] } | null = null;
  function fishListOf(sc: Obj, now: number): FishInfo[] {
    if (fishListCache && fishListCache.sc === sc && now - fishListCache.at < 40) return fishListCache.list;
    const list = extractFishList(sc);
    fishListCache = { sc, at: now, list };
    return list;
  }

  function applyFishHuntPatch(p: FishHuntPatch): void {
    if (p.enabled !== undefined) fishHunt.enabled = p.enabled;
    if (p.mode !== undefined) fishHunt.mode = p.mode;
    if (p.force !== undefined) fishHunt.force = p.force;
    if (p.antiRugi !== undefined) {
      fishHunt.antiRugi = p.antiRugi;
      if (!p.antiRugi) fishHunt.antiRugiActive = false;
    }
    if (p.remainingShells) fishHunt.remainingShells = p.remainingShells;
  }

  life.listen<CustomEvent<unknown>>(window, "ks_fish_hunt_config", (e) => {
    applyFishHuntPatch(parseFishHuntConfig(e.detail));
    if (!huntCfg().enabled) fishHunt.target = null;
  });

  const wallhack = createDivingWallhack(life, {
    scene: () => getInstance("scene"),
    activeShellId: () => (autopilot.active && autopilot.target && !autopilot.target.fishOnly ? autopilot.target.i : null),
    activeFishId: () => (huntCfg().enabled && fishHunt.target ? fishHunt.target.i : null),
    reachable: () => reachMap
  });

  // ---- Garis rute 3D (pita tebal 3D) langsung di scene Three.js ---------------------------
  const routeLine = {
    enabled: readStorage("ks_diving_route_3d") !== "0",
    line: null as Obj | null,
    arr: null as Float32Array | null,
    maxVertices: 96 * 12,
    halfWidth: 0.24,
    lastUpdateAt: 0,
    selectedShell: null as SelectedShell | null
  };

  life.listen<CustomEvent<unknown>>(window, "ks_route_line_config", (e) => {
    const d = isObj(e.detail) ? e.detail : {};
    if (typeof d.enabled === "boolean") routeLine.enabled = d.enabled;
    if ("selectedShell" in d) routeLine.selectedShell = parseSelectedShell(d.selectedShell);
    if (!routeLine.enabled && routeLine.line) routeLine.line.visible = false;
  });

  life.add(() => {
    const line = routeLine.line;
    if (line) callMethod(line.parent, "remove", line);
    routeLine.line = null;
    routeLine.arr = null;
  });

  function ensureRouteLine(sc: Obj): Obj | null {
    if (routeLine.line && routeLine.line.parent === sc.scene) return routeLine.line;
    const made = createSceneOverlayMesh(sc, { maxVertices: routeLine.maxVertices, color: 0xff2d2d, opacity: 0.88 });
    if (!made) return null;
    routeLine.line = made.mesh;
    routeLine.arr = made.arr;
    return made.mesh;
  }

  function routeShellTarget(): SelectedShell | null {
    const t = autopilot.target;
    if (autopilot.active) return t ? { i: t.i, x: t.x, z: t.z, d: t.d, fishOnly: t.fishOnly } : null;
    return routeLine.selectedShell;
  }

  function updateRouteLine(sc: Obj): void {
    const now = performance.now();
    if (now - routeLine.lastUpdateAt < 180) return;
    routeLine.lastUpdateAt = now;

    const p = scenePos(sc);
    if (!routeLine.enabled || !p || sc.permukaan) {
      if (routeLine.line) routeLine.line.visible = false;
      return;
    }
    const mesh = ensureRouteLine(sc);
    const arr = routeLine.arr;
    if (!mesh || !arr) return;

    const pts = divingRoute.buildRoutePoints3D({
      playerPos: { x: p.x, y: p.y, z: p.z },
      fishTarget: huntCfg().enabled ? fishHunt.target : null,
      shellTarget: routeShellTarget(),
      remainingShells: fishHunt.remainingShells,
      rocks: sceneRocksRaw(sc),
      floorFn: sceneFloorFn(sc)
    });

    const vertexCount = divingRoute.buildRouteRibbonVertices(pts, routeLine.halfWidth, arr, routeLine.maxVertices);
    commitOverlayMesh(mesh, vertexCount < 12 ? 0 : vertexCount);
  }

  // ---- Renang cepat (1x / 1.5x / 2x / 3x) & teleport instan -------------------------------
  let swimSpeedMult = parseStoredSwimSpeed(readStorage("ks_diving_swim_speed"));
  let teleportEnabled = readStorage("ks_diving_teleport") === "1";

  life.listen<CustomEvent<unknown>>(window, "ks_swim_speed_config", (e) => {
    const m = parseSwimSpeed(e.detail);
    if (m !== null) swimSpeedMult = m;
  });
  life.listen<CustomEvent<unknown>>(window, "ks_teleport_config", (e) => {
    teleportEnabled = parseEnabledFlag(e.detail);
  });

  function teleportTo(sc: Obj, tx: number, ty: number, tz: number): void {
    const p = scenePos(sc);
    if (!p) return;
    const dest = computeTeleportPosition(tx, ty, tz, { surfaceY: sceneSurfaceY(sc), rocks: sceneRocks(sc), floorFn: sceneFloorFn(sc) });
    callMethod(p, "set", dest.x, dest.y, dest.z);
    if (isObj(sc.v)) callMethod(sc.v, "set", 0, 0, 0);
  }

  function patchFastSwim(sc: Obj): void {
    if (sc.__ksFastSwimPatched || typeof sc.gerakPemain !== "function") return;
    const orig = sc.gerakPemain;
    sc.__ksFastSwimPatched = true;
    sc.gerakPemain = function (this: unknown, dt: unknown, t: unknown): unknown {
      let mult = life.disposed ? 1 : swimSpeedMult;
      const p = scenePos(sc);
      if (mult > 1 && huntCfg().enabled && fishHunt.target && p) {
        const ft = fishHunt.target;
        const dFish = Math.hypot(ft.x - p.x, (ft.y || 0) - p.y, ft.z - p.z);
        if (dFish <= 6.5) mult = 1; // perlambat dekat ikan agar tidak kabur (kabur_m = 5m)
      }
      const effDt = mult > 1 && typeof dt === "number" ? Math.min(0.25, dt * mult) : dt;
      return Reflect.apply(orig, this, [effDt, t]) as unknown;
    };
  }

  // ---- Log diagnostik ----------------------------------------------------------------------
  // Buffer cincin 400 entri. Salin lewat tombol "Salin Log" di panel radar, atau panggil
  // window.__KS_DIVING_DUMP() di konsol. Snapshot dicatat saat berhenti, nyangkut, tiba, klik buka,
  // dan tiap 5 detik selama auto-pilot aktif.
  const DLOG: { buf: Array<Record<string, unknown>>; max: number } = { buf: [], max: 400 };

  function dlog(type: string, extra?: Record<string, unknown>): void {
    DLOG.buf.push({ t: Math.round(performance.now()), at: new Date().toISOString().slice(11, 23), type, ...(extra || {}) });
    if (DLOG.buf.length > DLOG.max) DLOG.buf.shift();
  }

  function snapshot(sc: Obj, target: AutopilotTarget | null): Record<string, unknown> {
    try {
      const p = scenePos(sc);
      if (!p) throw new TypeError("scene tanpa posisi pemain");
      const item = target ? findShellItem(sc, target) : null;
      const nearRocks = sceneRocks(sc)
        .map((r) => ({ gap: Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z) - r.r, x: r.x, y: r.y, z: r.z, r: r.r }))
        .sort((a, b) => a.gap - b.gap)
        .slice(0, 2)
        .map((r) => ({ gap: r1(r.gap), x: r1(r.x), y: r1(r.y), z: r1(r.z), r: r1(r.r) }));
      const floorFn = sceneFloorFn(sc);
      const v = isVec3(sc.v) ? sc.v : null;
      const nv = navigator;
      return {
        pos: { x: r1(p.x), y: r1(p.y), z: r1(p.z) },
        yaw: r1(sc.yaw), pitch: r1(sc.pitch),
        speed: v ? { h: r1(Math.hypot(v.x, v.z)), v: r1(v.y) } : null,
        floor: floorFn ? r1(floorFn(p.x, p.z)) : null,
        flags: { kunci: Boolean(sc.kunci), tertangkap: Boolean(sc.tertangkap), permukaan: Boolean(sc.permukaan), membuka: Boolean(sc.membuka) },
        page: { vis: document.visibilityState, focus: document.hasFocus() },
        target: target ? {
          i: target.i, x: r1(target.x), z: r1(target.z), d: r1(target.d),
          itemY: item ? r1(item.y) : null,
          dibuka: item ? item.dibuka : null,
          gameDist: item ? r1(gameDistance(p, target, item)) : null,
          kerangDekat: typeof sc.kerangDekat === "function" ? callMethod(sc, "kerangDekat") : null
        } : null,
        nav: nv ? { stuck: nv.state.stuckLevel, relax: nv.state.relax, best: r1(nv.state.bestDist), mode: lastAvoidMode } : null,
        phase: autopilot.phase,
        rocks: nearRocks
      };
    } catch (err) {
      return { err: String(err) };
    }
  }

  function dumpText(): string {
    const head = `KS Diving log | ${new Date().toISOString()} | ext ${extensionVersion} | ${location.href}\n`;
    return head + DLOG.buf.map((e) => JSON.stringify(e)).join("\n");
  }

  exposeDivingDump(dumpText);
  life.add(() => exposeDivingDump(undefined));
  life.listen(window, "ks_diving_dump", () => {
    window.dispatchEvent(new CustomEvent("ks_diving_dump_result", { detail: { text: dumpText() } }));
  });

  life.listen(document, "visibilitychange", () => {
    if (document.hidden) manual.releaseAll(performance.now());
    dlog("visibility", { state: document.visibilityState, active: autopilot.active });
    console.log("[DivingAutopilot] Tab", document.visibilityState, autopilot.active ? "(auto-pilot aktif)" : "");
  });
  life.listen(window, "blur", () => dlog("blur", { active: autopilot.active }));
  life.listen(window, "focus", () => dlog("focus", { active: autopilot.active }));

  // ---- Navigator, gerak manusiawi, hiu ------------------------------------------------------
  // Navigator anti-nyangkut (diving/avoid.ts): hindari batu, waypoint bila kerang terkurung batu,
  // pemulihan nyangkut, dan watchdog kemajuan.
  const divePathCache = createDivePathCache();
  // Jalur A* terpisah untuk ikan supaya mengejar ikan tidak membuang jalur kerang (dan sebaliknya).
  const fishPathCache = createDivePathCache();
  const fishDistCache: FishPathDistCache = new Map();
  let fishPathFor: unknown = null;
  let navigator: Navigator | null = null;
  let lastAvoidMode = "none";
  const getNavigator = (): Navigator => (navigator ??= divingAvoid.createNavigator());

  // Perilaku ala manusia (diving/human.ts): goyang arah, jeda di jalan, jeda sebelum buka.
  let human: ReturnType<typeof divingHuman.createHuman> | null = null;
  let motion: Motion | null = null;
  let humanizeEnabled = true;
  const getHuman = () => (human ??= divingHuman.createHuman());

  life.listen<CustomEvent<unknown>>(window, "ks_humanize_toggle", (e) => {
    humanizeEnabled = parseEnabledFlag(e.detail);
    if (!humanizeEnabled) motion = null;
  });

  function resetNav(): void {
    if (navigator) navigator.reset();
    motion = null;
    resetDivePathCache(divePathCache);
    resetDivePathCache(fishPathCache);
    fishDistCache.clear();
    fishPathFor = null;
  }

  function gameDistance(p: Vec3, target: AutopilotTarget, item: ShellItem): number {
    return item.y === undefined ? NaN : divingOpen.gameDistance(p, target, { y: item.y });
  }

  function navInputEnv(sc: Obj) {
    return {
      rocks: sceneRocksRaw(sc),
      pitch: isNum(sc.pitch) ? sc.pitch : undefined,
      surfaceY: sceneSurfaceY(sc),
      floorFn: sceneFloorFn(sc) ?? undefined
    };
  }

  function plannedWaypoint(sc: Obj, p: Vec3, goal: DiveGoal, now: number, cache = divePathCache): DiveGoal {
    return resolvePlannedDiveWaypoint(cache, p, goal, now, sceneRocksRaw(sc), sceneFloorFn(sc), divingRoute.planPath3D);
  }

  /** Jarak tempuh A* ke ikan untuk pemilihan target (ikan di balik batu tidak lagi tampak dekat). */
  function fishDistanceFn(sc: Obj, p: Vec3, now: number): (f: { i?: unknown; x?: number; y?: number; z?: number }) => number {
    const rocks = sceneRocksRaw(sc);
    const floorFn = sceneFloorFn(sc);
    return (f) => {
      if (!isFiniteNum(f.x) || !isFiniteNum(f.z)) return Infinity;
      const y = isFiniteNum(f.y) ? f.y : p.y;
      return fishPathDistance(fishDistCache, p, { i: f.i, x: f.x, y, z: f.z }, now, rocks, floorFn, divingRoute.planPath3D);
    };
  }

  function applySwimMotion(sc: Obj, p: Vec3, nv: Navigator | null, command: SwimCommand, now: number,
    { humanize = false, nearTarget = false } = {}): void {
    motion ??= getHuman().createMotion();
    const calm = (command.mode === "none" || command.mode === "direct") &&
      (!nv || (nv.state.stuckLevel === 0 && now >= nv.state.recoverUntil)) &&
      nearestRockGap(sceneRocks(sc), p.x, p.y, p.z) > 8;
    const turn = motion.step({
      now, desiredYaw: command.yaw, currentYaw: isNum(sc.yaw) ? sc.yaw : undefined,
      calm, canPause: calm, nearTarget, humanize
    });
    if (turn.startPause) {
      nv?.hold(now);
      setGerak(sc, 0, 0);
      setTegak(sc, 0);
      return;
    }

    // Saat belok lebar (termasuk saat avoid/dekat batu), belok tetap halus per tick agar tidak langsung snap.
    const rawYaw = turn.yaw;
    if (calm) {
      sc.yaw = rawYaw;
    } else {
      const maxStep = (command.mode === "recover" || command.mode === "blocked") ? 0.30 : 0.22;
      sc.yaw = turnAngleSmooth(sc.yaw, rawYaw, maxStep);
    }
    const forward = Math.max(0, Math.cos(command.yaw - numOrNaN(sc.yaw)));
    if (forward < 0.5) nv?.hold(now);
    setGerak(sc, command.gerak.x, command.gerak.y * forward);
    setTegak(sc, command.tegak);
  }

  function reportAvoid(mode: string): void {
    if (lastAvoidMode === mode) return;
    dlog("mode", { from: lastAvoidMode, to: mode });
    lastAvoidMode = mode;
    window.dispatchEvent(new CustomEvent("ks_autopilot_avoid", { detail: { mode } }));
  }

  // Kabur dari hiu (diving/shark.ts). Hiu memburu hanya di kedalaman > 6 m, jadi jalan aman
  // satu-satunya adalah naik. Navigator kedua dipakai hanya untuk menghindari batu saat kabur,
  // supaya status nyangkut/kemajuan navigator utama tidak terganggu.
  let shark: Shark | null = null;
  let fleeNav: Navigator | null = null;
  let lastSharkMode = "clear";
  const getShark = (): Shark => (shark ??= divingShark.createShark());
  const getFleeNav = (): Navigator => (fleeNav ??= divingAvoid.createNavigator());

  function reportShark(mode: string, res?: SharkAssessment): void {
    if (lastSharkMode === mode) return;
    lastSharkMode = mode;
    window.dispatchEvent(new CustomEvent("ks_autopilot_shark", {
      detail: { mode, dist: res && res.dist, depth: res && res.depth }
    }));
  }

  interface SharkView { p: Vec3; awas: boolean; memburu: boolean; sergap: boolean }

  // Baca hiu dari scene game (hiuS, sama dengan yang dipakai game) dan indikator merah di HUD game.
  function readShark(sc: Obj, p: Vec3): { hiu: SharkView | null; domDanger: boolean } {
    let hiu: SharkView | null = null;
    const h = sc.hiuS;
    if (isObj(h)) {
      if (h.aktif && numOrNaN(h.pergi) <= 0 && isVec3(h.p)) {
        hiu = { p: { x: h.p.x, y: h.p.y, z: h.p.z }, awas: Boolean(h.awas), memburu: Boolean(h.memburu), sergap: numOrNaN(h.sergap) > 0 };
      }
    } else if (!h && typeof sc.keadaan === "function") {
      // Cadangan bila hiuS tidak ada: keadaan().hiu hanya punya jarak dan sudut relatif kamera.
      try {
        const k = callMethod(sc, "keadaan");
        const kh = isObj(k) && isObj(k.hiu) ? k.hiu : null;
        if (kh && typeof kh.jarak === "number") {
          const a = (isNum(sc.yaw) ? sc.yaw : 0) + (isNum(kh.sudut) ? kh.sudut : 0);
          hiu = {
            p: { x: p.x + Math.sin(a) * kh.jarak, y: p.y, z: p.z + Math.cos(a) * kh.jarak },
            awas: Boolean(kh.awas), memburu: Boolean(kh.memburu), sergap: false
          };
        }
      } catch { /* keadaan() game gagal: anggap tanpa hiu */ }
    }
    let domDanger = false;
    try {
      const el = document.querySelector('[data-testid="diving-hiu"][data-bahaya]');
      domDanger = Boolean(el) && !el?.hasAttribute("data-aman");
    } catch { /* DOM game berubah */ }
    return { hiu, domDanger };
  }

  // Satu tick kabur/sembunyi. Hasil true bila tick ini sudah diurus (auto-pilot tidak lanjut).
  function sharkTick(sc: Obj, p: Vec3, now: number): boolean {
    const sh = getShark();
    const { hiu, domDanger } = readShark(sc, p);
    const res = sh.assess({ now, pos: { x: p.x, y: p.y, z: p.z }, hiu, domDanger });

    if (res.event) {
      const snapS = snapshot(sc, autopilot.target);
      dlog("shark", {
        event: res.event, mode: res.mode, dist: r1(res.dist), depth: r1(res.depth), domDanger,
        hiu: hiu ? { memburu: hiu.memburu, awas: hiu.awas, x: r1(hiu.p.x), y: r1(hiu.p.y), z: r1(hiu.p.z) } : null,
        snap: snapS
      });
      console.warn("[DivingAutopilot] Hiu:", res.event, "mode", res.mode, "jarak", r1(res.dist), "kedalaman", r1(res.depth));
      if (res.event === "flee_start") {
        getFleeNav().reset();
        // Jangan berhenti membuka kerang di tengah ancaman: batalkan, dekati lagi setelah aman.
        if (autopilot.phase === "open") {
          dlog("open_abort_shark", { target: autopilot.target && autopilot.target.i });
          autopilot.phase = "swim";
          autopilot.opener = null;
        }
      }
    }
    reportShark(res.mode, res);
    if (res.mode === "clear") return false;

    // Jika ada hiu: coba alihkan ke kerang lain terdekat yang aman dari hiu (saat sudah di kedalaman
    // aman "hide" atau teleport aktif), daripada menunggu hiu pergi.
    if (autopilot.active && hiu && (res.mode === "hide" || teleportEnabled)) {
      const detour = divingShark.pickSafeDetourShell({
        playerPos: { x: p.x, y: p.y, z: p.z },
        hiu,
        currentTarget: autopilot.target,
        remainingShells: fishHunt.remainingShells
      });
      const raw = fishHunt.remainingShells.find((s) => s === detour)?.raw ?? detour;
      const next = detour ? parseAutopilotTarget({ ...raw, hari: sceneDay(sc) ?? autopilot.target?.hari }) : null;
      if (detour && next) {
        dlog("shark_detour", { from: autopilot.target && autopilot.target.i, to: detour.i, mode: res.mode });
        console.log("[DivingAutopilot] Ada hiu! Alihkan ke kerang aman terdekat #", detour.i);
        autopilot.target = next;
        autopilot.phase = "swim";
        autopilot.opener = null;
        resetNav();
        sh.reset();
        reportShark("clear");
        window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
          detail: { active: true, target: next.detail }
        }));
        return false;
      }
    }

    getNavigator().hold(now); // diam atau menyimpang karena hiu bukan nyangkut
    const cmd = sh.steer(res);

    if (res.mode === "flee") {
      let yaw: unknown = res.awayYaw !== null ? res.awayYaw : sc.yaw;
      let gx = 0;
      let gy = res.awayYaw !== null ? 1 : 0;
      if (res.awayYaw !== null) {
        // Titik tujuan 25 m ke arah menjauh dan dangkal; navigator hanya mengatur belokan menghindari batu.
        const away = res.awayYaw;
        const out = getFleeNav().step({
          now,
          pos: { x: p.x, y: p.y, z: p.z },
          target: { i: -1, x: p.x + Math.sin(away) * 25, z: p.z + Math.cos(away) * 25, d: 3 },
          ...navInputEnv(sc)
        });
        if (!out.stop) {
          yaw = out.yaw;
          gx = out.gerak.x;
          gy = out.gerak.y;
        }
      }
      if (typeof yaw === "number") sc.yaw = yaw;
      setGerak(sc, gx, gy);
      setTegak(sc, cmd ? cmd.tegak : 1);
    } else {
      // Bersembunyi di zona aman: diam, jaga kedalaman 3-5 m.
      setGerak(sc, 0, 0);
      setTegak(sc, cmd ? cmd.tegak : 0);
    }
    return true;
  }

  // ---- Berburu ikan ----------------------------------------------------------------------------
  function readTangkap(sc: Obj): { siap: unknown; bidikan: boolean; dekat: { i: unknown } | null } | null {
    const k = typeof sc.keadaan === "function" ? callMethod(sc, "keadaan") : null;
    const t = isObj(k) && isObj(k.tangkap) ? k.tangkap : null;
    if (!t) return null;
    return { siap: t.siap, bidikan: Boolean(t.bidikan), dekat: isObj(t.dekat) ? { i: t.dekat.i } : null };
  }

  function fishHuntTick(sc: Obj, p: Vec3, now: number, nextShellTarget: AutopilotTarget | null, shellDist: number): boolean {
    const HUNT = divingHunt;
    const ekor = sceneFishEntries(sc);
    if (!ekor) {
      fishHunt.target = null;
      return false;
    }

    if (sc.mutiara != null) {
      fishHunt.sessionFoundPearl = true;
      fishHunt.antiRugiActive = false;
    }

    fishHunt.skipped.prune(now);
    const fishes = fishListOf(sc, now);
    const hariIni = fishes.filter((f) => f.sudah).length;
    const tasCount = document.querySelectorAll('[data-testid="diving-tas-jual"]').length;
    const quota = { hariIni, perHari: HUNT.CFG.perHari, tasCount, tasMaks: HUNT.CFG.tasMaks };
    const playerPos = { x: p.x, y: p.y, z: p.z, d: Math.max(0, -p.y - 0.35) };

    let antiRugiAffordableSet: Set<unknown> | null = null;
    if (fishHunt.antiRugi) {
      const oxEl = document.querySelector('[data-testid="diving-oksigen"]');
      const remOx = HUNT.parseOxygenSeconds(oxEl?.textContent || "");
      const ar = HUNT.evaluateAntiRugi({
        enabled: fishHunt.antiRugi,
        hasPearlInSession: fishHunt.sessionFoundPearl,
        remainingOxygenSec: remOx,
        fishes,
        skippedSet: fishHunt.skipped.ids,
        playerPos,
        quota,
        swimSpeedMult
      });
      if (ar.trigger) {
        // Setelan pengguna tidak diubah; huntCfg() memaksa buru semua selama anti-rugi aktif.
        fishHunt.antiRugiActive = true;
        if ("affordableIds" in ar && Array.isArray(ar.affordableIds)) antiRugiAffordableSet = new Set(ar.affordableIds);
      } else if (fishHunt.antiRugiActive && ar.reason !== "time_plenty") {
        fishHunt.antiRugiActive = false;
      }
    }

    const cfg = huntCfg();
    if (!cfg.enabled) {
      fishHunt.target = null;
      return false;
    }
    if (sc.permukaan && !fishHunt.antiRugiActive) return false;

    if (hariIni >= HUNT.CFG.perHari || tasCount >= HUNT.CFG.tasMaks) {
      fishHunt.target = null;
      return false;
    }

    const affordable = antiRugiAffordableSet;
    const activeFishList = affordable ? fishes.filter((f) => affordable.has(f.i)) : fishes;
    const nextShell = nextShellTarget && !nextShellTarget.fishOnly
      ? { x: nextShellTarget.x, z: nextShellTarget.z, d: nextShellTarget.d }
      : null;

    let activeFish: FishInfo | null = null;
    const current = fishHunt.target;
    if (current) {
      activeFish = fishes.find((f) => f.i === current.i) || null;
      if (!activeFish || activeFish.sudah) {
        fishHunt.lastCatchAt = now;
        dlog("fish_caught", { i: current.i });
        fishHunt.target = null;
        activeFish = null;
      } else if (now - fishHunt.startedAt > HUNT.CFG.targetTimeoutMs) {
        fishHunt.skipped.add(activeFish.i, now);
        dlog("fish_timeout", { i: activeFish.i });
        fishHunt.target = null;
        activeFish = null;
      }
    }

    if (!activeFish) {
      const pickedRaw = HUNT.pickNextFish({
        mode: cfg.mode,
        fishes: activeFishList,
        skippedSet: fishHunt.skipped.ids,
        playerPos,
        nextShell,
        remainingShells: fishHunt.remainingShells,
        quota,
        distanceFn: fishDistanceFn(sc, p, now)
      });
      const picked = activeFishList.find((f) => f === pickedRaw) ?? null;
      if (!picked) return false;
      fishHunt.target = picked;
      fishHunt.startedAt = now;
      fishHunt.lastReselectAt = now;
      activeFish = picked;
      dlog("fish_target", { i: picked.i, jenis: picked.jenis, cara: picked.cara });
    } else {
      const curDist = Math.hypot(activeFish.x - p.x, activeFish.y - p.y, activeFish.z - p.z);
      // Evaluasi ulang target lebih efisien cukup tiap reselectEveryMs, bukan tiap tick 50 ms.
      if (curDist > 8 && now - fishHunt.lastReselectAt >= HUNT.CFG.reselectEveryMs) {
        fishHunt.lastReselectAt = now;
        const betterRaw = HUNT.pickNextFish({
          mode: cfg.mode,
          fishes: activeFishList,
          skippedSet: fishHunt.skipped.ids,
          playerPos,
          nextShell,
          remainingShells: fishHunt.remainingShells,
          quota,
          currentTargetId: activeFish.i,
          distanceFn: fishDistanceFn(sc, p, now)
        });
        const better = activeFishList.find((f) => f === betterRaw) ?? null;
        if (better && better.i !== activeFish.i) {
          fishHunt.target = better;
          fishHunt.startedAt = now;
          activeFish = better;
          dlog("fish_switch_efficient", { i: better.i, jenis: better.jenis, cara: better.cara });
        }
      }
    }

    const fish = activeFish;
    const dist3D = Math.hypot(fish.x - p.x, fish.y - p.y, fish.z - p.z);
    if (!cfg.force && nextShell && HUNT.shouldPrioritizeShellFirst({ distToShell: shellDist, distToFish: dist3D })) {
      fishHunt.target = null;
      return false;
    }
    const tangkap = readTangkap(sc);
    const btnTombak = query('[data-testid="diving-tombak"]');
    const tombakEquipped = Boolean(btnTombak && btnTombak.getAttribute("aria-pressed") === "true");
    const btnTembak = query('[data-testid="diving-tembak"]');
    const shootReady = Boolean(btnTembak && !elementDisabled(btnTembak));
    const btnHand = query('[data-testid="diving-tangkap-tangan"]');
    const handReady = Boolean(btnHand && !elementDisabled(btnHand) && btnHand.getAttribute("aria-busy") !== "true");
    const busy = Boolean(btnHand && btnHand.getAttribute("aria-busy") === "true");

    const act = HUNT.decideFishAction({
      cara: fish.cara,
      dist3D,
      tombakEquipped,
      tombakSiap: tangkap ? numOrNaN(tangkap.siap) : 1,
      bidikanMatch: Boolean(tangkap && tangkap.bidikan),
      tanganDekatMatch: Boolean(tangkap && tangkap.dekat && tangkap.dekat.i === fish.i),
      shootReady,
      handReady,
      busy,
      now,
      lastCatchAt: fishHunt.lastCatchAt
    });

    const nv = getNavigator();
    if (act.type === "swim") {
      if (teleportEnabled) {
        const offset = fish.cara === "tombak" ? 4.2 : 1.1;
        teleportTo(sc, fish.x - offset, fish.y, fish.z);
        nv.hold(now);
        return true;
      }
      if (fishPathFor !== fish.i) {
        resetDivePathCache(fishPathCache);
        fishPathFor = fish.i;
      }
      const fishNavTarget = { i: -1, x: fish.x, z: fish.z, d: Math.max(0.5, -fish.y - 0.35) };
      const planned = plannedWaypoint(sc, p, fishNavTarget, now, fishPathCache);
      if (!fishPathCache.reachable) {
        // A* tidak menemukan celah ke ikan ini: lewati sekarang, jangan tunggu timeout 25 dtk.
        dlog("fish_unreachable", { i: fish.i });
        fishHunt.skipped.add(fish.i, now, HUNT.CFG.unreachableSkipTtlMs);
        fishHunt.target = null;
        nv.hold(now);
        return true;
      }
      const out = nv.step({ now, pos: { x: p.x, y: p.y, z: p.z }, target: planned, ...navInputEnv(sc) });
      if (out.stop) {
        dlog("fish_stuck", { i: fish.i, reason: out.stop });
        fishHunt.skipped.add(fish.i, now);
        fishHunt.target = null;
        return true;
      }
      applySwimMotion(sc, p, nv, out, now);
      return true;
    }

    nv.hold(now);
    halt(sc);

    if (fish.cara === "tombak") {
      if (typeof sc.bidikKe === "function") {
        callMethod(sc, "bidikKe", fish.i);
      } else if (isObj(sc.cam) && isVec3(sc.cam.position)) {
        const ang = HUNT.computeAimAngles(sc.cam.position, fish);
        sc.yaw = turnAngleSmooth(sc.yaw, ang.yaw, 0.22);
        const curPitch = isFiniteNum(sc.pitch) ? sc.pitch : 0;
        sc.pitch = curPitch + clamp(ang.pitch - curPitch, -0.15, 0.15);
      }
      if (act.type === "equip_tombak" && btnTombak) {
        btnTombak.click();
      } else if (act.type === "shoot" && btnTembak) {
        fishHunt.lastCatchAt = now;
        btnTembak.click();
      }
    } else if (act.type === "catch_hand" && btnHand) {
      fishHunt.lastCatchAt = now;
      btnHand.click();
    }
    return true;
  }

  // ---- Perintah & berhenti --------------------------------------------------------------------
  function stopAutopilot(reason = "stopped", extra?: unknown): void {
    if (!autopilot.active) return;
    autopilot.active = false;
    const lastTarget = autopilot.target;
    autopilot.target = null;
    autopilot.phase = "swim";
    autopilot.opener = null;
    manual.reset();
    autopilot.manualPaused = false;
    const guardDuringChain = autopilot.autoChain &&
      !["manual_stop", "user_input", "locked", "layout_changed"].includes(reason);
    autopilot.guardUntil = guardDuringChain ? performance.now() + 15000 : 0;
    if (!guardDuringChain && shark) shark.reset();

    const sc = scene();
    const snap = sc && scenePos(sc) ? snapshot(sc, lastTarget) : null;
    if (sc) halt(sc);

    reportAvoid("none");
    reportShark("clear");
    dlog("stop", { reason, extra, snap });
    if (reason === "arrived") {
      console.log("[DivingAutopilot] Stopped:", reason);
    } else {
      // Alasan selain tiba selalu disertai snapshot supaya sebabnya bisa dibaca dari konsol.
      console.warn("[DivingAutopilot] Stopped:", reason, extra || "", snap ? JSON.stringify(snap) : "");
    }
    window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
      detail: { active: false, reason, target: lastTarget ? lastTarget.detail : lastTarget, autoChain: autopilot.autoChain }
    }));
  }

  life.listen<CustomEvent<unknown>>(window, "ks_autopilot_command", (e) => {
    const cmd = parseAutopilotCommand(e.detail);
    if (cmd.fishHunt) applyFishHuntPatch(cmd.fishHunt);
    if (cmd.swimSpeed !== undefined) swimSpeedMult = cmd.swimSpeed;
    if (cmd.teleport !== undefined) teleportEnabled = cmd.teleport;
    if (cmd.action === "start" && cmd.target) {
      const target = cmd.target;
      if (cmd.humanize !== undefined) {
        humanizeEnabled = cmd.humanize;
        if (!humanizeEnabled) motion = null;
      }
      autopilot.active = true;
      autopilot.target = target;
      autopilot.autoOpen = cmd.autoOpen;
      autopilot.autoChain = cmd.autoChain;
      autopilot.phase = "swim";
      autopilot.opener = null;
      autopilot.lockedSince = 0;
      autopilot.lastSnapAt = 0;
      resetNav();
      autopilot.guardUntil = 0;
      manual.reset();
      autopilot.manualPaused = false;
      console.log("[DivingAutopilot] Start towards kerang #", target.i);
      const sc0 = scene();
      dlog("start", { target: target.i, autoOpen: autopilot.autoOpen, autoChain: autopilot.autoChain, snap: sc0 && scenePos(sc0) ? snapshot(sc0, target) : null });
      window.dispatchEvent(new CustomEvent("ks_autopilot_status", {
        detail: { active: true, target: target.detail }
      }));
    } else if (cmd.action === "stop") {
      stopAutopilot("manual_stop");
    } else if (cmd.action === "skip" && !autopilot.target?.fishOnly) {
      stopAutopilot("manual_skip");
    }
  });

  // Ambil-alih manual. Tombol gerak fisik (WASD/panah/Spasi) menjeda kemudi auto-pilot selama
  // ditekan; auto-pilot dan rantai lanjut sendiri MANUAL_RESUME_MS setelah tombol dilepas. Esc
  // menghentikan auto-pilot sepenuhnya. Pintasan dengan Cmd/Ctrl/Alt (mis. Cmd+Opt+Panah untuk
  // pindah tab) bukan kemudi manual, dan event buatan skrip (isTrusted=false) diabaikan.
  // Game menimpa input setGerak per sumbu dengan tombol yang ditekan, jadi halt() saat jeda aman.
  life.listen<KeyboardEvent>(window, "keydown", (e) => {
    if (!autopilot.active) return;
    if (e.metaKey || e.ctrlKey || e.altKey || !e.isTrusted) return;
    if (e.code === "Escape") {
      stopAutopilot("user_input", e.code);
      return;
    }
    // Panah di tab HUD / Space di tombol HUD / ketikan di kolom bukan kemudi manual.
    if (isExtensionUiKeyTarget(e.target)) return;
    const now = performance.now();
    if (!manual.press(e.code, now)) return;
    const sc = scene();
    if (sc) halt(sc);
    if (autopilot.phase === "open") autopilot.phase = "swim"; // opener dilanjutkan saat tiba lagi
    dlog("manual_start", { key: e.code, snap: sc && scenePos(sc) ? snapshot(sc, autopilot.target) : null });
    console.log("[DivingAutopilot] Kendali manual", e.code, "- lanjut otomatis setelah tombol dilepas");
    reportAvoid("manual");
  }, true);
  life.listen<KeyboardEvent>(window, "keyup", (e) => manual.release(e.code, performance.now()), true);
  life.listen(window, "blur", () => manual.releaseAll(performance.now()));

  // ---- Buka kerang ----------------------------------------------------------------------------
  // Pemain diam sampai game sendiri menandai kerang terbuka (dibuka=true), klik tombol hanya bila
  // tombol game benar-benar ada, dan kegagalan (server menolak, klik diabaikan, menjauh) dicoba ulang
  // dengan jeda. Hasil dilaporkan jujur: sukses -> ks_shell_opened_auto; gagal ->
  // stopAutopilot("open_failed"|"unreachable").
  function beginOpen(sc: Obj, target: AutopilotTarget, now: number): void {
    autopilot.phase = "open";
    if (!autopilot.opener) {
      const opener = humanizeEnabled ? divingOpen.createOpener() : divingOpen.createOpener({ cfg: { settle: [0, 0] } });
      autopilot.opener = opener;
      let minReadyAt = 0;
      const lp = autopilot.lastShellPos;
      if (autopilot.lastShellOpenedAt > 0 && lp) {
        const distPrev = Math.hypot((target.x || 0) - lp.x, (target.z || 0) - lp.z, (target.d || 0) - lp.d);
        const minTravelMs = Math.max(6000, Math.round((distPrev / 3.0) * 1000));
        minReadyAt = autopilot.lastShellOpenedAt + minTravelMs;
      }
      opener.begin(now, target.i, minReadyAt);
      console.log("[DivingAutopilot] Arrived at kerang #", target.i, "- opening...");
      dlog("arrive", { target: target.i, waitMs: Math.max(0, Math.round(minReadyAt - now)), snap: snapshot(sc, target) });
    } else {
      autopilot.opener.resume(now);
      dlog("arrive_again", { target: target.i });
    }
    halt(sc);
  }

  function shellOpened(reached: AutopilotTarget | null, chain: boolean): void {
    window.dispatchEvent(new CustomEvent("ks_shell_opened_auto", {
      detail: { kerang: reached ? reached.detail : reached, autoChain: chain, ok: true }
    }));
  }

  function openTick(sc: Obj, opener: Opener, target: AutopilotTarget, item: ShellItem | null, gd: number, now: number, gameSelectedTarget: boolean): void {
    if (navigator) navigator.hold(now);
    halt(sc);

    const btn = query('[data-testid="diving-kerang"]');
    const busy = Boolean(btn && btn.getAttribute("aria-busy") === "true");
    const act = opener.tick(now, {
      dist: gd,
      busy,
      opened: Boolean(item && item.dibuka),
      targetInRange: gameSelectedTarget && gd < divingOpen.CFG.jangkau,
      buttonReady: Boolean(btn && !elementDisabled(btn) && !busy && (gameSelectedTarget || typeof sc.kerangDekat !== "function"))
    });

    if (act.type === "wait") return;

    if (act.type === "click") {
      dlog("click", { target: target.i, attempt: act.attempt, snap: snapshot(sc, target) });
      console.log("[DivingAutopilot] Klik buka kerang #", target.i, "percobaan", act.attempt);
      btn?.click();
      return;
    }

    if (act.type === "reapproach") {
      autopilot.phase = "swim";
      dlog("reapproach", { target: target.i, reason: act.reason, snap: snapshot(sc, target) });
      console.warn("[DivingAutopilot] Dekati kerang lagi:", act.reason);
      return;
    }

    if (act.type === "success") {
      const reached = autopilot.target;
      const chain = autopilot.autoChain;
      autopilot.lastShellOpenedAt = now;
      if (reached) autopilot.lastShellPos = { x: reached.x || 0, z: reached.z || 0, d: reached.d || 0 };
      dlog("opened", { target: target.i, attempts: act.attempts });
      stopAutopilot("arrived");
      shellOpened(reached, chain);
      return;
    }

    stopAutopilot(act.reason, act.detail);
  }

  // ---- Loop navigasi auto-pilot (50 ms) -------------------------------------------------------
  function autopilotTick(): void {
    // Jeda antar kerang (rantai): auto-pilot belum aktif lagi, tapi hiu tetap harus dihindari.
    if (!autopilot.active && autopilot.guardUntil > 0) {
      const sg = scene();
      const nowG = performance.now();
      const pg = scenePos(sg);
      if (nowG > autopilot.guardUntil) {
        autopilot.guardUntil = 0;
        if (shark) shark.reset();
        reportShark("clear");
      } else if (sg && pg && !document.hidden && !sg.kunci && !sg.tertangkap) {
        try { sharkTick(sg, pg, nowG); } catch (e) { console.warn("[DivingAutopilot] Error di penjaga hiu:", e); }
      }
      return;
    }
    const target0 = autopilot.target;
    const sc = scene();
    if (!autopilot.active || !target0 || !sc) return;

    try {
      const p = scenePos(sc);
      if (!p) return;

      const now = performance.now();
      // Pemain sedang mengemudi sendiri: jangan ikut mengemudi, jangan hitung nyangkut.
      const manualState = manual.status(now);
      if (manualState.paused) {
        getNavigator().hold(now);
        halt(sc);
        autopilot.manualPaused = true;
        return;
      }
      if (autopilot.manualPaused) {
        autopilot.manualPaused = false;
        resetNav(); // posisi berubah: rencana jalur lama tidak berlaku
        dlog("manual_end", { snap: snapshot(sc, target0) });
        console.log("[DivingAutopilot] Lanjut otomatis ke kerang #", target0.i);
        reportAvoid("none");
      }
      const item = target0.fishOnly ? null : findShellItem(sc, target0);
      const kerang = sceneKerang(sc);
      if (!target0.fishOnly && kerang && kerang.length && !item) {
        stopAutopilot("layout_changed");
        return;
      }
      // Target navigator disetel agar jarak 3D-nya sama dengan jarak game (kerang.y + 0.3).
      // Tanpa ini "tiba" kita bisa meleset sampai 0.65 m dari jangkauan tombol buka (3.2 m).
      const navTarget0 = { i: target0.i, x: target0.x, z: target0.z, d: target0.d };
      const target = item ? divingOpen.toNavTarget(navTarget0, { y: item.y }) : navTarget0;

      const pd = Math.max(0, -p.y - 0.35);
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const dd = target.d - pd;
      const distXZ = Math.hypot(dx, dz);
      const dist3D = Math.hypot(distXZ, dd);
      const gd = item ? gameDistance(p, target0, item) : dist3D;

      // Log berkala (hanya ke buffer) untuk membaca perjalanan setelah kejadian.
      if (now - autopilot.lastSnapAt > 5000) {
        autopilot.lastSnapAt = now;
        dlog("tick", { snap: snapshot(sc, target0) });
      }

      const nvEarly = getNavigator();

      // Kerang sudah terbuka di game (mis. dibuka manual): selesai tanpa mengklik lagi.
      if (item && item.dibuka && autopilot.phase === "swim") {
        const chain = autopilot.autoChain;
        dlog("already_open", { target: target0.i });
        stopAutopilot("arrived");
        shellOpened(target0, chain);
        return;
      }

      // Input dikunci game (tertangkap hiu, sesi selesai): karakter memang tidak bergerak, bukan
      // nyangkut. Tahan pengukuran; berhenti hanya bila terkunci lama.
      if (sc.kunci || sc.tertangkap) {
        nvEarly.hold(now);
        if (!autopilot.lockedSince) {
          autopilot.lockedSince = now;
          dlog("locked", { kunci: Boolean(sc.kunci), tertangkap: Boolean(sc.tertangkap) });
          console.warn("[DivingAutopilot] Game mengunci kontrol", sc.kunci ? "(kunci)" : "(tertangkap)");
        } else if (now - autopilot.lockedSince > 20000) {
          stopAutopilot("locked", sc.tertangkap ? "tertangkap" : "kunci");
        }
        return;
      }
      if (autopilot.lockedSince) {
        dlog("unlocked", { after: Math.round(now - autopilot.lockedSince) });
        autopilot.lockedSince = 0;
      }

      // Tab tersembunyi: game berhenti menggambar dan menggerakkan karakter. Posisi diam saat itu
      // bukan nyangkut, jadi pengukuran ditahan dan dilanjut saat tab kembali.
      if (document.hidden) {
        nvEarly.hold(now);
        return;
      }

      // Hiu: prioritas di atas semua (navigasi, buka kerang). Naik dan menjauh sampai aman.
      if (sharkTick(sc, p, now) || autopilot.target !== target0) return;

      // Mode Paksa Buru: abaikan kerang, langsung buru ikan sesuai aturan mode yang dipilih
      // Paksa Buru: ikan dulu, kerang diabaikan. Bila tidak ada ikan yang bisa diburu (kuota harian
      // game 12 tercapai, tas penuh, atau semua ikan dilewati), target kerang tetap dikejar; hanya
      // target khusus ikan yang berhenti.
      const cfgNow = huntCfg();
      const forceHunt = cfgNow.enabled && cfgNow.force;
      if (forceHunt) {
        if (fishHuntTick(sc, p, now, null, Infinity)) return;
        if (target0.fishOnly) {
          stopAutopilot("fish_done");
          return;
        }
      }

      const gameSelectedTarget = Boolean(item) && callMethod(sc, "kerangDekat") === target0.i;
      if (autopilot.phase === "open" && autopilot.opener) {
        openTick(sc, autopilot.opener, target0, item, gd, now, gameSelectedTarget);
        return;
      }

      // Berburu ikan sekalian (mode "near_route" atau "all") saat berenang
      if (!forceHunt && fishHuntTick(sc, p, now, target0, gd)) return;
      if (target0.fishOnly) {
        stopAutopilot("fish_done");
        return;
      }

      // Game bisa memilih target yang hanya terjangkau dari tepi batu.
      const arriveDist = divingOpen.CFG.arriveDist;
      const openRange = divingOpen.CFG.jangkau;
      if (gd <= arriveDist || (gameSelectedTarget && gd < openRange)) {
        if (autopilot.autoOpen) beginOpen(sc, target0, now);
        else stopAutopilot("arrived");
        return;
      }

      if (item && item.y !== undefined && isOpeningRangeInsideRock(sceneRocks(sc), target0.x, item.y + 0.3, target0.z, openRange)) {
        stopAutopilot("no_progress", "inside_rock");
        return;
      }

      const nv = getNavigator();

      // Jeda "manusia" di jalan: diam sebentar sambil menoleh. Navigator diberi tahu supaya diam ini
      // tidak dihitung nyangkut atau tanpa kemajuan.
      if (humanizeEnabled && motion && motion.paused(now)) {
        nv.hold(now);
        const lookYaw = motion.hold(now);
        sc.yaw = lookYaw;
        sc.hadap = lookYaw;
        setGerak(sc, 0, 0);
        setTegak(sc, 0);
        reportAvoid("none");
        return;
      }

      if (teleportEnabled) {
        const destY = item && item.y !== undefined ? item.y + 0.8 : -Math.max(1, target0.d || 1);
        teleportTo(sc, target0.x, destY, target0.z);
        nv.hold(now);
        return;
      }

      // Navigator: hindari batu, waypoint A* bila rute terhalang batu, pulihkan bila nyangkut.
      const planned = plannedWaypoint(sc, p, target, now);
      // Profil kedalaman tercepat ("Berat" game = laju dari kedalaman pemain): naik ke kedalaman
      // jelajah, meluncur, lalu turun menjelang kerang. Hanya saat menuju kerang langsung; waypoint
      // A* (memutari/di atas batu) tetap menentukan kedalaman sendiri.
      const direct = planned.x === target.x && planned.z === target.z;
      const tegakHint = direct ? cruiseTegak(distXZ, pd, target.d) : null;
      const out: NavResult = nv.step({ now, pos: { x: p.x, y: p.y, z: p.z }, target: planned, tegakHint, ...navInputEnv(sc) });

      if (out.stop) {
        // stopAutopilot mencatat alasan beserta snapshot ke konsol dan buffer log.
        stopAutopilot(out.stop, "relax=" + out.relax);
        return;
      }
      if (out.mode === "recover" && lastAvoidMode !== "recover") {
        const snapS = snapshot(sc, target0);
        dlog("stuck", { level: nv.state.stuckLevel, snap: snapS });
        console.warn("[DivingAutopilot] Stuck level", nv.state.stuckLevel, "- recovering", JSON.stringify(snapS));
      }

      reportAvoid(out.mode);

      applySwimMotion(sc, p, nv, out, now, { humanize: humanizeEnabled, nearTarget: dist3D < 6 });

      // Highlight mesh kerang target agar selalu kelihatan dan berkilau di Three.js!
      if (item) {
        const m = isObj(item.raw.m) ? item.raw.m : null;
        if (m && isObj(m.g)) m.g.visible = true; // Jangan di-cull oleh jarak
        if (isObj(item.raw.kilap)) item.raw.kilap.visible = true;
      }
    } catch (e) {
      console.warn("[DivingAutopilot] Error in tick:", e);
    }
  }

  // ---- Sinkron data live dari scene -------------------------------------------------------------
  // Jumlah isi tas dibaca dari DOM; cukup tiap 500 ms (liveTick jalan 20x/detik).
  const TAS_COUNT_TTL_MS = 500;
  let tasCountCache = 0;
  let tasCountAt = -Infinity;
  function tasCountNow(now: number): number {
    if (now - tasCountAt >= TAS_COUNT_TTL_MS) {
      tasCountAt = now;
      tasCountCache = document.querySelectorAll('[data-testid="diving-tas-jual"]').length;
    }
    return tasCountCache;
  }

  function liveTick(sc: Obj): void {
    const p = scenePos(sc);
    if (p) applyScenePose(data, sc, p, "direct_scene");
    if (sceneKerang(sc)) checkKerang(sc);
    const now = performance.now();
    const ekor = sceneFishEntries(sc);
    if (ekor) {
      data.tangkapan = {
        hariIni: countCaught(ekor),
        perHari: divingHunt.CFG.perHari,
        tasCount: tasCountNow(now),
        tasMaks: divingHunt.CFG.tasMaks,
        total: ekor.length,
        spawns: divingHunt.summarizeFishSpawns(fishListOf(sc, now))
      };
    }
    const opener = autopilot.opener?.state ?? null;
    data.liveAction = computeLiveAction({
      pos: p,
      tertangkap: Boolean(sc.tertangkap),
      kunci: Boolean(sc.kunci),
      sharkMode: lastSharkMode,
      active: autopilot.active,
      phase: autopilot.phase,
      target: autopilot.target,
      opener,
      now,
      fishTarget: huntCfg().enabled ? fishHunt.target : null,
      antiRugiActive: fishHunt.antiRugiActive,
      teleport: teleportEnabled,
      swimSpeedMult,
      manual: manual.status(now)
    });
    updateRouteLine(sc);
    patchFastSwim(sc);
    wallhack.ensureLoop(); // mulai lagi loop ESP/Chams setelah kembali ke /diving
  }

  return { data, checkKerang, broadcastKerang, liveTick, autopilotTick };
}

function numOrNaN(v: unknown): number {
  return typeof v === "number" ? v : NaN;
}
