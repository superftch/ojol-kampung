// Inventory Tas ikan & Kulkas rumah (GET/POST /api/rumah/kulkas, POST /api/pancing habiskan,
// GET /api/daily, POST /api/daily/sell). createKulkasStore() memiliki state inventory dan aksi
// jual/makan/pindah/ambil; I/O (fetch, jam, render, sinkron profil) disuntikkan sehingga modul
// ini tanpa DOM/chrome dan bisa diuji lewat import. Endpoint & payload sama dengan sebelum dipisah.
import { formatKoinDelta } from "../../shared/format.ts";
import type { Tone } from "../../shared/hud-shell.ts";

export interface TasFish {
  lemparId?: unknown;
  nama?: string;
  gram?: unknown;
  hargaMilli?: unknown;
}

export interface KulkasItem {
  bahan: string;
  qty: number;
  basi?: boolean;
  sisaHari?: number;
}

/** Urutan daftar Tas di panel Ikan. */
export type TasSort = "price" | "newest";

/** Batas qty per POST kulkas bila server tidak mengirim `masukMaks` (klien game: `masukMaks ?? 20`). */
export const KULKAS_DEFAULT_MAX_PER_REQUEST = 20;

export interface BagItem {
  item: string;
  qty: number;
  sellMilli?: number;
}

/** Bagian pancingProfile yang dibaca/diubah aksi tas. */
export interface TasProfile {
  tasIkan: number;
  tasMaks: number;
  jualHariIni: number;
  jualMaks: number;
  tasIsi?: TasFish[];
}

export interface KulkasState {
  loaded: boolean;
  loading: boolean;
  error: string | null;
  dailyLoaded: boolean;
  dailyLoading: boolean;
  dailyError: string | null;
  hasDailyIkanLaut: boolean;
  ikanLaut: TasFish[];
  lastDailySync: number;
  kulkas: unknown;
  awetHari: number;
  /** Qty maksimum per aksi masuk/ambil kulkas (`masukMaks` server, bawaan 20). */
  masukMaks: number;
  isi: KulkasItem[];
  sumberLaut: number;
  sumberTasIkan: number;
  bagIkan: BagItem | null;
  lastSync: number;
  busy: boolean;
  statusText: string;
  /** Tone baris status aksi (ikon + warna di panel); null = netral. */
  statusTone: Tone | null;
  selectedTasIds: Set<string>;
  selectedKulkasBahans: Set<string>;
  /** Urutan daftar Tas yang dipilih pengguna (sesi ini). */
  tasSort: TasSort;
  /** Server menjawab rumah tanpa kulkas: auto-pindah berhenti sampai diaktifkan ulang. */
  noFridge: boolean;
}

export const createKulkasState = (): KulkasState => ({
  loaded: false,
  loading: false,
  error: null,
  dailyLoaded: false,
  dailyLoading: false,
  dailyError: null,
  hasDailyIkanLaut: false,
  ikanLaut: [],
  lastDailySync: 0,
  kulkas: null,
  awetHari: 7,
  masukMaks: KULKAS_DEFAULT_MAX_PER_REQUEST,
  isi: [],
  sumberLaut: 0,
  sumberTasIkan: 0,
  bagIkan: null,
  lastSync: 0,
  busy: false,
  statusText: "",
  statusTone: null,
  selectedTasIds: new Set(),
  selectedKulkasBahans: new Set(),
  tasSort: "price",
  noFridge: false
});

const SYNC_TTL_MS = 15000;
const NO_FRIDGE_MESSAGE = "No Kulkas at home yet. Place one via Tata Rumah.";
const BATCH_GAP_MS = 260;

export function extractApiError(body: unknown, status: number): string {
  return serverMessage(body) || `HTTP ${status}`;
}

/** Pesan galat dari server game (konten game, ditampilkan apa adanya), atau "" bila tidak ada. */
export function serverMessage(body: unknown): string {
  const b = body as { error?: { message?: unknown } | unknown; message?: unknown } | null | undefined;
  const nested = b && typeof b.error === "object" && b.error ? (b.error as { message?: unknown }).message : undefined;
  const text = typeof nested === "string" ? nested : typeof b?.error === "string" ? b.error : typeof b?.message === "string" ? b.message : "";
  return text.trim();
}

/** Galat dengan teks dari server; `failMessage` menampilkan teks itu, bukan kode HTTP. */
class ServerError extends Error {
  readonly serverText: string;
  constructor(serverText: string, detail: string) {
    super(detail);
    this.serverText = serverText;
  }
}
const serverError = (body: unknown, status: number): ServerError => new ServerError(serverMessage(body), extractApiError(body, status));

