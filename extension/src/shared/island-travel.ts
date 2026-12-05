// KampungSebelah - perjalanan antar pulau (kapal/pesawat) menuju halaman aktivitas di pulau lain (Hutan Buru,
// Diving). Dipakai pemberitahuan workspace Berburu dan Diving: cek dulu apakah akun sudah di desa tujuan (server);
// bila sudah, langsung buka halaman tanpa tiket. Bila belum, tawarkan tiket; setelah pengguna menyetujui (klik),
// beli tiket lewat API game, tunggu tiba (server), lalu buka halaman. Tidak ada aksi tanpa klik pengguna.
//
// Bukti (statis, lihat docs/http-endpoints.md): `POST /api/kapal` / `POST /api/pesawat` `{from, to, rid}`
// (id halte, rid = UUID acak); GET yang sama mengembalikan `tarif` (koin) dan `kades`. Kapal: Dermaga Pantai
// Sebelah `pantai` <-> pelabuhan `pulau-seberang`; pesawat: Bandara Kampung Sebelah `sebelah` <-> bandara
// `pulau-seberang`. Keduanya ±30 detik di layar.
//
// Tetap di Pulau Seberang (statis, snapshot `.local/all-chunks-20261204/`, 5 Des 2026): tombol "Pulang" aktivitas
// hanya membuka `/kampung`. Peta memulihkan tempat pemain dari `localStorage["ks-here"]`
// (`{plot: me.home.plotId, t: {door, place, ...}, until}`); tanpa kunci itu peta memakai rumah lalu
// `POST /api/posisi {rumah: true}`, jadi pemain langsung pulang. Tiket game sendiri menulis `ks-here` = halte tiba;
// tiket dari extension tidak. Opsi "Stay" menulis penanda yang sama (Pelabuhan Pulau Seberang) saat tiba.
import { escapeHtml } from "./html.ts";
import { icon } from "./icons/icon.ts";
import type { Lifecycle } from "./lifecycle.ts";

export type TravelMode = "kapal" | "pesawat";
export type Desa = "kampung-sebelah" | "pulau-seberang";

/** Tujuan perjalanan: halaman aktivitas di sebuah desa, dengan endpoint yang melaporkan "sudah di sana". */
export interface TravelDestination {
  readonly id: string;
  /** Nama tampil (nama game dipertahankan). */
  readonly nama: string;
  readonly desa: Desa;
  /** Halaman game yang dibuka setelah tiba (path same-origin). */
  readonly path: string;
  /** GET yang melaporkan lokasi akun untuk tujuan ini. */
  readonly statusPath: string;
  /** true = sudah di desa tujuan; false = di pulau lain; null = tidak dilaporkan (galat, jangan tawarkan tiket). */
  isHere(data: unknown): boolean | null;
}

/** Tarif bawaan (config game) bila GET transportasi gagal. */
export const DEFAULT_TARIF: Readonly<Record<TravelMode, number>> = { kapal: 2, pesawat: 5 };
/** Lama perjalanan di layar game (detik). */
export const TRAVEL_SECONDS = 30;

const MAINLAND_STOP: Readonly<Record<TravelMode, string>> = { kapal: "pantai", pesawat: "sebelah" };

/** Halte asal & tujuan untuk menuju `toDesa` (pemain sedang di desa lain). */
export function travelRoute(mode: TravelMode, toDesa: Desa): { from: string; to: string } {
  return toDesa === "pulau-seberang"
    ? { from: MAINLAND_STOP[mode], to: "pulau-seberang" }
    : { from: "pulau-seberang", to: MAINLAND_STOP[mode] };
}

export const travelPath = (mode: TravelMode): string => (mode === "kapal" ? "/api/kapal" : "/api/pesawat");

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

/** Tarif dari GET /api/kapal|pesawat (`tarif` koin; Kades bisa 0), atau tarif bawaan. */
export function parseTarif(data: unknown, mode: TravelMode): number {
  const t = isRecord(data) && typeof data.tarif === "number" && Number.isFinite(data.tarif) && data.tarif >= 0 ? data.tarif : null;
  return t ?? DEFAULT_TARIF[mode];
}

