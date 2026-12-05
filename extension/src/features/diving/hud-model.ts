// Model HUD radar/kompas diving tanpa DOM/chrome: parser data tak tepercaya (event ks_* dari dunia
// halaman, localStorage, respons server/extension), setelan tersimpan, dan keputusan murni
// (kandidat rute, statistik potensi, arah panah kompas). Runtime ada di content.ts.
import { describeShell, type DescribedShell } from "./seabed.ts";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isHari = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const textOf = (value: unknown): string => (value === undefined || value === null ? "" : String(value));

/** Kerang di HUD: posisi + kategori mutiara (dari scene game atau layout cadangan). */
export type HudShell = DescribedShell;

export type RouteMode = "langka" | "prioritas_300" | "potensial" | "all";
export const ROUTE_MODES: readonly RouteMode[] = ["langka", "prioritas_300", "potensial", "all"];
export const isRouteMode = (value: unknown): value is RouteMode =>
  typeof value === "string" && (ROUTE_MODES as readonly string[]).includes(value);

export const ROUTE_MODE_LABELS: Readonly<Record<RouteMode, string>> = {
  langka: "300 only",
  prioritas_300: "300 first",
  potensial: "Nearest 100/300",
  all: "All Kerang"
};

export type FishHuntMode = "near_route" | "all";
export type FishWallhackFilter = "all" | "tombak" | "tangan" | "mahal";
export type SwimSpeed = 1 | 1.5 | 2 | 3;
export const SWIM_SPEEDS: readonly SwimSpeed[] = [1, 1.5, 2, 3];
export const isSwimSpeed = (value: unknown): value is SwimSpeed =>
  typeof value === "number" && (SWIM_SPEEDS as readonly number[]).includes(value);

export const STORAGE_KEYS = {
  routeMode: "ks_diving_route_mode",
  humanize: "ks_diving_humanize",
  randomTargets: "ks_diving_random_targets",
  fishHunt: "ks_diving_fish_hunt",
  fishMode: "ks_diving_fish_mode",
  fishForce: "ks_diving_fish_force",
  route3D: "ks_diving_route_3d",
  swimSpeed: "ks_diving_swim_speed",
  teleport: "ks_diving_teleport",
  antiRugi: "ks_diving_anti_rugi",
  activeTab: "ks_diving_active_tab"
} as const;

export interface DivingSettings {
  routeMode: RouteMode;
  humanize: boolean;
  randomTargets: boolean;
  fishHunt: boolean;
  fishMode: FishHuntMode;
  fishForce: boolean;
  antiRugi: boolean;
  route3D: boolean;
  swimSpeed: SwimSpeed;
  teleport: boolean;
}

/**
 * Setelan HUD dari localStorage (nilai rusak/asing jatuh ke bawaan). `writes` berisi migrasi
 * satu kali: Acak Target mewarisi Mode Manusia bila belum pernah disimpan.
 */
export function readDivingSettings(get: (key: string) => string | null): { settings: DivingSettings; writes: Array<[string, string]> } {
  const writes: Array<[string, string]> = [];
  const savedMode = get(STORAGE_KEYS.routeMode);
  const humanize = get(STORAGE_KEYS.humanize) !== "0";
  const savedRandom = get(STORAGE_KEYS.randomTargets);
  let randomTargets: boolean;
  if (savedRandom === "0" || savedRandom === "1") {
    randomTargets = savedRandom === "1";
  } else {
    randomTargets = humanize;
    writes.push([STORAGE_KEYS.randomTargets, randomTargets ? "1" : "0"]);
  }
  const savedFishMode = get(STORAGE_KEYS.fishMode);
  const savedSpeed = Number(get(STORAGE_KEYS.swimSpeed));
  return {
    settings: {
      routeMode: isRouteMode(savedMode) ? savedMode : "langka",
      humanize,
      randomTargets,
      fishHunt: get(STORAGE_KEYS.fishHunt) === "1",
      fishMode: savedFishMode === "all" || savedFishMode === "near_route" ? savedFishMode : "near_route",
      fishForce: get(STORAGE_KEYS.fishForce) === "1",
      antiRugi: get(STORAGE_KEYS.antiRugi) === "1",
      route3D: get(STORAGE_KEYS.route3D) !== "0",
      swimSpeed: isSwimSpeed(savedSpeed) ? savedSpeed : 1,
      teleport: get(STORAGE_KEYS.teleport) === "1"
    },
    writes
  };
}

