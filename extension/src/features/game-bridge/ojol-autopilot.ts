// Auto-pilot Ojol mode kendarai di peta desa 3D. Mengemudi lewat kemudi bawaan game (inst.kemudi,
// fisika & jalur petak milik game) dan hanya memutuskan belokan: pathfinder BFS di graf jalan game
// (inst.navRoads) mencari jalan terdekat ke petak tujuan, lalu antre belok kiri/kanan/putar balik
// tepat sebelum persimpangan. Posisi kendaraan tidak pernah ditulis langsung (tanpa teleport).
//
// Diverifikasi statis terhadap bundle live 2026-12-04 (chunk 33nlg2ix1b96w.js: setKemudi, kemudiStep,
// e3/e5/e6/e8, navParkir; modul 914801 graf jalan; modul 576640 rute). Saat trip Ojol, game memasang
// `ojolKali` sehingga kemudi bawaan tidak memilih arah sendiri di persimpangan ("Pilih arah") dan
// tidak berhenti di tujuan; dua hal itu yang diisi modul ini.
import type { Disposer, Lifecycle } from "../../shared/lifecycle.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isMapLike, isNum, isObj, type Obj } from "./guards.ts";

export interface RoutePoint extends Obj { x: number; y: number }

const isRoutePoint = (v: unknown): v is RoutePoint => isObj(v) && isNum(v.x) && isNum(v.y);

/** Rute aktif dari inst.nav; null bila belum ada/rusak. (kemudiTujuan tidak dipakai: basi saat trip Ojol.) */
export function readOjolRoute(inst: Obj): { pts: RoutePoint[]; to: RoutePoint } | null {
  const nav = isObj(inst.nav) ? inst.nav : null;
  const route = nav && isObj(nav.route) ? nav.route : null;
  if (!route || !Array.isArray(route.pts) || route.pts.length === 0 || !route.to) return null;
  if (!isRoutePoint(route.to) || !route.pts.every(isRoutePoint)) return null;
  return { pts: route.pts.filter(isRoutePoint), to: route.to };
}

// ==========================================
// GRAF JALAN & PATHFINDER (murni)
// ==========================================

export type Dir = readonly [number, number];
export interface Tile { x: number; y: number }
/** Graf jalan game: "x,y" -> node dengan `links` (Set arah "E"/"S"/"W"/"N"). */
export type RoadGraph = ReadonlyMap<string, unknown>;

/** Arah petak resmi (modul 914801 `d`): y bertambah ke selatan. */
const LINK_DIRS: Readonly<Record<string, Dir>> = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
const tileKey = (x: number, y: number): string => `${x},${y}`;
/** Negasi tanpa -0 (port `eZ`). */
const neg = (n: number): number => (n === 0 ? 0 : -n);
/** Arah kiri/kanan relatif arah hadap (port `e1`/`e0` game). */
export const leftOf = (d: Dir): Dir => [d[1], neg(d[0])];
export const rightOf = (d: Dir): Dir => [neg(d[1]), d[0]];
const sameDir = (a: Dir, b: Dir): boolean => a[0] === b[0] && a[1] === b[1];

function linksOf(node: unknown): string[] {
  if (!isObj(node)) return [];
  const links = node.links;
  if (Array.isArray(links)) return links.filter((l): l is string => typeof l === "string");
  if (isObj(links) && typeof (links as { forEach?: unknown }).forEach === "function") {
    const out: string[] = [];
    (links as { forEach(cb: (v: unknown) => void): void }).forEach((v) => { if (typeof v === "string") out.push(v); });
    return out;
  }
  return [];
}

/** Arah keluar yang sah dari petak (port `e5`: link ada dan petak tetangga juga jalan). */
export function roadNeighbors(roads: RoadGraph, x: number, y: number): Dir[] {
  const out: Dir[] = [];
  for (const link of linksOf(roads.get(tileKey(x, y)))) {
    const d = LINK_DIRS[link];
    if (d && roads.has(tileKey(x + d[0], y + d[1]))) out.push(d);
  }
  return out;
}

/** Petak jalan terdekat (port `eX.q`: petak bulat bila jalan, selain itu jarak euklides terkecil). */
export function nearestRoadTile(roads: RoadGraph, p: Tile): Tile | null {
  const rx = Math.round(p.x);
  const ry = Math.round(p.y);
  if (roads.has(tileKey(rx, ry))) return { x: rx, y: ry };
  let best: Tile | null = null;
  let bestD = Infinity;
  for (const k of roads.keys()) {
    const i = k.indexOf(",");
    const x = Number(k.slice(0, i));
    const y = Number(k.slice(i + 1));
    const d = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = { x, y }; }
  }
  return best;
}