/** ID aksi habiskan (lemparId) sebagai string; "" bila belum ada (tas.isi dari /api/pancing tidak membawanya). */
export function getTasFishId(item: unknown): string {
  if (!item || typeof item !== "object") return "";
  const raw = (item as TasFish).lemparId;
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}

/** Urut harga tertinggi dulu (lalu gram, nama, ID); tidak mengubah input. */
export function sortTasIkanByPriceDesc<T extends TasFish>(items: T[] | null | undefined): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return [...items].sort((a, b) => {
    const priceDiff = (Number(b?.hargaMilli) || 0) - (Number(a?.hargaMilli) || 0);
    if (priceDiff !== 0) return priceDiff;
    const gramDiff = (Number(b?.gram) || 0) - (Number(a?.gram) || 0);
    if (gramDiff !== 0) return gramDiff;
    const nameDiff = String(a?.nama || "").localeCompare(String(b?.nama || ""), "id");
    if (nameDiff !== 0) return nameDiff;
    return getTasFishId(a).localeCompare(getTasFishId(b));
  });
}

/**
 * Urutan tampilan Tas. `items` dalam urutan server; "newest" membalik urutan itu dengan asumsi server
 * menambahkan tangkapan baru di akhir daftar (belum terbukti live, lihat docs/http-endpoints.md).
 */
export function orderTasIkan<T extends TasFish>(items: T[] | null | undefined, sort: TasSort): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return sort === "newest" ? [...items].reverse() : sortTasIkanByPriceDesc(items);
}

/** Pecah qty menjadi potongan ≤ `max` (≥ 1) untuk POST kulkas yang dibatasi server. */
export function chunkQty(qty: number, max: number): number[] {
  const n = Number(qty);
  const total = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const size = Math.max(1, Math.floor(Number(max) || KULKAS_DEFAULT_MAX_PER_REQUEST));
  const out: number[] = [];
  for (let left = total; left > 0; left -= size) out.push(Math.min(size, left));
  return out;
}

export function getCheapestTasFish<T extends TasFish>(items: T[] | null | undefined): T | null {
  const sorted = sortTasIkanByPriceDesc(items);
  return sorted.length > 0 ? sorted[sorted.length - 1]! : null;
}

interface FetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export interface KulkasDeps {
  fetch(url: string, init?: RequestInit): Promise<FetchResponse>;
  profile(): TasProfile;
  now(): number;
  /** Gambar ulang panel Ikan bila sudah dibuat. */
  render(): void;
  fetchPancingData(force: boolean): Promise<unknown> | unknown;
  sleep(ms: number): Promise<void>;
  requestId(): string;
}

/** Pesan UI untuk aksi gagal: detail teknis/server hanya ke console (Diagnostics), bukan ke HUD. */
const failMessage = (e: unknown, message: string): string => {
  console.warn(`[AutoMancing] ${message}`, e);
  // Teks penolakan dari server game ditampilkan apa adanya (CONTENT-GUIDELINES §1.7); kode HTTP tidak.
  if (e instanceof ServerError && e.serverText) return e.serverText;
  if (e instanceof Error && e.message === NO_FRIDGE_MESSAGE) return NO_FRIDGE_MESSAGE;
  return message;
};