export const DIVING_TABS = ["main", "pearls", "fish", "shells", "tracker", "settings"] as const;
export type DivingTab = (typeof DIVING_TABS)[number];
export const isDivingTab = (value: unknown): value is DivingTab =>
  typeof value === "string" && (DIVING_TABS as readonly string[]).includes(value);

/** Daftar ID kerang yang sudah dibuka hari ini (JSON localStorage); entri bukan bilangan bulat ≥0 dibuang. */
export function parseOpenedList(raw: string | null): Set<number> {
  if (!raw) return new Set();
  try {
    const saved: unknown = JSON.parse(raw);
    if (Array.isArray(saved)) {
      return new Set(saved.filter((i): i is number => typeof i === "number" && Number.isInteger(i) && i >= 0));
    }
  } catch { /* JSON rusak */ }
  return new Set();
}

/** Rujukan kerang dari event dunia halaman (dibandingkan dengan layout milik HUD). */
export interface ShellRef {
  i: number;
  x: number;
  z: number;
  d: number;
  hari?: string;
}

export function parseShellRef(value: unknown): ShellRef | null {
  if (!isRecord(value)) return null;
  const { i, x, z, d, hari } = value;
  if (typeof i !== "number" || typeof x !== "number" || typeof z !== "number" || typeof d !== "number") return null;
  const ref: ShellRef = { i, x, z, d };
  if (typeof hari === "string" && hari) ref.hari = hari;
  return ref;
}

/** Layout kerang asli dari scene (`ks_real_kerang_loaded`). null = abaikan event. */
export interface KerangLayout {
  /** Hari WIB dari scene; null bila tidak valid (pemanggil memakai hari ini). */
  hari: string | null;
  shells: HudShell[];
  pearlShellIndex: number | null;
}

export function parseKerangLoaded(detail: unknown): KerangLayout | null {
  if (!isRecord(detail)) return null;
  const { hari, kerang, pearlShellIndex } = detail;
  if (!Array.isArray(kerang) || !kerang.length) return null;
  const shells = new Map<number, HudShell>();
  for (const k of kerang as unknown[]) {
    if (!isRecord(k)) continue;
    const { i, x, z, d } = k;
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || shells.has(i)) continue;
    if (!isFiniteNumber(x) || !isFiniteNumber(z) || !isFiniteNumber(d)) continue;
    shells.set(i, describeShell({ i, x, z, d, dibuka: k.dibuka === true, unreachable: k.unreachable === true }));
  }
  if (!shells.size) return null;
  return {
    hari: isHari(hari) ? hari : null,
    shells: [...shells.values()],
    pearlShellIndex: typeof pearlShellIndex === "number" ? pearlShellIndex : null
  };
}

export interface TickPosition {
  x: number;
  z: number;
  kedalaman: number;
  arah: number;
  yaw: number;
  source: string;
}

export interface FishSpawn {
  nama: string;
  jenis: string;
  jualMilli: number;
  sisa: number;
  total: number;
}

export interface TangkapanUpdate {
  hariIni?: number;
  perHari?: number;
  tasCount?: number;
  tasMaks?: number;
  spawns: FishSpawn[];
}

export interface TickDetail {
  position: TickPosition | null;
  tangkapan: TangkapanUpdate | null;
  liveAction: string | null;
}

function parseFishSpawn(value: unknown): FishSpawn | null {
  if (!isRecord(value)) return null;
  return {
    nama: textOf(value.nama),
    jenis: typeof value.jenis === "string" ? value.jenis : "",
    jualMilli: Number(value.jualMilli),
    sisa: isFiniteNumber(value.sisa) ? value.sisa : 0,
    total: isFiniteNumber(value.total) ? value.total : 0
  };
}