/** Boolean eksplisit dari respons status (data server tidak tepercaya). */
export function boolField(data: unknown, key: string): boolean | null {
  return isRecord(data) && typeof data[key] === "boolean" ? data[key] : null;
}

/** Halte kapal Pulau Seberang (config peta-terpisah `pelabuhan`); bandara pulau dihitung runtime oleh game. */
export const ISLAND_HARBOUR = { x: 1120, y: 122 } as const;
/** Lama penanda "di sini" (sama dengan `ks-walk-last` game, 6 jam): cukup untuk satu sesi aktivitas. */
export const STAY_MARKER_MS = 6 * 60 * 60 * 1000;
export const STAY_MARKER_KEY = "ks-here";
/** Preferensi extension (chrome.storage.local): true = tetap di Pulau Seberang setelah aktivitas. */
export const STAY_STORAGE_KEY = "ks_island_stay";

/** Isi `ks-here` yang meniru target halte tiba game (`pelabuhan:pulau-seberang`). */
export function buildStayMarker(homePlotId: PlotId, nowMs: number): Record<string, unknown> {
  const place = "pelabuhan:pulau-seberang";
  const { x, y } = ISLAND_HARBOUR;
  return {
    plot: homePlotId,
    t: {
      place,
      group: "jalan",
      icon: "⚓", // ui-text-allow: data game (ikon halte kapal), bukan teks UI extension
      title: "Pelabuhan Pulau Seberang", // ui-text-allow: data game (nama halte), bukan teks UI extension
      sub: "Pelabuhan kapal", // ui-text-allow: data game (jenis halte), bukan teks UI extension
      words: "pelabuhan pulau seberang", // ui-text-allow: kata cari game, bukan teks UI extension
      x,
      y,
      door: { x, y },
      open: { kind: "jalan", id: place }
    },
    until: nowMs + STAY_MARKER_MS
  };
}

/** Kotak Pulau Seberang di peta terpisah (config peta-terpisah `pulau: {x: 1000, y: 0, w: 262, h: 123}`). */
const ISLAND_BOX = { x0: 1000, x1: 1262, y0: 0, y1: 123 } as const;

export type PlotId = string | number;

/**
 * true = penanda `ks-here` tersimpan masih dipakai game untuk akun ini (plot sama, `until` belum lewat) dan pintunya
 * di Pulau Seberang: jangan ditimpa. Penanda basi, akun lain, atau di desa lain ditimpa.
 */
export function validIslandMarker(raw: string | null, plot: PlotId, nowMs: number): boolean {
  try {
    const m = JSON.parse(raw ?? "null") as { plot?: unknown; until?: unknown; t?: { door?: { x?: unknown; y?: unknown } } } | null;
    const door = m?.t?.door;
    return m?.plot === plot && typeof m.until === "number" && m.until > nowMs &&
      typeof door?.x === "number" && typeof door.y === "number" &&
      door.x >= ISLAND_BOX.x0 && door.x <= ISLAND_BOX.x1 && door.y >= ISLAND_BOX.y0 && door.y <= ISLAND_BOX.y1;
  } catch {
    return false;
  }
}

/** `home.plotId` dari GET /api/game/me (tipe dipertahankan: game membandingkan ketat); null bila tidak ada rumah. */
export function homePlotId(me: unknown): PlotId | null {
  const id = isRecord(me) && isRecord(me.home) ? me.home.plotId : null;
  return (typeof id === "string" && id) || (typeof id === "number" && Number.isFinite(id)) ? id : null;
}

