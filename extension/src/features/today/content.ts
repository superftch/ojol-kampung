// R7A.2: status harian ("Today") di workspace Overview — dulu kartu Today di popup Home. Bagian ini milik fitur:
// workspace hanya memasang/melepasnya saat Overview terbuka (host.registerSection).
//
// Pengambilan data (GET baca-saja, same-origin dengan sesi halaman): saat Overview dibuka bila data lebih tua dari
// DAILY_STATUS_FRESH_MS (paling sering sekali per REFRESH_COOLDOWN_MS), dan lewat tombol Refresh. Tanpa polling
// latar: hanya label waktu (jam reset, Jam Angker) yang diperbarui tiap 30 detik, dan hanya selama Overview terbuka.
// Data yang sudah dimuat dipertahankan dan ditandai basi bila penyegaran gagal atau sesi berakhir.
import {
  DAILY_STATUS_CACHE_KEY, DAILY_STATUS_FRESH_MS, DAILY_STATUS_PATHS, describeDailyStatus, describeTodayLoad, fetchKampungJson,
  formatTpuAngkerStatus, formatWibResetCountdown, hasDailyData, isDailyStatusPayload, mergeDailyStatus, orderStatusItems, TODAY_TEXT,
  type DailyStatusPayload, type StatusItem, type StatusLine, type TodayLoadState
} from "./status.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon, type IconName } from "../../shared/icons/icon.ts";
import { startFeature } from "../../shared/lifecycle.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";

/** Penyegaran otomatis saat Overview dibuka paling sering sekali per 15 detik (sama dengan aktivitas lain). */
export const REFRESH_COOLDOWN_MS = 15_000;
const TIME_LABEL_MS = 30_000;

interface Row { id: StatusItem; label: string; icon: IconName; line: StatusLine; sub: string }

const TONE_CLASS: Readonly<Record<StatusLine["tone"], string>> = {
  "": "ks-hud__strong", ok: "ks-hud__tone-ok", warn: "ks-hud__tone-warn", empty: "ks-hud__tone-muted"
};

function rowHtml(r: Row): string {
  const warn = r.line.tone === "warn" ? icon("warning", { size: "sm" }) : "";
  return `<div class="ks-today-row" data-status-item="${r.id}">` +
    `<div class="ks-hud__row"><span class="kp-with-icon">${icon(r.icon, { size: "sm" })}<span class="ks-hud__strong">${escapeHtml(r.label)}</span></span>` +
    `<span class="kp-with-icon ${TONE_CLASS[r.line.tone]}">${warn}${escapeHtml(r.line.text)}</span></div>` +
    (r.sub ? `<div class="ks-hud__small ks-hud__tone-muted">${escapeHtml(r.sub)}</div>` : "") +
    `</div>`;
}

/** Baris "Today" dari muatan (urut: perlu perhatian dulu). Murni; diuji lewat start() dengan DOM palsu. */
export function describeTodayRows(payload: DailyStatusPayload, nowMs: number, offsetMs: number): { rows: Row[]; offsetMs: number } {
  const view = describeDailyStatus(payload, nowMs, offsetMs);
  const offset = view.serverClockOffsetMs ?? offsetMs;
  const tpu = formatTpuAngkerStatus(nowMs + offset);
  const rows: Row[] = [
    // ui-text-allow: nama hutan game
    { id: "berburu", label: "Berburu", icon: "berburu", line: view.berburuJatah, sub: `Hutan Curug ${view.berburuCurug} · Pulau Seberang ${view.berburuSeberang}` },
    { id: "mutiara", label: "Mutiara Diving", icon: "pearl", line: view.mutiara, sub: view.mutiaraSub },
    { id: "mancing", label: "Mancing", icon: "mancing", line: view.mancing, sub: view.mancingSub },
    { id: "tpu", label: "TPU (Jam Angker)", icon: "tpu", line: { text: tpu.label, tone: tpu.active ? "ok" : "empty" }, sub: tpu.sub },
    { id: "ojol", label: "Ojol", icon: "ojol", line: view.ojol.line, sub: view.ojol.sub },
    { id: "kebutuhan", label: "Kebutuhan", icon: "kebutuhan", line: view.kebutuhan.line, sub: view.kebutuhan.sub },
    ...(view.kerja ? [{ id: "kerja" as const, label: "Kerja Malam", icon: "kerja" as const, line: view.kerja.line, sub: view.kerja.sub }] : [])
  ];
  const tones = Object.fromEntries(rows.map((r) => [r.id, r.line.tone])) as Partial<Record<StatusItem, StatusLine["tone"]>>;
  const order = orderStatusItems(tones);
  rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return { rows, offsetMs: offset };
}

export interface TodayStartOptions {
  host?: WorkspaceHost;
  storage?: { get(keys: string[], cb: (items: Record<string, unknown>) => void): void; set(items: Record<string, unknown>): void } | null;
  fetchFn?: Parameters<typeof fetchKampungJson>[1];
  now?: () => number;
}