/** Detail `ks_diving_tick`: posisi pemain, tangkapan ikan, dan teks aksi live. */
export function parseTickDetail(detail: unknown): TickDetail {
  const out: TickDetail = { position: null, tangkapan: null, liveAction: null };
  if (!isRecord(detail)) return out;
  if (isFiniteNumber(detail.x) && isFiniteNumber(detail.z)) {
    const arah = isFiniteNumber(detail.arah) ? detail.arah : 0;
    out.position = {
      x: detail.x,
      z: detail.z,
      kedalaman: isFiniteNumber(detail.kedalaman) ? detail.kedalaman : 0,
      arah,
      yaw: isFiniteNumber(detail.yaw) ? detail.yaw : arah,
      source: typeof detail.source === "string" && detail.source ? detail.source : "injected"
    };
  }
  const tk = detail.tangkapan;
  if (isRecord(tk)) {
    const update: TangkapanUpdate = { spawns: [] };
    if (typeof tk.hariIni === "number") update.hariIni = tk.hariIni;
    if (typeof tk.perHari === "number") update.perHari = tk.perHari;
    if (typeof tk.tasCount === "number") update.tasCount = tk.tasCount;
    if (typeof tk.tasMaks === "number") update.tasMaks = tk.tasMaks;
    if (Array.isArray(tk.spawns)) {
      for (const s of tk.spawns as unknown[]) {
        const spawn = parseFishSpawn(s);
        if (spawn) update.spawns.push(spawn);
      }
    }
    out.tangkapan = update;
  }
  if (typeof detail.liveAction === "string") out.liveAction = detail.liveAction;
  return out;
}

export interface ShellOpenedEvent {
  kerang: ShellRef | null;
  autoChain: boolean;
  ok: boolean;
}

/** Detail `ks_shell_opened_auto`. */
export function parseShellOpened(detail: unknown): ShellOpenedEvent | null {
  if (!isRecord(detail)) return null;
  return { kerang: parseShellRef(detail.kerang), autoChain: Boolean(detail.autoChain), ok: detail.ok !== false };
}

export interface AutopilotStatus {
  active: boolean;
  target: ShellRef | null;
  reason: string;
  /** null = ikuti checkbox HUD. */
  autoChain: boolean | null;
}

/** Detail `ks_autopilot_status`. */
export function parseAutopilotStatus(detail: unknown): AutopilotStatus | null {
  if (!isRecord(detail)) return null;
  return {
    active: Boolean(detail.active),
    target: parseShellRef(detail.target),
    reason: String(detail.reason),
    autoChain: typeof detail.autoChain === "boolean" ? detail.autoChain : null
  };
}

const STOP_REASONS = new Map<string, string>([
  ["no_progress", "can't be reached"],
  ["open_failed", "couldn't be opened"],
  ["unreachable", "has no open button"],
  ["manual_skip", "skipped"],
  ["layout_changed", "Kerang map changed"],
  ["locked", "controls locked by the game"],
  ["user_input", "Esc pressed"],
  ["manual_stop", "stopped manually"],
  ["fish_done", "fish hunt finished"]
]);

/**
 * Teks alasan berhenti untuk judul HUD (alasan tak dikenal ditampilkan apa adanya). Dipakai sebagai
 * predikat "Kerang #5 can't be reached" dan dalam "Stopped: …".
 */
export const stopReasonText = (reason: string): string => STOP_REASONS.get(reason) || reason;

/** Alasan berhenti yang membuat kerang dilewati untuk hari ini. */
export const isDailySkipReason = (reason: string): boolean =>
  reason === "no_progress" || reason === "unreachable" || reason === "manual_skip";

export type AvoidMode = "none" | "avoid" | "blocked" | "recover" | "manual";

/** Detail `ks_autopilot_avoid`: mode anti-nyangkut, atau "manual" saat pemain mengambil alih kemudi. */
export function parseAvoidMode(detail: unknown): AvoidMode {
  const mode = isRecord(detail) ? detail.mode : undefined;
  return mode === "avoid" || mode === "blocked" || mode === "recover" || mode === "manual" ? mode : "none";
}

export interface SharkState {
  mode: "clear" | "flee" | "hide";
  dist: number | null;
  depth: number | null;
}

