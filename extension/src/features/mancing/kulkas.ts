// Inventory Tas ikan & Kulkas rumah (GET/POST /api/rumah/kulkas, POST /api/pancing habiskan,
// GET /api/daily, POST /api/daily/sell). createKulkasStore() memiliki state inventory dan aksi
// jual/makan/pindah/ambil; I/O (fetch, jam, render, sinkron profil) disuntikkan sehingga modul
// ini tanpa DOM/chrome dan bisa diuji lewat import. Endpoint & payload sama dengan sebelum dipisah.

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
  isi: KulkasItem[];
  sumberLaut: number;
  sumberTasIkan: number;
  bagIkan: BagItem | null;
  lastSync: number;
  busy: boolean;
  statusText: string;
  statusColor: string;
  selectedTasIds: Set<string>;
  selectedKulkasBahans: Set<string>;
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
  isi: [],
  sumberLaut: 0,
  sumberTasIkan: 0,
  bagIkan: null,
  lastSync: 0,
  busy: false,
  statusText: "",
  statusColor: "#9ca3af",
  selectedTasIds: new Set(),
  selectedKulkasBahans: new Set(),
  noFridge: false
});

const SYNC_TTL_MS = 15000;
const BATCH_GAP_MS = 260;

export function extractApiError(body: unknown, status: number): string {
  const b = body as { error?: { message?: string }; message?: string } | null | undefined;
  return b?.error?.message || b?.message || `HTTP ${status}`;
}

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