export function createKulkasStore(deps: KulkasDeps) {
  const state = createKulkasState();

  const post = (url: string, payload: unknown) => deps.fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  async function readOk(res: FetchResponse): Promise<Record<string, unknown> | null> {
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) throw serverError(body, res.status);
    return body;
  }

  function applyKulkasPayload(data: unknown): void {
    if (!data || typeof data !== "object") return;
    const d = data as { kulkas?: unknown; awetHari?: unknown; isi?: unknown; sumber?: { laut?: unknown; tas?: { ikan?: unknown } } };
    state.kulkas = d.kulkas || null;
    state.awetHari = typeof d.awetHari === "number" ? d.awetHari : 7;
    const maxPer = Number((d as { masukMaks?: unknown }).masukMaks);
    state.masukMaks = Number.isFinite(maxPer) && maxPer >= 1 ? Math.floor(maxPer) : KULKAS_DEFAULT_MAX_PER_REQUEST;
    state.isi = Array.isArray(d.isi) ? (d.isi as KulkasItem[]) : [];
    state.sumberLaut = Number(d.sumber?.laut ?? 0) || 0;
    state.sumberTasIkan = Number(d.sumber?.tas?.ikan ?? 0) || 0;
    state.loaded = true;
    state.error = null;
    state.lastSync = deps.now();
    if (state.kulkas) state.noFridge = false;
  }

  /** GET /api/daily (ikanLaut[]) membawa lemparId untuk habiskan; GET /api/pancing (tas.isi[]) hanya daftar baca. */
  function getInventoryTasIkan(): TasFish[] {
    const profile = deps.profile();
    const pancingList = Array.isArray(profile.tasIsi) ? profile.tasIsi : [];
    const dailyList = Array.isArray(state.ikanLaut) ? state.ikanLaut : [];
    return orderTasIkan(state.hasDailyIkanLaut ? dailyList : pancingList, state.tasSort);
  }

  /** Muat kulkas (dan bila diminta, daftar ikan harian); gagal salah satu tidak membatalkan yang lain. */
  async function fetchKulkasData(force = false, includeDaily = false): Promise<KulkasState> {
    const now = deps.now();
    const needKulkas = force || !state.loaded || now - state.lastSync >= SYNC_TTL_MS;
    const needDaily = includeDaily && (
      force ||
      !state.dailyLoaded ||
      now - state.lastDailySync >= SYNC_TTL_MS ||
      (state.hasDailyIkanLaut && state.ikanLaut.length !== deps.profile().tasIkan)
    );
    if (!needKulkas && !needDaily) return state;
    if (needKulkas) { state.loading = true; state.error = null; }
    if (needDaily) { state.dailyLoading = true; state.dailyError = null; }
    deps.render();
    try {
      const kulkasPromise = needKulkas
        ? deps.fetch("/api/rumah/kulkas", { credentials: "same-origin", cache: "no-store" })
            .then(async (res) => {
              if (!res.ok) {
                const errBody = await res.json().catch(() => null);
                throw serverError(errBody, res.status);
              }
              applyKulkasPayload(await res.json());
            })
            .catch((e: unknown) => { state.error = failMessage(e, "Couldn't load Kulkas. Press Refresh to try again."); })
        : Promise.resolve();

      const dailyPromise = needDaily
        ? deps.fetch("/api/daily", { credentials: "same-origin", cache: "no-store" })
            .then(async (res) => {
              if (!res.ok) {
                const errBody = await res.json().catch(() => null);
                throw serverError(errBody, res.status);
              }
              const data = (await res.json().catch(() => null)) as { bag?: unknown; ikanLaut?: unknown } | null;
              const bagList = Array.isArray(data?.bag) ? (data.bag as Array<BagItem | null>) : [];
              state.bagIkan = bagList.find((b): b is BagItem => Boolean(b && b.item === "ikan" && b.qty > 0)) || null;
              if (Array.isArray(data?.ikanLaut)) {
                state.ikanLaut = data.ikanLaut as TasFish[];
                state.hasDailyIkanLaut = true;
              } else {
                state.ikanLaut = [];
                state.hasDailyIkanLaut = false;
              }
              state.dailyLoaded = true;
              state.dailyError = null;
              state.lastDailySync = deps.now();
            })
            .catch((e: unknown) => { state.dailyError = failMessage(e, "Couldn't load Tas fish IDs."); })
        : Promise.resolve();

      await Promise.all([kulkasPromise, dailyPromise]);
    } finally {
      if (needKulkas) state.loading = false;
      if (needDaily) state.dailyLoading = false;
      deps.render();
    }
    return state;
  }

  async function moveTasToKulkas(qtyOverride: number | null = null): Promise<{ ok: boolean; moved?: number; error?: string }> {
    if (state.busy) return { ok: false, error: "Another action is in progress." };
    state.busy = true;
    state.statusText = "Moving fish to Kulkas…";
    state.statusTone = "wait";
    deps.render();
    try {
      const k = await fetchKulkasData(true, false);
      if (!k.kulkas) {
        state.noFridge = true;
        throw new Error(NO_FRIDGE_MESSAGE);
      }
      const availableLaut = k.sumberLaut;
      if (availableLaut <= 0) {
        state.statusText = "No sea fish in Tas to move.";
        state.statusTone = "info";
        return { ok: true, moved: 0 };
      }
      const moveQty = qtyOverride != null ? Math.min(availableLaut, Math.max(1, qtyOverride)) : availableLaut;
      // Server menolak qty > masukMaks (bawaan 20) per permintaan: pindah per potongan.
      let moved = 0;
      let failure: string | null = null;
      for (const qty of chunkQty(moveQty, state.masukMaks)) {
        if (moved > 0) {
          state.statusText = `Moving fish to Kulkas… ${moved}/${moveQty}`;
          deps.render();
          await deps.sleep(BATCH_GAP_MS);
        }
        try {
          const body = await readOk(await post("/api/rumah/kulkas", { aksi: "masuk", sumber: "laut", bahan: "ikan", qty }));
          if (body?.kulkas) applyKulkasPayload(body.kulkas);
          const done = Math.max(0, Math.min(qty, Number(body?.qty ?? qty) || 0));
          moved += done;
          if (done < qty) break; // server memindah lebih sedikit: berhenti, laporkan apa adanya
        } catch (e) {
          if (moved === 0) throw e;
          failure = failMessage(e, "Couldn't move fish to Kulkas. Try again.");
          break;
        }
      }
      state.selectedTasIds.clear();
      // Sebagian berhasil tetap ok (slot Tas sudah lega); sisanya dilaporkan sebagai peringatan.
      state.statusText = moved >= moveQty
        ? `Moved ${moved} sea fish to Kulkas (keeps ${state.awetHari} days).`
        : `Moved ${moved} of ${moveQty} sea fish to Kulkas.${failure ? ` ${failure}` : ""}`;
      state.statusTone = moved >= moveQty ? "ok" : "warn";
      await Promise.all([deps.fetchPancingData(true), fetchKulkasData(true, true)]).catch(() => undefined);
      return failure ? { ok: true, moved, error: failure } : { ok: true, moved };
    } catch (e) {
      const message = state.noFridge ? NO_FRIDGE_MESSAGE : failMessage(e, "Couldn't move fish to Kulkas. Try again.");
      state.statusText = message;
      state.statusTone = "fail";
      return { ok: false, error: message };
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  /** Jual/makan ikan tas satu per satu, termahal dulu; berhenti saat jatah jual harian penuh atau server menolak. */
  async function runTasBatchAction(pilihan: "jual" | "makan", items: TasFish[]): Promise<void> {
    if (state.busy || !Array.isArray(items) || items.length === 0) return;
    const actionable = sortTasIkanByPriceDesc(items).filter((item) => getTasFishId(item) !== "");
    if (actionable.length === 0) {
      state.statusText = "Fish IDs aren't loaded yet. Press Refresh, then try again.";
      state.statusTone = "warn";
      deps.render();
      return;
    }
    state.busy = true;
    const isSell = pilihan === "jual";
    const profile = deps.profile();
    let doneCount = 0;
    let totalKoin = 0;
    let totalMakan = 0;
    let stoppedReason = "";
    try {
      for (let i = 0; i < actionable.length; i++) {
        const item = actionable[i]!;
        const fishId = getTasFishId(item);
        if (!fishId) continue;
        if (isSell && profile.jualHariIni >= profile.jualMaks) {
          stoppedReason = `Daily sell quota used (${profile.jualMaks}/${profile.jualMaks})`;
          break;
        }
        state.statusText = `${isSell ? "Selling" : "Eating"} ${i + 1}/${actionable.length}: ${item.nama}…`;
        state.statusTone = "wait";
        deps.render();

        const res = await post("/api/pancing", { aksi: "habiskan", id: item.lemparId, pilihan });
        const body = (await res.json().catch(() => null)) as { hargaMilli?: unknown; makan?: unknown } | null;
        if (!res.ok) {
          console.warn(`[AutoMancing] ${pilihan} ditolak server:`, extractApiError(body, res.status));
          stoppedReason = serverMessage(body).replace(/\.$/, "") || (isSell ? "The game refused the sale" : "The game refused to eat this fish");
          break;
        }
        doneCount++;
        state.selectedTasIds.delete(fishId);
        if (Array.isArray(state.ikanLaut)) state.ikanLaut = state.ikanLaut.filter((f) => getTasFishId(f) !== fishId);
        if (isSell) {
          profile.jualHariIni = Math.min(profile.jualMaks, profile.jualHariIni + 1);
          totalKoin += Number(body?.hargaMilli ?? item.hargaMilli ?? 0) / 1000;
        } else {
          totalMakan += Number(body?.makan ?? 0) || 0;
        }
        if (i + 1 < actionable.length) await deps.sleep(BATCH_GAP_MS);
      }
      await Promise.all([deps.fetchPancingData(true), fetchKulkasData(true, true)]);
      if (doneCount > 0) {
        const detail = isSell ? formatKoinDelta(totalKoin) : (totalMakan > 0 ? `Makan +${totalMakan}` : "done");
        state.statusText = `${isSell ? "Sold" : "Ate"} ${doneCount} fish (${detail})${stoppedReason ? ` · ${stoppedReason}.` : ""}`;
        state.statusTone = "ok";
      } else if (stoppedReason) {
        state.statusText = `${stoppedReason}.`;
        state.statusTone = "warn";
      }
    } catch (e) {
      state.statusText = failMessage(e, `Couldn't ${isSell ? "sell" : "eat"} fish. Try again.`);
      state.statusTone = "fail";
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  async function runKulkasAction(aksi: "buang" | "ambil", bahanList: Array<{ bahan: string; qty: number }> = []): Promise<void> {
    if (state.busy) return;
    state.busy = true;
    state.statusText = aksi === "buang" ? "Discarding spoiled items…" : "Taking items from Kulkas to Tas Harian…";
    state.statusTone = "wait";
    deps.render();
    try {
      if (aksi === "buang") {
        const body = await readOk(await post("/api/rumah/kulkas", { aksi: "buang" }));
        if (body?.kulkas) applyKulkasPayload(body.kulkas);
        state.statusText = `Discarded ${body?.dibuang || 0} spoiled items.`;
        state.statusTone = "ok";
      } else if (aksi === "ambil") {
        // Server menolak qty > masukMaks (bawaan 20) per permintaan: ambil berulang per potongan.
        let totalTaken = 0;
        const valid = bahanList.filter((e) => e?.bahan && Number.isFinite(e.qty) && e.qty > 0);
        const wanted = valid.reduce((sum, e) => sum + Math.floor(e.qty), 0);
        let failure: string | null = null;
        outer: for (const entry of valid) {
          const want = Math.floor(entry.qty);
          let takenHere = 0;
          for (const qty of chunkQty(want, state.masukMaks)) {
            if (totalTaken > 0) {
              state.statusText = `Taking fish from Kulkas… ${totalTaken}/${wanted}`;
              deps.render();
              await deps.sleep(BATCH_GAP_MS);
            }
            try {
              const body = await readOk(await post("/api/rumah/kulkas", { aksi: "ambil", bahan: entry.bahan, qty }));
              if (body?.kulkas) applyKulkasPayload(body.kulkas);
              const taken = Math.max(0, Math.min(qty, Number(body?.qty ?? qty) || 0));
              takenHere += taken;
              totalTaken += taken;
              if (taken < qty) break; // server memberi lebih sedikit (mis. kosong): jangan ulangi
            } catch (e) {
              if (totalTaken === 0) throw e;
              failure = failMessage(e, "Couldn't take items from Kulkas. Try again.");
              break outer;
            }
          }
          if (takenHere >= want) state.selectedKulkasBahans.delete(entry.bahan);
        }
        await fetchKulkasData(true, true).catch(() => undefined);
        state.statusText = totalTaken >= wanted
          ? `Took ${totalTaken} items to Tas Harian.`
          : `Took ${totalTaken} of ${wanted} items to Tas Harian.${failure ? ` ${failure}` : ""}`;
        state.statusTone = totalTaken >= wanted ? "ok" : "warn";
      }
    } catch (e) {
      state.statusText = failMessage(e, aksi === "buang" ? "Couldn't discard spoiled items. Try again." : "Couldn't take items from Kulkas. Try again.");
      state.statusTone = "fail";
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  async function sellDailyBagIkan(qty: number): Promise<void> {
    if (state.busy || !qty || qty <= 0) return;
    state.busy = true;
    state.statusText = `Selling ${qty} fish from Tas Harian…`;
    state.statusTone = "wait";
    deps.render();
    try {
      await readOk(await post("/api/daily/sell", { item: "ikan", qty, requestId: deps.requestId() }));
      await fetchKulkasData(true, true);
      await deps.fetchPancingData(true);
      state.statusText = `Sold ${qty} fish from Tas Harian.`;
      state.statusTone = "ok";
    } catch (e) {
      state.statusText = failMessage(e, "Couldn't sell Tas Harian fish. Try again.");
      state.statusTone = "fail";
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  return {
    state,
    getInventoryTasIkan,
    fetchKulkasData,
    moveTasToKulkas,
    runTasBatchAction,
    runKulkasAction,
    sellDailyBagIkan
  };
}