/** Teks perjalanan (English; nama tujuan/desa = nama game). */
export const TRAVEL_TEXT = {
  checking: (place: string): string => `Checking where you are for ${place}…`,
  // ui-text-allow: nama desa game
  islandOf: (desa: Desa): string => (desa === "pulau-seberang" ? "Pulau Seberang" : "Kampung Sebelah"),
  offer: (dest: string, place: string): string => `${dest} is in ${place}. Travel there now? The ticket is paid from your koin.`,
  boat: (koin: number): string => `Boat · ${koin} koin`,
  plane: (koin: number): string => `Plane · ${koin} koin`,
  cancel: "Cancel",
  travelling: (mode: TravelMode, place: string, dest: string): string =>
    `${mode === "pesawat" ? "Flying" : "Sailing"} to ${place}… about ${TRAVEL_SECONDS}s. ${dest} opens when you arrive.`,
  arrived: (dest: string): string => `Arrived. Opening ${dest}…`,
  slow: (dest: string): string => `Still travelling. Open ${dest} from the map when you arrive.`,
  failed: (msg: string): string => `Couldn't travel. ${msg}`,
  checkFailed: "Couldn't check where you are. Try again.",
  stay: "Stay on Pulau Seberang",
  stayDesc: "When you leave the activity, you stay at the island harbour instead of going home."
} as const;

export interface TravelDeps {
  get(path: string): Promise<unknown>;
  post(path: string, body: Record<string, unknown>): Promise<unknown>;
  navigate(path: string): void;
  uuid(): string;
  sleep(ms: number): Promise<void>;
  /** false = tampilan sudah dilepas: hentikan polling (perjalanan tetap berjalan di server). */
  alive?(): boolean;
  /** Dipanggil setelah tiba lewat tiket dari alur ini, tepat sebelum membuka halaman (mis. tulis penanda "Stay"). */
  arrived?(dest: TravelDestination): Promise<void> | void;
}

export type TravelState =
  | { kind: "idle" }
  | { kind: "checking"; dest: TravelDestination }
  | { kind: "offer"; dest: TravelDestination; tarif: Record<TravelMode, number> }
  | { kind: "travelling"; dest: TravelDestination; mode: TravelMode }
  | { kind: "arrived"; dest: TravelDestination }
  | { kind: "slow"; dest: TravelDestination }
  | { kind: "error"; dest: TravelDestination | null; message: string };

/** Pesan galat dari server (`{error: {message}}` / `{error: "..."}`) atau Error. */
export function errorMessage(err: unknown): string {
  const data = (err as { data?: unknown } | null)?.data;
  const e = data && typeof data === "object" ? (data as Record<string, unknown>).error : undefined;
  const inner = e && typeof e === "object" ? (e as Record<string, unknown>).message : undefined;
  const msg = typeof e === "string" ? e : typeof inner === "string" ? inner : err instanceof Error ? err.message : "";
  return msg.slice(0, 200) || "Try again.";
}

/** Penolakan pasti dari server: HTTP 4xx (atau respons berisi data tanpa status, dari deps tes). */
function rejected(err: unknown): boolean {
  const e = err as { data?: unknown; status?: unknown } | null;
  if (typeof e?.status === "number") return e.status >= 400 && e.status < 500;
  return e?.data != null;
}

/**
 * Satu pembelian tiket per halaman: tampilan workspace bisa dipasang ulang (controller baru) dan Berburu/Diving
 * berbagi pulau, jadi kuncinya di tingkat modul, bukan per controller. Dilepas saat perjalanan selesai/gagal.
 */
let travelInFlight = false;

/**
 * Perjalanan yang tiketnya sudah dibeli (atau mungkin terbeli: POST tanpa respons) di halaman ini, per desa
 * tujuan. Bertahan saat tampilan dipasang ulang, supaya tampilan baru melanjutkan menunggu alih-alih menawarkan
 * tiket kedua ke pulau yang sama.
 */
let activeTrip: { dest: string; desa: Desa; mode: TravelMode; until: number } | null = null;

/** Untuk tes: lupakan perjalanan modul. */
export function resetTravelForTests(): void {
  travelInFlight = false;
  activeTrip = null;
}