/** Detail `ks_autopilot_shark`. */
export function parseSharkState(detail: unknown): SharkState {
  const d = isRecord(detail) ? detail : {};
  return {
    mode: d.mode === "flee" || d.mode === "hide" ? d.mode : "clear",
    dist: isFiniteNumber(d.dist) ? d.dist : null,
    depth: isFiniteNumber(d.depth) ? d.depth : null
  };
}

/** Judul peringatan hiu untuk kompas, atau null bila aman. */
export function sharkBanner(s: SharkState): { text: string; tone: "fail" | "warn" } | null {
  const dist = s.dist !== null ? ` · shark ${Math.round(s.dist)} m away` : "";
  if (s.mode === "flee") {
    return { text: `Shark! Swimming up${dist}${s.depth !== null ? ` · depth ${Math.round(s.depth)} m` : ""}`, tone: "fail" };
  }
  if (s.mode === "hide") return { text: `Safe zone: waiting for the shark to leave${dist}`, tone: "warn" };
  return null;
}

export interface TrackerPearl {
  langka: boolean;
  username: string;
  shellIndex: string;
  jamWib: string;
}

export interface TrackerOpening {
  isi: string;
  langka: boolean;
  username: string;
  shellIndex: string;
  jamWib: string;
}

export interface TrackerStats {
  totalOpened: number;
  langkaFound: number;
  biasaFound: number;
  pearlsFound: TrackerPearl[];
  recentOpenings: TrackerOpening[];
}

const countOf = (value: unknown): number => (isFiniteNumber(value) ? value : 0);

function parseTrackerEntry(value: unknown): TrackerOpening | null {
  if (!isRecord(value)) return null;
  return {
    isi: textOf(value.isi),
    langka: Boolean(value.langka),
    username: textOf(value.username),
    shellIndex: String(value.shellIndex),
    jamWib: textOf(value.jamWib)
  };
}

function parseTrackerList(value: unknown): TrackerOpening[] {
  if (!Array.isArray(value)) return [];
  const out: TrackerOpening[] = [];
  for (const entry of value as unknown[]) {
    const parsed = parseTrackerEntry(entry);
    if (parsed) out.push(parsed);
  }
  return out;
}

/** Statistik tracker dari backend (lewat service worker); null bila bukan objek. */
export function parseTrackerStats(value: unknown): TrackerStats | null {
  if (!isRecord(value)) return null;
  return {
    totalOpened: countOf(value.totalOpened),
    langkaFound: countOf(value.langkaFound),
    biasaFound: countOf(value.biasaFound),
    pearlsFound: parseTrackerList(value.pearlsFound).map(({ langka, username, shellIndex, jamWib }) => ({ langka, username, shellIndex, jamWib })),
    recentOpenings: parseTrackerList(value.recentOpenings)
  };
}

/** Respons `ks_diving_track_open`: statistik terbaru bila ada. */
export function parseTrackOpenResponse(value: unknown): TrackerStats | null {
  return isRecord(value) ? parseTrackerStats(value.stats) : null;
}

/**
 * Respons `/api/diving` game. `nama` adalah nama tempat ("Diving Laut Seberang"), bukan pemain;
 * nama pemain diambil dari `/api/game/me` (`parseGameMeNickname`).
 */
export function parseDivingApi(value: unknown): { nama: string | null; mutiara: Record<string, unknown> | null; serverTimeMs: number | null } {
  if (!isRecord(value)) return { nama: null, mutiara: null, serverTimeMs: null };
  const nama = typeof value.nama === "string" && value.nama.trim() ? value.nama.trim() : null;
  const raw = value.serverTime;
  const parsed = typeof raw === "number" ? raw : typeof raw === "string" ? Date.parse(raw) : NaN;
  return { nama, mutiara: isRecord(value.mutiara) ? value.mutiara : null, serverTimeMs: Number.isFinite(parsed) ? parsed : null };
}

/** Nickname pemain dari `GET /api/game/me` (`profile.nickname`); null bila tidak ada. */
export function parseGameMeNickname(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.profile)) return null;
  const nick = value.profile.nickname;
  return typeof nick === "string" && nick.trim() ? nick.trim().slice(0, 64) : null;
}