/** Jalankan bagian Today (dipanggil entrypoint content script). */
export function start(options: TodayStartOptions = {}): () => void {
  if (typeof document === "undefined" || typeof location === "undefined") return () => {};
  const host = options.host ?? workspaceHost;
  const storage = options.storage !== undefined ? options.storage : (typeof chrome !== "undefined" ? chrome.storage?.local ?? null : null);
  const now = options.now ?? Date.now;

  return startFeature((life) => {
    let payload: DailyStatusPayload | null = null;
    let offsetMs = 0;
    let cacheRead = false;
    let lastAttemptAt = 0;
    let inflight: Promise<void> | null = null;
    const load: Omit<TodayLoadState, "hasData"> = { loading: false, failed: false, signedOut: false, stale: false, shownFrom: null };
    const listeners = new Set<() => void>();
    const notify = (): void => { for (const fn of [...listeners]) { try { fn(); } catch { /* tampilan rusak */ } } };

    const readCache = (): Promise<void> => new Promise((resolve) => {
      if (cacheRead || !storage) { cacheRead = true; resolve(); return; }
      try {
        storage.get([DAILY_STATUS_CACHE_KEY], (res) => {
          cacheRead = true;
          const cached = res?.[DAILY_STATUS_CACHE_KEY];
          if (!payload && isDailyStatusPayload(cached) && hasDailyData(cached)) {
            payload = cached;
            load.shownFrom = typeof cached.fetchedAt === "number" ? cached.fetchedAt : null;
          }
          resolve();
        });
      } catch { cacheRead = true; resolve(); }
    });

    const refresh = (): Promise<void> => {
      if (inflight) return inflight;
      lastAttemptAt = now();
      load.loading = true;
      notify();
      const origins = [location.origin];
      inflight = (async () => {
        const entries = await Promise.all(Object.entries(DAILY_STATUS_PATHS).map(async ([key, path]) =>
          [key, await fetchKampungJson(path, options.fetchFn, origins)] as const));
        if (life.disposed) return;
        const next: DailyStatusPayload = { ...Object.fromEntries(entries), fetchedAt: now() };
        const merged = mergeDailyStatus(payload, next);
        payload = merged.payload;
        Object.assign(load, { loading: false, signedOut: merged.signedOut, stale: merged.stale, shownFrom: merged.shownFrom, failed: !hasDailyData(next) });
        if (hasDailyData(next) && !merged.stale) storage?.set({ [DAILY_STATUS_CACHE_KEY]: payload });
        notify();
      })().catch(() => {
        load.loading = false;
        load.failed = true;
        if (hasDailyData(payload)) load.stale = true;
        notify();
      }).finally(() => { inflight = null; });
      return inflight;
    };

    life.add(host.registerSection({
      id: "today",
      order: 20,
      mount(container, vl) {
        container.innerHTML = `
          <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-today-title" id="ks-today">
            <div class="ks-hud__row">
              <div class="ks-hud__label kp-with-icon" id="ks-today-title">${icon("today", { size: "sm" })}${TODAY_TEXT.title}</div>
              <span class="ks-hud__inline">
                <span class="ks-hud__small ks-hud__tone-muted" id="ks-today-reset"></span>
                <button type="button" class="ks-hud__icon" id="ks-today-refresh" aria-label="${TODAY_TEXT.refresh}" title="${TODAY_TEXT.refresh}">${icon("refresh", { size: "sm" })}</button>
              </span>
            </div>
            <div class="ks-hud__small" id="ks-today-notice" role="status"></div>
            <div class="ks-hud__stack" id="ks-today-list"></div>
          </div>`;
        const resetEl = container.querySelector<HTMLElement>("#ks-today-reset");
        const noticeEl = container.querySelector<HTMLElement>("#ks-today-notice");
        const listEl = container.querySelector<HTMLElement>("#ks-today-list");
        const refreshBtn = container.querySelector<HTMLButtonElement>("#ks-today-refresh");
        let lastList = "";
        const render = (): void => {
          const t = now();
          if (resetEl) resetEl.textContent = formatWibResetCountdown(t + offsetMs).text;
          const hasData = hasDailyData(payload);
          const notice = describeTodayLoad({ ...load, hasData });
          if (noticeEl) {
            noticeEl.textContent = notice.text;
            noticeEl.hidden = !notice.text;
            noticeEl.className = `ks-hud__small${notice.tone === "warn" ? " ks-hud__tone-warn" : notice.tone === "fail" ? " ks-hud__tone-danger" : " ks-hud__tone-muted"}`;
          }
          if (refreshBtn) {
            refreshBtn.setAttribute("aria-busy", String(load.loading));
            refreshBtn.setAttribute("aria-disabled", String(load.loading));
          }
          let html = "";
          if (payload && hasData) {
            const view = describeTodayRows(payload, t, offsetMs);
            offsetMs = view.offsetMs;
            html = view.rows.map(rowHtml).join("");
          }
          // Tulis ulang hanya bila isinya berubah (pembaca layar & kursor tidak terganggu).
          if (listEl && html !== lastList) {
            lastList = html;
            listEl.innerHTML = html;
            listEl.hidden = !html;
          }
        };
        listeners.add(render);
        vl.add(() => listeners.delete(render));
        vl.add(() => { container.innerHTML = ""; });
        vl.interval(render, TIME_LABEL_MS);
        if (refreshBtn) vl.listen(refreshBtn, "click", () => { if (!load.loading) void refresh(); });
        render();
        void readCache().then(() => {
          if (vl.disposed) return;
          render();
          const age = payload?.fetchedAt ? now() - payload.fetchedAt : Infinity;
          if (age >= DAILY_STATUS_FRESH_MS && now() - lastAttemptAt >= REFRESH_COOLDOWN_MS) void refresh();
        });
      }
    }));
  });
}