/**
 * Alur pilih tujuan → (tawaran tiket) → beli tiket → tunggu tiba → buka halaman. `onState` dipanggil di tiap
 * perubahan. Satu alur sekaligus; aksi dari klik pengguna saja.
 */
export function createIslandTravel(
  destinations: readonly TravelDestination[],
  deps: TravelDeps,
  onState: (s: TravelState) => void,
  opts: { pollMs: number; maxWaitMs: number; now?: () => number } = { pollMs: 3000, maxWaitMs: 90000 }
) {
  const now = opts.now ?? Date.now;
  let state: TravelState = { kind: "idle" };
  const alive = (): boolean => deps.alive?.() ?? true;
  const set = (s: TravelState): void => { if (alive()) { state = s; onState(s); } };
  const busy = (): boolean => state.kind === "checking" || state.kind === "travelling";
  const tripTo = (dest: TravelDestination): typeof activeTrip =>
    activeTrip && activeTrip.desa === dest.desa && activeTrip.until > now() ? activeTrip : null;

  /** true = sudah di desa tujuan; false = di pulau lain. Respons tanpa boolean eksplisit = galat. */
  async function isHere(dest: TravelDestination): Promise<boolean> {
    const here = dest.isHere(await deps.get(dest.statusPath));
    if (here === null) throw new Error(TRAVEL_TEXT.checkFailed);
    return here;
  }

  return {
    get state(): TravelState { return state; },
    async choose(id: string): Promise<void> {
      const dest = destinations.find((d) => d.id === id);
      if (!dest || busy()) return;
      // Tiket ke pulau ini sudah dibeli: lanjut menunggu, jangan tawarkan tiket lagi.
      const trip = tripTo(dest);
      if (trip) return waitArrival(dest, trip.mode);
      set({ kind: "checking", dest });
      try {
        const here = await isHere(dest);
        if (!alive()) return;
        if (here) {
          deps.navigate(dest.path);
          return;
        }
        const [kapal, pesawat] = await Promise.all([
          deps.get(travelPath("kapal")).catch(() => null),
          deps.get(travelPath("pesawat")).catch(() => null)
        ]);
        set({ kind: "offer", dest, tarif: { kapal: parseTarif(kapal, "kapal"), pesawat: parseTarif(pesawat, "pesawat") } });
      } catch (err) {
        set({ kind: "error", dest, message: errorMessage(err) });
      }
    },
    async accept(mode: TravelMode): Promise<void> {
      if (state.kind !== "offer" || travelInFlight) return;
      const dest = state.dest;
      travelInFlight = true;
      try {
        const trip = tripTo(dest);
        if (trip) await waitArrival(dest, trip.mode);
        else await travelTo(dest, mode);
      } finally {
        travelInFlight = false;
      }
    },
    /** Tampilan baru di halaman yang sama: lanjutkan menunggu perjalanan yang sudah dibayar (hanya GET). */
    resume(): void {
      if (!activeTrip || activeTrip.until <= now() || busy()) return;
      const trip = activeTrip;
      const dest = destinations.find((d) => d.id === trip.dest) ?? destinations.find((d) => d.desa === trip.desa);
      if (dest) void this.choose(dest.id);
    },
    cancel(): void {
      if (state.kind === "offer" || state.kind === "error") set({ kind: "idle" });
    }
  };

  async function travelTo(dest: TravelDestination, mode: TravelMode): Promise<void> {
    set({ kind: "travelling", dest, mode });
    // Tawaran bisa basi (mis. tiba lewat tiket aktivitas lain): cek lokasi lagi tepat sebelum membeli.
    try {
      if (await isHere(dest)) {
        set({ kind: "arrived", dest });
        if (alive()) deps.navigate(dest.path);
        return;
      }
    } catch (err) {
      set({ kind: "error", dest, message: errorMessage(err) });
      return;
    }
    if (!alive()) return;
    // Dikunci sebelum POST: bila respons hilang, tiket mungkin sudah terbeli, jadi jangan tawarkan lagi.
    activeTrip = { dest: dest.id, desa: dest.desa, mode, until: now() + opts.maxWaitMs + 30000 };
    try {
      await deps.post(travelPath(mode), { ...travelRoute(mode, dest.desa), rid: deps.uuid() });
    } catch (err) {
      // Ditolak server (4xx) = tidak terbeli: kunci dilepas. 5xx/galat jaringan = status tidak pasti, tetap dikunci.
      if (rejected(err)) activeTrip = null;
      set({ kind: "error", dest, message: TRAVEL_TEXT.failed(errorMessage(err)) });
      return;
    }
    await waitArrival(dest, mode);
  }

  /** Tiba ditentukan server: cek berkala, buka halaman segera setelah server menganggap kita sudah di sana. */
  async function waitArrival(dest: TravelDestination, mode: TravelMode): Promise<void> {
    if (state.kind !== "travelling") set({ kind: "travelling", dest, mode });
    for (let waited = 0; waited <= opts.maxWaitMs && alive(); waited += opts.pollMs) {
      try {
        if (await isHere(dest)) {
          activeTrip = null;
          set({ kind: "arrived", dest });
          if (!alive()) return;
          try { await deps.arrived?.(dest); } catch { /* penanda opsional: tetap buka halaman */ }
          if (alive()) deps.navigate(dest.path);
          return;
        }
      } catch { /* coba lagi */ }
      await deps.sleep(opts.pollMs);
    }
    set({ kind: "slow", dest });
  }
}