/** Penemu mutiara unik per kerang (satu kerang = maksimal satu mutiara), urut waktu. */
export function uniquePearlFinds(pearls: readonly TrackerPearl[]): TrackerPearl[] {
  const seen = new Set<string>();
  const out: TrackerPearl[] = [];
  for (const p of pearls) {
    if (seen.has(p.shellIndex)) continue;
    seen.add(p.shellIndex);
    out.push(p);
  }
  return out;
}

export interface PotensiStats {
  langkaTotal: number;
  biasaTotal: number;
  langkaAvailable: number;
  biasaAvailable: number;
  totalOpened: number;
  totalSkipped: number;
  totalAvailable: number;
  totalPotensi: number;
  availablePotensi: number;
}

export interface ShellStatus<T> {
  isOpened(k: T): boolean;
  isSkipped(k: T): boolean;
  isAvailable(k: T): boolean;
}

export function potensiStats<T extends { kategori: string }>(shells: readonly T[], status: ShellStatus<T>): PotensiStats {
  let langkaTotal = 0, biasaTotal = 0, langkaAvailable = 0, biasaAvailable = 0;
  let totalOpened = 0, totalSkipped = 0, totalAvailable = 0;
  for (const k of shells) {
    const available = status.isAvailable(k);
    if (k.kategori === "langka") {
      langkaTotal++;
      if (available) langkaAvailable++;
    } else if (k.kategori === "biasa") {
      biasaTotal++;
      if (available) biasaAvailable++;
    }
    if (status.isOpened(k)) totalOpened++;
    else if (status.isSkipped(k)) totalSkipped++;
    if (available) totalAvailable++;
  }
  return {
    langkaTotal, biasaTotal, langkaAvailable, biasaAvailable, totalOpened, totalSkipped, totalAvailable,
    totalPotensi: langkaTotal + biasaTotal, availablePotensi: langkaAvailable + biasaAvailable
  };
}

export interface DivePos {
  x: number;
  z: number;
  d: number;
}

const dist3 = (a: DivePos, k: DivePos): number => Math.hypot(k.x - a.x, k.z - a.z, k.d - a.d);

/**
 * Cadangan bila rute terencana kosong: kerang tersedia terdekat sesuai mode. Urutan sort sengaja
 * sama dengan versi lama (termasuk komponen z pembanding kedua memakai `a.z`).
 */
export function nearestFallbackShell<T extends DivePos & { kategori: string }>(mode: RouteMode, remaining: readonly T[], player: DivePos): T | null {
  let candidates: T[] = remaining.slice();
  if (mode === "langka") {
    candidates = remaining.filter((k) => k.kategori === "langka");
  } else if (mode === "prioritas_300") {
    const langka = remaining.filter((k) => k.kategori === "langka");
    candidates = langka.length > 0 ? langka : remaining.filter((k) => k.kategori === "biasa");
  } else if (mode === "potensial") {
    candidates = remaining.filter((k) => k.kategori === "biasa" || k.kategori === "langka");
  }
  if (candidates.length === 0) return null;
  const { x: px, z: pz, d: pd } = player;
  candidates.sort((a, b) => Math.hypot(a.x - px, a.z - pz, a.d - pd) - Math.hypot(b.x - px, a.z - pz, b.d - pd));
  return candidates[0] ?? null;
}

/** Kandidat rantai acak: utama (sesuai mode) dan kerang dangkal sela. */
export function chainCandidates<T extends { kategori: string }>(mode: RouteMode, shells: readonly T[], open: (k: T) => boolean): { primary: T[]; shallow: T[] } {
  const avail = shells.filter(open);
  const shallow = mode === "all" ? [] : avail.filter((k) => k.kategori === "kosong");
  if (mode === "langka") return { primary: avail.filter((k) => k.kategori === "langka"), shallow };
  if (mode === "prioritas_300") {
    const langka = avail.filter((k) => k.kategori === "langka");
    return { primary: langka.length > 0 ? langka : avail.filter((k) => k.kategori === "biasa"), shallow };
  }
  if (mode === "potensial") return { primary: avail.filter((k) => k.kategori === "biasa" || k.kategori === "langka"), shallow };
  return { primary: avail, shallow };
}