const errorMessage = (e: unknown, fallback: string): string => (e instanceof Error && e.message) || fallback;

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
    if (!res.ok) throw new Error(extractApiError(body, res.status));
    return body;
  }

  function applyKulkasPayload(data: unknown): void {
    if (!data || typeof data !== "object") return;
    const d = data as { kulkas?: unknown; awetHari?: unknown; isi?: unknown; sumber?: { laut?: unknown; tas?: { ikan?: unknown } } };
    state.kulkas = d.kulkas || null;
    state.awetHari = typeof d.awetHari === "number" ? d.awetHari : 7;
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
    return sortTasIkanByPriceDesc(state.hasDailyIkanLaut ? dailyList : pancingList);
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
                throw new Error(extractApiError(errBody, res.status));
              }
              applyKulkasPayload(await res.json());
            })
            .catch((e: unknown) => { state.error = errorMessage(e, "Gagal memuat kulkas"); })
        : Promise.resolve();

      const dailyPromise = needDaily
        ? deps.fetch("/api/daily", { credentials: "same-origin", cache: "no-store" })
            .then(async (res) => {
              if (!res.ok) {
                const errBody = await res.json().catch(() => null);
                throw new Error(extractApiError(errBody, res.status));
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
            .catch((e: unknown) => { state.dailyError = errorMessage(e, "Gagal memuat daftar ikan harian"); })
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
    if (state.busy) return { ok: false, error: "Sedang memproses aksi lain" };
    state.busy = true;
    state.statusText = "Memindahkan ikan ke Kulkas...";
    state.statusColor = "#67e8f9";
    deps.render();
    try {
      const k = await fetchKulkasData(true, false);
      if (!k.kulkas) {
        state.noFridge = true;
        throw new Error("Kulkas belum terpasang di rumah.");
      }
      const availableLaut = k.sumberLaut;
      if (availableLaut <= 0) {
        state.statusText = "Tidak ada ikan laut di Tas untuk dipindah.";
        state.statusColor = "#9ca3af";
        return { ok: true, moved: 0 };
      }
      const moveQty = qtyOverride != null ? Math.min(availableLaut, Math.max(1, qtyOverride)) : availableLaut;
      const body = await readOk(await post("/api/rumah/kulkas", { aksi: "masuk", sumber: "laut", bahan: "ikan", qty: moveQty }));
      if (body?.kulkas) applyKulkasPayload(body.kulkas);
      state.selectedTasIds.clear();
      state.statusText = `✅ ${moveQty} ikan laut dipindah ke Kulkas (awet ${state.awetHari} hari).`;
      state.statusColor = "#4ade80";
      await Promise.all([deps.fetchPancingData(true), fetchKulkasData(true, true)]);
      return { ok: true, moved: moveQty };
    } catch (e) {
      const message = e instanceof Error ? e.message : undefined;
      state.statusText = `⚠️ ${message || "Gagal pindah ke kulkas"}`;
      state.statusColor = "#f87171";
      return { ok: false, ...(message !== undefined ? { error: message } : {}) };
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
      state.statusText = "⚠️ ID ikan belum termuat. Klik Refresh lalu coba lagi.";
      state.statusColor = "#f59e0b";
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
          stoppedReason = `Jatah jual harian penuh (${profile.jualMaks}/${profile.jualMaks})`;
          break;
        }
        state.statusText = `${isSell ? "Menjual" : "Memakan"} ${i + 1}/${actionable.length}: ${item.nama}...`;
        state.statusColor = "#38bdf8";
        deps.render();

        const res = await post("/api/pancing", { aksi: "habiskan", id: item.lemparId, pilihan });
        const body = (await res.json().catch(() => null)) as { hargaMilli?: unknown; makan?: unknown } | null;
        if (!res.ok) {
          stoppedReason = extractApiError(body, res.status);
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
        const detail = isSell ? `+${totalKoin.toFixed(2)} koin` : (totalMakan > 0 ? `Makan +${totalMakan}` : "selesai");
        state.statusText = `✅ ${doneCount} ikan ${isSell ? "terjual" : "dimakan"} (${detail})${stoppedReason ? ` · ${stoppedReason}` : ""}`;
        state.statusColor = "#4ade80";
      } else if (stoppedReason) {
        state.statusText = `⚠️ ${stoppedReason}`;
        state.statusColor = "#f59e0b";
      }
    } catch (e) {
      state.statusText = `⚠️ ${errorMessage(e, "Gagal memproses ikan")}`;
      state.statusColor = "#f87171";
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  async function runKulkasAction(aksi: "buang" | "ambil", bahanList: Array<{ bahan: string; qty: number }> = []): Promise<void> {
    if (state.busy) return;
    state.busy = true;
    state.statusText = aksi === "buang" ? "Membuang bahan basi..." : "Mengambil dari Kulkas ke Tas Harian...";
    state.statusColor = "#38bdf8";
    deps.render();
    try {
      if (aksi === "buang") {
        const body = await readOk(await post("/api/rumah/kulkas", { aksi: "buang" }));
        if (body?.kulkas) applyKulkasPayload(body.kulkas);
        state.statusText = `✅ ${body?.dibuang || 0} bahan basi dibuang.`;
        state.statusColor = "#4ade80";
      } else if (aksi === "ambil") {
        let totalTaken = 0;
        for (const entry of bahanList) {
          if (!entry?.bahan || entry.qty <= 0) continue;
          const body = await readOk(await post("/api/rumah/kulkas", { aksi: "ambil", bahan: entry.bahan, qty: entry.qty }));
          if (body?.kulkas) applyKulkasPayload(body.kulkas);
          totalTaken += Number(body?.qty ?? entry.qty) || 0;
          state.selectedKulkasBahans.delete(entry.bahan);
        }
        await fetchKulkasData(true, true);
        state.statusText = `✅ ${totalTaken} item diambil ke Tas Harian.`;
        state.statusColor = "#4ade80";
      }
    } catch (e) {
      state.statusText = `⚠️ ${errorMessage(e, "Aksi kulkas gagal")}`;
      state.statusColor = "#f87171";
    } finally {
      state.busy = false;
      deps.render();
    }
  }

  async function sellDailyBagIkan(qty: number): Promise<void> {
    if (state.busy || !qty || qty <= 0) return;
    state.busy = true;
    state.statusText = `Menjual ${qty} ikan dari Tas Harian...`;
    state.statusColor = "#38bdf8";
    deps.render();
    try {
      await readOk(await post("/api/daily/sell", { item: "ikan", qty, requestId: deps.requestId() }));
      await fetchKulkasData(true, true);
      await deps.fetchPancingData(true);
      state.statusText = `✅ ${qty} ikan di Tas Harian terjual.`;
      state.statusColor = "#4ade80";
    } catch (e) {
      state.statusText = `⚠️ ${errorMessage(e, "Gagal jual ikan harian")}`;
      state.statusColor = "#f87171";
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