export interface TravelNoticeOptions {
  destinations: readonly TravelDestination[];
  /** Judul di atas tombol tujuan (mis. "Choose a hunting forest"); kosong = tanpa judul. */
  heading?: string;
  /** Label tombol per tujuan; bawaan = nama tujuan. */
  label?(dest: TravelDestination): string;
}

/** Opsi "Stay" ditampilkan saat menawarkan / dalam perjalanan ke Pulau Seberang (bisa diubah sampai tiba). */
function stayHtml(s: TravelState, stay: boolean): string {
  if ((s.kind !== "offer" && s.kind !== "travelling") || s.dest.desa !== "pulau-seberang") return "";
  return `<label class="kp-row"><span class="kp-row__text"><span class="kp-t-label">${escapeHtml(TRAVEL_TEXT.stay)}</span><span class="kp-t-desc">${escapeHtml(TRAVEL_TEXT.stayDesc)}</span></span><input type="checkbox" role="switch" class="kp-switch" data-travel-stay${stay ? " checked" : ""}></label>`;
}

function stateHtml(s: TravelState, o: TravelNoticeOptions, stay = false): string {
  const btn = (attrs: string, ic: Parameters<typeof icon>[0], label: string, disabled = false): string =>
    `<button type="button" class="kp-btn kp-btn--sm" ${attrs}${disabled ? " disabled" : ""}>${icon(ic, { size: "sm" })}${escapeHtml(label)}</button>`;
  const locked = s.kind === "checking" || s.kind === "travelling" || s.kind === "arrived";
  const dests = o.destinations
    .map((d) => btn(`data-dest="${escapeHtml(d.id)}"${s.kind === "checking" && s.dest.id === d.id ? ' aria-busy="true"' : ""}`, "location", o.label?.(d) ?? d.nama, locked))
    .join("");
  let body = "";
  if (s.kind === "checking") body = TRAVEL_TEXT.checking(s.dest.nama);
  else if (s.kind === "travelling") body = TRAVEL_TEXT.travelling(s.mode, TRAVEL_TEXT.islandOf(s.dest.desa), s.dest.nama);
  else if (s.kind === "arrived") body = TRAVEL_TEXT.arrived(s.dest.nama);
  else if (s.kind === "slow") body = TRAVEL_TEXT.slow(s.dest.nama);
  else if (s.kind === "error") body = s.message;
  let offer = "";
  if (s.kind === "offer") {
    body = TRAVEL_TEXT.offer(s.dest.nama, TRAVEL_TEXT.islandOf(s.dest.desa));
    offer = `<div class="ks-hud__inline ks-ws-notice-actions">${btn('data-travel="kapal"', "boat", TRAVEL_TEXT.boat(s.tarif.kapal))}${btn('data-travel="pesawat"', "route", TRAVEL_TEXT.plane(s.tarif.pesawat))}${btn("data-travel-cancel", "close", TRAVEL_TEXT.cancel)}</div>`;
  }
  const tone = s.kind === "error" ? " ks-hud__tone-warn" : "";
  const heading = o.heading ? `<div class="ks-hud__small ks-hud__tone-muted">${escapeHtml(o.heading)}</div>` : "";
  const groupLabel = escapeHtml(o.heading ?? o.destinations.map((d) => d.nama).join(", "));
  const status = `<div class="ks-hud__small${tone}" role="status" aria-live="polite"${s.kind === "travelling" ? ' aria-busy="true"' : ""}>${escapeHtml(body)}</div>`;
  return `${heading}
    <div class="ks-hud__inline ks-ws-notice-actions" role="group" aria-label="${groupLabel}">${dests}</div>
    ${status}${offer}${stayHtml(s, stay)}`;
}