/** Kerang yang tampil di daftar tab Kerang untuk mode rute. */
export function matchesListFilter(mode: RouteMode, kategori: string): boolean {
  if (mode === "langka") return kategori === "langka";
  if (mode === "prioritas_300" || mode === "potensial") return kategori === "biasa" || kategori === "langka";
  return true;
}

/** Urutan daftar: tersedia, dilewati, dibuka; lalu peringkat rute; lalu jarak. */
export function compareListOrder<T extends DivePos & { i: number }>(
  a: T, b: T, status: ShellStatus<T>, rankById: ReadonlyMap<number, number>, player: DivePos
): number {
  const stateA = status.isOpened(a) ? 2 : (status.isAvailable(a) ? 0 : 1);
  const stateB = status.isOpened(b) ? 2 : (status.isAvailable(b) ? 0 : 1);
  if (stateA !== stateB) return stateA - stateB;
  const rankA = rankById.get(a.i);
  const rankB = rankById.get(b.i);
  if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
  if (rankA !== undefined) return -1;
  if (rankB !== undefined) return 1;
  return dist3(player, a) - dist3(player, b);
}

/**
 * Arah panah kompas (rumus game): selisih yaw kamera ke arah target dinormalisasi ke [-π, π],
 * rotasi CSS = -selisih (derajat). `dd` positif = target lebih dalam.
 */
export function compassReading(player: { x: number; z: number; kedalaman: number; yaw: number }, target: DivePos): { deg: number; dist3D: number; dd: number } {
  const dx = target.x - player.x;
  const dz = target.z - player.z;
  const dd = target.d - player.kedalaman;
  const dist3D = Math.hypot(Math.hypot(dx, dz), dd);
  let diff = (Math.atan2(dx, dz) - player.yaw) % (2 * Math.PI);
  if (diff > Math.PI) diff -= 2 * Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  return { deg: (-diff * 180) / Math.PI, dist3D, dd };
}

/** Normalisasi sudut (derajat) ke rentang (-180, 180]. */
function wrapDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Sudut panah kompas yang dihaluskan per frame. Posisi/yaw pemain datang dari tick 20 Hz sedangkan
 * panah digambar tiap frame, jadi tanpa penghalusan panah melompat tiap 50 ms (terlihat patah-patah).
 * Mengejar `target` lewat jalur terpendek dengan konstanta waktu `tauMs`; jeda frame panjang
 * (tab kembali aktif) atau `prev` belum ada langsung lompat ke target.
 */
export function smoothAngleDeg(prev: number | null, target: number, dtMs: number, tauMs = 70): number {
  if (!Number.isFinite(target)) return prev ?? 0;
  if (prev === null || !Number.isFinite(prev) || !(dtMs > 0) || dtMs > 250 || !(tauMs > 0)) return wrapDeg(target);
  const diff = wrapDeg(target - prev);
  if (Math.abs(diff) < 0.05) return wrapDeg(target);
  return wrapDeg(prev + diff * (1 - Math.exp(-dtMs / tauMs)));
}

/** Sampel kecepatan renang: rata-rata bergerak dari tick yang berjarak 250–2000 ms. */
export function nextSwimSpeed(
  prev: { x: number; z: number; d: number; t: number } | null,
  cur: { x: number; z: number; d: number; t: number },
  measured: number | null
): number | null {
  if (!prev) return measured;
  const gap = cur.t - prev.t;
  if (gap < 250 || gap > 2000) return measured;
  const inst = Math.hypot(cur.x - prev.x, cur.z - prev.z, cur.d - prev.d) / (gap / 1000);
  if (!(inst > 0.4 && inst < 18)) return measured;
  return measured == null ? inst : measured * 0.75 + inst * 0.25;
}

/** Teks log diagnostik dari `ks_diving_dump_result` (string saja). */
export function parseDumpText(detail: unknown): string {
  return isRecord(detail) && typeof detail.text === "string" ? detail.text : "";
}