/** BFS dari petak tujuan: jarak (jumlah petak) setiap petak jalan yang terhubung ke tujuan. */
export function roadDistances(roads: RoadGraph, goal: Tile): Map<string, number> {
  const dist = new Map<string, number>();
  if (!roads.has(tileKey(goal.x, goal.y))) return dist;
  dist.set(tileKey(goal.x, goal.y), 0);
  const queue: Tile[] = [goal];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (!cur) break;
    const dc = dist.get(tileKey(cur.x, cur.y)) ?? 0;
    // Graf jalan simetris (link dipasang dua arah oleh game), jadi BFS mundur dari tujuan sah.
    for (const d of roadNeighbors(roads, cur.x, cur.y)) {
      const nx = cur.x + d[0];
      const ny = cur.y + d[1];
      const k = tileKey(nx, ny);
      if (dist.has(k)) continue;
      dist.set(k, dc + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

const distCache = new WeakMap<object, { key: string; dist: Map<string, number> }>();
/** roadDistances dengan cache per graf & tujuan (graf jalan game tetap selama scene hidup). */
function cachedDistances(roads: RoadGraph, goal: Tile): Map<string, number> {
  const key = tileKey(goal.x, goal.y);
  const hit = distCache.get(roads);
  if (hit && hit.key === key) return hit.dist;
  const dist = roadDistances(roads, goal);
  distCache.set(roads, { key, dist });
  return dist;
}

/** Jalur petak terpendek dari `from` ke `goal` (termasuk keduanya); null bila tidak terhubung. */
export function findRoadPath(roads: RoadGraph, from: Tile, goal: Tile): Tile[] | null {
  const dist = roadDistances(roads, goal);
  let cur = from;
  let dc = dist.get(tileKey(cur.x, cur.y));
  if (dc === undefined) return null;
  const path: Tile[] = [cur];
  while (dc > 0) {
    let next: Tile | null = null;
    for (const d of roadNeighbors(roads, cur.x, cur.y)) {
      const n = { x: cur.x + d[0], y: cur.y + d[1] };
      if (dist.get(tileKey(n.x, n.y)) === dc - 1) { next = n; break; }
    }
    if (!next) return null;
    cur = next;
    dc -= 1;
    path.push(cur);
  }
  return path;
}

// ==========================================
// KEPUTUSAN KEMUDI (murni)
// ==========================================

export type KemudiCommand = "jalan" | "berhenti" | "kiri" | "kanan" | "putar";

/** Bagian state kemudi game yang dibaca (objek `inst.kemudi`). */
export interface KemudiState {
  from: Tile;
  to: Tile;
  t: number;
  dir: Dir;
  belok: string | null;
  jalan: boolean;
  tunggu: boolean;
  speed: number;
}

export function readKemudi(v: unknown): KemudiState | null {
  if (!isObj(v) || !isRoutePoint(v.from) || !isRoutePoint(v.to)) return null;
  const dir = v.dir;
  if (!Array.isArray(dir) || !isNum(dir[0]) || !isNum(dir[1])) return null;
  return {
    from: { x: v.from.x, y: v.from.y },
    to: { x: v.to.x, y: v.to.y },
    t: isNum(v.t) ? v.t : 0,
    dir: [dir[0], dir[1]],
    belok: typeof v.belok === "string" ? v.belok : null,
    jalan: v.jalan === true,
    tunggu: v.tunggu === true,
    speed: isNum(v.speed) ? v.speed : 0
  };
}

/** Game menganggap sampai bila ≤ 0,9 petak dari navParkir saat trip Ojol (stepNav). */
export const OJOL_ARRIVE_RADIUS = 0.9;

/**
 * Jarak mulai mengerem: e8 mengurangi laju 3,2 × laju jelajah per detik saat `jalan` mati, jadi jarak
 * berhenti ≤ laju/6,4; ditambah satu tick 50 ms dan margin.
 */
export function ojolBrakeDistance(speed: number): number {
  const v = Math.max(0, speed);
  return v / 6.4 + v * 0.05 + 0.15;
}
const PUTAR_COOLDOWN_MS = 900;
const JALAN_COOLDOWN_MS = 1200;

export interface OjolSteerMemo {
  lastPutarAt: number;
  lastJalanAt: number;
}

export interface OjolSteerInput {
  roads: RoadGraph;
  kemudi: KemudiState;
  pos: Tile;
  goal: Tile;
  /** Game sedang menahan kendaraan (setWalkTahan): jangan memaksa jalan. */
  held: boolean;
  now: number;
}

export interface OjolSteerResult {
  /** Perintah untuk setKemudi game; null = tidak ada yang perlu diubah. */
  command: KemudiCommand | null;
  arrived: boolean;
  /** Sisa jalur dalam petak (null bila tujuan tidak terhubung). */
  tilesLeft: number | null;
  connected: boolean;
}

/**
 * Satu keputusan kemudi. Petak keputusan = petak berikutnya yang dituju kemudi (`to`); arah keluar
 * dipilih dari tetangga dengan jarak BFS terkecil ke tujuan (seri: lurus). Belokan diantre lewat
 * `belok` game; perintah hanya dikirim bila nilainya berbeda, karena setKemudi dengan belok yang sama
 * justru membatalkannya. `memo` diperbarui di tempat untuk jeda putar balik/jalan.
 */
export function planOjolSteer(input: OjolSteerInput, memo: OjolSteerMemo): OjolSteerResult {
  const { roads, kemudi, pos, goal, held, now } = input;
  const dist = cachedDistances(roads, goal);
  const at = { x: Math.round(kemudi.to.x), y: Math.round(kemudi.to.y) };
  const dAt = dist.get(tileKey(at.x, at.y));
  const connected = dAt !== undefined;
  const remain = Math.hypot(kemudi.to.x - pos.x, kemudi.to.y - pos.y);
  const tilesLeft = connected ? dAt + remain : null;

  const toGoal = Math.hypot(goal.x - pos.x, goal.y - pos.y);
  if (toGoal <= OJOL_ARRIVE_RADIUS) {
    return { command: kemudi.jalan ? "berhenti" : null, arrived: true, tilesLeft: 0, connected: true };
  }
  if (toGoal <= ojolBrakeDistance(kemudi.speed)) {
    // Rem lebih awal agar berhenti di dalam radius sampai (kemudi bawaan tidak berhenti sendiri saat trip Ojol).
    return { command: kemudi.jalan ? "berhenti" : null, arrived: false, tilesLeft: toGoal, connected: true };
  }
  if (!connected) {
    // Tidak ada jalan ke tujuan dari sini: jangan menebak arah; berhenti dan biarkan game merutekan ulang.
    return { command: kemudi.jalan ? "berhenti" : null, arrived: false, tilesLeft: null, connected: false };
  }

  // Putar balik lebih dulu bila petak asal lebih dekat ke tujuan daripada petak yang dituju.
  const fromTile = { x: Math.round(kemudi.from.x), y: Math.round(kemudi.from.y) };
  const dFrom = dist.get(tileKey(fromTile.x, fromTile.y));
  const between = kemudi.t > 0 && (fromTile.x !== at.x || fromTile.y !== at.y);
  if (between && dFrom !== undefined && dFrom < dAt && now - memo.lastPutarAt > PUTAR_COOLDOWN_MS) {
    memo.lastPutarAt = now;
    return { command: "putar", arrived: false, tilesLeft, connected };
  }

  let want: Dir | null = null;
  let wantD = Infinity;
  for (const d of roadNeighbors(roads, at.x, at.y)) {
    const nd = dist.get(tileKey(at.x + d[0], at.y + d[1]));
    if (nd === undefined) continue;
    if (nd < wantD || (nd === wantD && sameDir(d, kemudi.dir))) { want = d; wantD = nd; }
  }

  let belok: "kiri" | "kanan" | "putar" | null = null;
  if (want && dAt > 0) {
    if (sameDir(want, leftOf(kemudi.dir))) belok = "kiri";
    else if (sameDir(want, rightOf(kemudi.dir))) belok = "kanan";
    else if (sameDir(want, [neg(kemudi.dir[0]), neg(kemudi.dir[1])])) belok = "putar";
  }

  let command: KemudiCommand | null = null;
  if (belok === "putar") {
    if (kemudi.belok !== "putar" && now - memo.lastPutarAt > PUTAR_COOLDOWN_MS) {
      memo.lastPutarAt = now;
      command = "putar";
    }
  } else if (belok !== kemudi.belok) {
    // Belok yang diinginkan berbeda: antre yang baru, atau batalkan belok lama (setKemudi belok yang sama = batal).
    const stale = kemudi.belok === "kiri" || kemudi.belok === "kanan" ? kemudi.belok : null;
    command = belok ?? stale;
  }
  if (!command && !kemudi.jalan && !kemudi.tunggu && !held && now - memo.lastJalanAt > JALAN_COOLDOWN_MS) {
    memo.lastJalanAt = now;
    command = "jalan";
  }
  return { command, arrived: false, tilesLeft, connected };
}

/** Detail ks_ojol_autopilot_command: action start/stop, selain itu null. */
export function parseOjolCommand(v: unknown): "start" | "stop" | null {
  const a = isObj(v) ? v.action : undefined;
  return a === "start" || a === "stop" ? a : null;
}

// ==========================================
// RUNTIME (dunia halaman)
// ==========================================

function goalTile(inst: Obj, roads: RoadGraph, to: RoutePoint): Tile | null {
  // navParkir game: petak jalan terdekat ke titik tujuan (sama dengan aturan "sampai" saat trip Ojol).
  try {
    const p = callMethod(inst, "navParkir", inst.nav);
    if (isRoutePoint(p) && roads.has(tileKey(p.x, p.y))) return { x: p.x, y: p.y };
  } catch { /* pakai cadangan */ }
  return nearestRoadTile(roads, to);
}

export function installOjolAutopilot(life: Lifecycle): void {
  const state = { active: false, memo: { lastPutarAt: 0, lastJalanAt: 0 } as OjolSteerMemo };
  const village = (): Obj | null => {
    const v = getInstance("village");
    return isObj(v) ? v : null;
  };
  const emit = (detail: Obj): void => {
    window.dispatchEvent(new CustomEvent("ks_ojol_nav_tick", { detail }));
  };

  function stopOjol(reason = "stopped"): void {
    if (!state.active) return;
    state.active = false;
    stopNavLoopNow();
    const inst = village();
    if (inst) {
      try {
        const k = readKemudi(inst.kemudi);
        if (k?.jalan) callMethod(inst, "setKemudi", "berhenti");
      } catch { /* instance desa sedang dibongkar */ }
    }
    console.log("[AutoOjol] Autopilot stopped:", reason);
  }

  life.listen<CustomEvent<unknown>>(window, "ks_ojol_autopilot_command", (e) => {
    const action = parseOjolCommand(e.detail);
    if (action === "start") {
      if (state.active) return; // Start ulang tidak mereset state
      state.active = true;
      state.memo = { lastPutarAt: 0, lastJalanAt: 0 };
      ensureNavLoop();
      console.log("[AutoOjol] Autopilot started!");
    } else if (action === "stop") {
      stopOjol("manual_stop");
    }
  });

  // Loop navigasi auto-pilot Ojol (50 ms), hanya hidup selama autopilot aktif.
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
      if (!inst || !w || !isNum(w.x) || !isNum(w.y) || w.ride === "kaki") return;
      const route = readOjolRoute(inst);
      if (!route) {
        emit({ curX: w.x, curY: w.y, distToFinal: 0, hasRoute: false });
        return;
      }
      // Mode kendali Joystik: kemudi bawaan mati, setKemudi tidak berefek. Tidak dipaksa (pengaturan pemain).
      if (inst.kemudiPakai !== true) {
        emit({ curX: w.x, curY: w.y, distToFinal: null, hasRoute: true, needsTombol: true });
        return;
      }
      const roads = isMapLike(inst.navRoads) ? (inst.navRoads as unknown as RoadGraph) : null;
      if (!roads || typeof roads.get !== "function" || typeof roads.has !== "function") return;
      let kemudi = readKemudi(inst.kemudi);
      if (!kemudi) {
        // Kemudi belum dibuat (mis. kendaraan baru dinaiki): setKemudi("jalan") membuatnya di jalan terdekat.
        if (Date.now() - state.memo.lastJalanAt > JALAN_COOLDOWN_MS) {
          state.memo.lastJalanAt = Date.now();
          callMethod(inst, "setKemudi", "jalan");
        }
        kemudi = readKemudi(inst.kemudi);
        if (!kemudi) return;
      }
      const goal = goalTile(inst, roads, route.to);
      if (!goal) return;
      const held = isNum(inst.tahanSampai) && inst.tahanSampai > performance.now();
      const res = planOjolSteer({ roads, kemudi, pos: { x: w.x, y: w.y }, goal, held, now: Date.now() }, state.memo);
      if (res.command) callMethod(inst, "setKemudi", res.command);
      emit({
        curX: w.x,
        curY: w.y,
        distToFinal: res.tilesLeft,
        to: route.to,
        arrived: res.arrived,
        connected: res.connected,
        hasRoute: true
      });
    } catch (err) {
      console.warn("[AutoOjol] Error in navigation tick:", err);
    }
  }

  life.add(() => stopOjol("stopped"));
}