interface StayStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const stayStorage = (): StayStorage | null =>
  (globalThis as { chrome?: { storage?: { local?: StayStorage } } }).chrome?.storage?.local ?? null;

/** Tulis penanda "Stay" di localStorage halaman game (dibaca peta `/kampung` saat Pulang). */
async function writeStayMarker(get: (path: string) => Promise<unknown>): Promise<void> {
  const plot = homePlotId(await get("/api/game/me"));
  if (plot === null || validIslandMarker(localStorage.getItem(STAY_MARKER_KEY), plot, Date.now())) return;
  localStorage.setItem(STAY_MARKER_KEY, JSON.stringify(buildStayMarker(plot, Date.now())));
}

async function sameOriginJson(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { data, status: res.status });
  return data;
}

/** Pasang pemberitahuan perjalanan di `container` (workspace, di luar halaman aktivitas). */
export function mountTravelNotice(container: HTMLElement, life: Lifecycle, o: TravelNoticeOptions): void {
  let stay = false;
  const render = (): void => { if (!life.disposed) container.innerHTML = stateHtml(travel.state, o, stay); };
  const travel = createIslandTravel(o.destinations, {
    get: (path) => sameOriginJson(path),
    post: (path, body) => sameOriginJson(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    navigate: (path) => { if (!life.disposed) location.assign(`${location.origin}${path}`); },
    uuid: () => crypto.randomUUID(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    alive: () => !life.disposed,
    arrived: (dest) => (stay && dest.desa === "pulau-seberang" ? writeStayMarker((path) => sameOriginJson(path)) : undefined)
  }, render);
  render();
  travel.resume();
  void stayStorage()?.get(STAY_STORAGE_KEY).then((v) => {
    stay = v[STAY_STORAGE_KEY] === true;
    render();
  }, () => {});
  life.listen<Event>(container, "change", (e) => {
    const el = e.target as HTMLInputElement | null;
    if (!e.isTrusted || !el?.matches?.("[data-travel-stay]")) return;
    stay = el.checked;
    void stayStorage()?.set({ [STAY_STORAGE_KEY]: stay }).catch(() => {});
  });
  life.listen<MouseEvent>(container, "click", (e) => {
    // Hanya klik pengguna asli: halaman game berbagi DOM dan bisa mengirim event sintetis.
    if (!e.isTrusted) return;
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-dest], [data-travel], [data-travel-cancel]");
    if (!el || !container.contains(el) || (el as HTMLButtonElement).disabled) return;
    if (el.dataset.dest) void travel.choose(el.dataset.dest);
    else if (el.dataset.travel === "kapal" || el.dataset.travel === "pesawat") void travel.accept(el.dataset.travel);
    else travel.cancel();
  });
}
