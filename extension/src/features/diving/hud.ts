// Markup HUD diving (kompas + Diving Radar) sebagai string murni tanpa DOM. Semua nilai dinamis
// melewati escapeHtml; content.ts yang memasang ke DOM dan mengikat event.
import { escapeHtml } from "../../shared/html.ts";
import type { FishSpawn, HudShell, PotensiStats, RouteMode } from "./hud-model.ts";
import { ROUTE_MODE_LABELS } from "./hud-model.ts";

export const COMPASS_HUD_HTML = `
      <div id="ks-compass-drag-handle" aria-hidden="true" style="
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 2px 0 4px;
        opacity: 0.65;
        font-size: 13px;
        color: #00e5ff;
        user-select: none;
      " title="Geser HUD (Klik & Geser Bebas)">⠿</div>

      <div id="ks-arrow-box" style="
        width: 44px;
        height: 44px;
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      ">
        <svg id="ks-arrow-svg" aria-hidden="true" viewBox="0 0 24 24" width="34" height="34" style="
          fill: #00e5ff;
          transform: rotate(0deg);
          transition: transform 0.04s linear;
        ">
          <!-- Panah Navigasi Segitiga Presisi -->
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>

      <button type="button" id="ks-compass-info" class="ks-hud__compass-info" aria-label="Buka Diving Radar">
        <span id="ks-compass-title">Pilih Target Kerang di Radar</span>
        <span id="ks-compass-badge" class="ks-hud__badge" style="display:none;">Target</span>
        <span class="ks-hud__meta">
          <span id="ks-compass-dist">Jarak: —</span>
          <span id="ks-compass-depth">Kedalaman: —</span>
        </span>
      </button>
      <button type="button" id="ks-hud-autopilot-btn" class="ks-hud__primary">Auto Jalan</button>
    `;

/** Status awal kontrol radar (dari setelan tersimpan). */
export interface RadarHudInitial {
  fishHunt: boolean;
  fishMode: "near_route" | "all";
  fishForce: boolean;
  antiRugi: boolean;
  humanize: boolean;
  randomTargets: boolean;
  route3D: boolean;
  teleport: boolean;
}

const checked = (on: boolean): string => (on ? "checked" : "");

export function radarHudHtml(s: RadarHudInitial): string {
  return `
      <header id="ks-radar-header" class="ks-hud__header">
        <div class="ks-hud__heading">
          <h2 id="ks-diving-radar-hud-title" class="ks-hud__title">Diving Radar</h2>
        </div>
        <div class="ks-hud__tools">
          <button id="ks-radar-toggle" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-radar-content" aria-expanded="true"></button>
        </div>
      </header>
      <div id="ks-radar-content" class="ks-hud__body" style="overflow-y: auto; flex: 1;">
        <!-- Hero Status Aktivitas Live -->
        <div class="ks-hud__status" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;">
          <div id="ks-diving-live-action" style="font-size:12px; font-weight: 700; color:var(--hud-text); min-width: 0; flex: 1; line-height: 1.35;" role="status">
            ⏸️ Idle (Auto-Pilot tidak aktif)
          </div>
          <span id="ks-diving-live-pill" class="ks-hud__badge" data-live="false">IDLE</span>
        </div>

        <!-- 4-Tab Switcher gaya Mancing -->
        <div class="ks-hud__tabs" role="tablist" aria-label="Bagian Diving Radar">
          <button type="button" id="ks-diving-tab-main" class="ks-hud__tab" role="tab" aria-selected="true">Utama</button>
          <button type="button" id="ks-diving-tab-fish" class="ks-hud__tab" role="tab" aria-selected="false">Ikan</button>
          <button type="button" id="ks-diving-tab-shells" class="ks-hud__tab" role="tab" aria-selected="false">Kerang</button>
          <button type="button" id="ks-diving-tab-tracker" class="ks-hud__tab" role="tab" aria-selected="false">Tracker</button>
          <button type="button" id="ks-diving-tab-settings" class="ks-hud__tab" role="tab" aria-selected="false">Setelan</button>
        </div>

        <!-- TAB 1: UTAMA -->
        <div id="ks-diving-panel-main" style="display: block;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 6px;">
            <button type="button" id="ks-filter-rare" style="cursor: pointer; font-weight: bold;">💎 Hanya 300</button>
            <button type="button" id="ks-filter-priority" style="cursor: pointer;">👑 Prioritas 300</button>
            <button type="button" id="ks-filter-potensial" style="cursor: pointer;">⚡ Semua Terdekat</button>
            <button type="button" id="ks-filter-all" style="cursor: pointer;">🐚 Semua</button>
          </div>
          <div id="ks-route-summary" class="ks-hud__section" style="font-size:12px; color:var(--hud-accent); padding: 5px 8px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
            <span>🗺️ Rute Optimal: --</span>
            <span id="ks-route-dist">-- m</span>
          </div>

          <button type="button" id="ks-pick-nearest" style="width: 100%; cursor: pointer; font-weight: bold; margin-bottom: 8px;">
            ⚡ Arahkan Panah ke Kerang Terdekat
          </button>

          <div id="ks-target-tracker" class="ks-hud__section" style="display: none; margin-bottom: 8px;">
            <div style="font-weight: bold; color:var(--hud-accent); font-size:12px; margin-bottom: 4px;" id="ks-target-title">Target: Kerang #X</div>
            <div style="font-size:12px; margin-bottom: 8px;" id="ks-target-coords">X: 0, Z: 0, Dalam: 0m</div>

            <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px;">
              <div style="display: flex; align-items: center; gap: 6px;">
                <input type="checkbox" id="ks-auto-open-check" checked style="cursor: pointer;">
                <label for="ks-auto-open-check" style="font-size:12px; color:var(--hud-muted); cursor: pointer;">✅ <b>Otomatis buka</b> saat tiba</label>
              </div>
              <div style="display: flex; align-items: center; gap: 6px;">
                <input type="checkbox" id="ks-auto-chain-check" checked style="cursor: pointer;">
                <label for="ks-auto-chain-check" style="font-size:12px; color:var(--hud-muted); cursor: pointer;">🔁 <b>Lanjut ke kerang berikutnya</b> (Loop)</label>
              </div>
            </div>

            <button type="button" id="ks-radar-autopilot-btn" style="width: 100%; cursor: pointer; font-weight: bold; margin-bottom: 6px;" class="ks-hud__primary">
              🚀 Mulai Auto Berenang ke Sini
            </button>

            <button type="button" id="ks-mark-opened" style="width: 100%; cursor: pointer;">
              Tandai Sudah Dibuka Manual
            </button>
            <button type="button" id="ks-skip-shell" style="width: 100%; margin-top: 6px;">Lewati</button>
          </div>

          <!-- Status Kerang Potensi Tersedia -->
          <div class="ks-hud__section">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <div style="font-weight: bold; font-size:12px; color:var(--hud-accent); display: flex; align-items: center; gap: 4px;">
                <span>✨ Potensi:</span>
                <span id="ks-potensi-available-num" style="color:var(--hud-success); font-size:12px; font-weight: 800;">--</span>
              </div>
              <span id="ks-stat-total-opened" style="font-size:11px; color:var(--hud-muted);">0 kerang</span>
            </div>
            <div id="ks-stat-skipped" role="status" style="font-size:11px; color:#fbbf24; margin-bottom:6px;" hidden></div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <div style="background:var(--hud-raised); border-radius: 6px; padding: 5px 7px; display: flex; flex-direction: column; gap: 2px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <span style="color:var(--hud-accent); font-weight: bold; font-size:11px;">💎 300</span>
                  <span id="ks-stat-langka-count" style="font-size:11px; font-weight: 800;">-- sisa</span>
                </div>
                <div id="ks-stat-langka-prob" style="font-size:10px; color:var(--hud-muted); text-align:right;">Peluang: --%</div>
              </div>
              <div style="background:var(--hud-raised); border-radius: 6px; padding: 5px 7px; display: flex; flex-direction: column; gap: 2px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <span style="color:#facc15; font-weight: bold; font-size:11px;">🟡 100</span>
                  <span id="ks-stat-biasa-count" style="font-size:11px; font-weight: 800;">-- sisa</span>
                </div>
                <div id="ks-stat-biasa-prob" style="font-size:10px; color:var(--hud-muted); text-align:right;">Peluang: --%</div>
              </div>
            </div>
            <div id="ks-stat-mutiara-server" style="font-size:10.5px; color:var(--hud-muted); margin-top:5px;" hidden></div>
          </div>
        </div>

        <!-- TAB 2: IKAN -->
        <div id="ks-diving-panel-fish" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="checkbox" id="ks-fish-hunt-check" ${checked(s.fishHunt)} style="cursor: pointer;">
              <label for="ks-fish-hunt-check" style="font-size:12px; color:#e0f2fe; cursor: pointer;">🐟 <b>Buru Ikan Sekalian</b> (Tombak &amp; Tangan)</label>
            </div>
            <div id="ks-fish-hunt-options" style="display: ${s.fishHunt ? "flex" : "none"}; flex-direction: column; gap: 4px; margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08);">
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-near" value="near_route" ${checked(s.fishMode === "near_route")} style="cursor: pointer;">
                <span>Hanya ikan terdekat dari rute kerang</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-all" value="all" ${checked(s.fishMode === "all")} style="cursor: pointer;">
                <span>Semua ikan (prioritas paling mahal)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#fed7aa; cursor: pointer; margin-top: 2px;">
                <input type="checkbox" id="ks-fish-force-check" ${checked(s.fishForce)} style="cursor: pointer;">
                <span>⚡ <b>Paksa Buru</b> (abaikan kerang, langsung buru ikan)</span>
              </label>
              <div id="ks-fish-hunt-status" style="font-size:12px; color:var(--hud-accent); margin-top: 4px; font-weight: 600;">Tangkapan: 0/12 · Tas: 0/12</div>
            </div>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#86efac; cursor: pointer; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08);">
              <input type="checkbox" id="ks-anti-rugi-check" ${checked(s.antiRugi)} style="cursor: pointer;">
              <span>🛡️ <b>Mode Anti Rugi</b> (Paksa buru ikan mahal jika belum dapat mutiara &amp; waktu menipis)</span>
            </label>
          </div>
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <button type="button" id="ks-fish-esp2d" aria-pressed="false" style="cursor: pointer;">👁️ ESP 2D: OFF</button>
              <button type="button" id="ks-fish-chams3d" aria-pressed="false" style="cursor: pointer;">🩻 Chams 3D: OFF</button>
            </div>
            <div style="display: flex; gap: 4px; flex-wrap: wrap;">
              <button type="button" id="ks-fish-wh-flt-all" data-fish-flt="all" aria-pressed="true" style="cursor: pointer; font-weight: 600;">Semua</button>
              <button type="button" id="ks-fish-wh-flt-tombak" data-fish-flt="tombak" aria-pressed="false" style="cursor: pointer;">🔱 Tombak</button>
              <button type="button" id="ks-fish-wh-flt-tangan" data-fish-flt="tangan" aria-pressed="false" style="cursor: pointer;">✋ Tangan</button>
              <button type="button" id="ks-fish-wh-flt-mahal" data-fish-flt="mahal" aria-pressed="false" style="cursor: pointer;">💎 Mahal</button>
            </div>
          </div>
          <div id="ks-fish-spawn-list" class="ks-hud__section" style="font-size:12px; color:var(--hud-muted); display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; align-content: start; max-height: 240px; overflow-y: auto;">Menunggu data spawn ikan...</div>
        </div>

        <!-- TAB 3: KERANG -->
        <div id="ks-diving-panel-shells" style="display: none;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 6px;">
            <span style="font-size:11.5px; color:var(--hud-muted);">Cetek (&lt;18m): 100% kosong</span>
            <div style="display: flex; gap: 4px; align-items: center;">
              <button type="button" id="ks-shell-esp2d" aria-pressed="false" style="cursor: pointer;">👁️ ESP: OFF</button>
              <button type="button" id="ks-reset-opened-btn" style="cursor: pointer;">🔄 Reset Kerang</button>
            </div>
          </div>
          <div id="ks-kerang-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-content: start; max-height: 300px; overflow-y: auto;"></div>
        </div>

        <!-- TAB 4: TRACKER -->
        <div id="ks-diving-panel-tracker" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
              <span style="font-weight: bold; font-size: 12px; color: var(--hud-accent);">📊 Tracker Hari Ini</span>
              <button type="button" id="ks-tracker-refresh-btn" style="cursor: pointer;">↻ Muat Ulang</button>
            </div>
            <div id="ks-tracker-summary" style="font-size: 11.5px; color: var(--hud-muted);">Memuat data tracker...</div>
          </div>
          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="font-weight: bold; font-size: 11.5px; color: #e0f2fe; margin-bottom: 4px;">💎 Penemu Mutiara</div>
            <div id="ks-tracker-pearls-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; max-height: 140px; overflow-y: auto; font-size: 11.5px; color: var(--hud-muted);">Belum ada data</div>
          </div>
          <div class="ks-hud__section">
            <div style="font-weight: bold; font-size: 11.5px; color: #e0f2fe; margin-bottom: 4px;">🕒 Pembukaan Terbaru</div>
            <div id="ks-tracker-recent-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; max-height: 140px; overflow-y: auto; font-size: 11px; color: var(--hud-muted);">Belum ada aktivitas</div>
          </div>
        </div>

        <!-- TAB 5: SETELAN -->
        <div id="ks-diving-panel-settings" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-humanize-check" ${checked(s.humanize)} style="cursor: pointer;">
              <span>🧍 <b>Mode Manusia</b> (goyang arah dan jeda)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-random-targets-check" ${checked(s.randomTargets)}>
              <span><b>Acak Target</b> (urutan kerang saat lanjut otomatis)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-route-3d-check" ${checked(s.route3D)} style="cursor: pointer;">
              <span>🗺️ <b>Garis Rute 3D</b> (jalur merah di laut)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#fed7aa; cursor: pointer;">
              <input type="checkbox" id="ks-teleport-check" ${checked(s.teleport)} style="cursor: pointer;">
              <span>✨ <b>Teleport Instan</b> (langsung ke target)</span>
            </label>
          </div>

          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="font-size:12px; color:var(--hud-muted); margin-bottom: 5px;">⚡ <b>Kecepatan Renang:</b></div>
            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;">
              <button type="button" id="ks-swim-speed-1" data-ks-swim-speed="1" style="cursor: pointer;">1x Normal</button>
              <button type="button" id="ks-swim-speed-1_5" data-ks-swim-speed="1.5" style="cursor: pointer;">1.5x Aman</button>
              <button type="button" id="ks-swim-speed-2" data-ks-swim-speed="2" style="cursor: pointer;">2x Cepat</button>
              <button type="button" id="ks-swim-speed-3" data-ks-swim-speed="3" style="cursor: pointer;">3x Turbo</button>
            </div>
          </div>

          <div class="ks-hud__section" style="margin-bottom: 8px; font-size:11.5px;">
            <span style="font-weight: 700; color:var(--hud-danger);">⚠️ Hiu:</span>
            <span style="color:var(--hud-muted);">Aman di &lt; 6 m · Otomatis pindah ke kerang aman lain saat hiu muncul.</span>
          </div>

          <button type="button" id="ks-copy-log-btn" style="width: 100%; cursor: pointer;">
            📋 Salin Log Diagnostik
          </button>
        </div>
      </div>
    `;
}

const FISH_ICONS: ReadonlyMap<string, string> = new Map([["udang", "🦐"], ["kepiting", "🦀"]]);

/** Daftar spawn ikan (data dunia halaman, di-escape). */
export function fishSpawnListHtml(spawns: readonly FishSpawn[]): string {
  const totalSpawn = spawns.reduce((acc, s) => acc + (s.total || 0), 0);
  const totalSisa = spawns.reduce((acc, s) => acc + (s.sisa || 0), 0);
  const rows = spawns.map((s) => {
    const koin = (s.jualMilli / 1000).toFixed(1).replace(/\.0$/, "");
    const icon = FISH_ICONS.get(s.jenis) ?? "🐟";
    return `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${icon} ${escapeHtml(s.nama)} <span style="color:#fbbf24;">(${escapeHtml(koin)} koin)</span></span><span style="color:${s.sisa > 0 ? "#4ade80" : "#64748b"};">${escapeHtml(s.sisa)}/${escapeHtml(s.total)}</span></div>`;
  }).join("");
  return `<div style="font-weight:bold;color:#bae6fd;margin-bottom:2px;">Total Spawn Laut: ${escapeHtml(totalSisa)}/${escapeHtml(totalSpawn)}</div>${rows}`;
}

export const targetTitleText = (k: HudShell): string =>
  `Target: Kerang #${k.i} (${k.kategori === "langka" ? "💎 Langka 300 Koin" : k.kategori === "biasa" ? "🟡 Biasa 100 Koin" : "Cetek"})`;

export const targetCoordsHtml = (k: HudShell): string => `
        Koordinat: X: <b>${escapeHtml(k.x)}</b>, Z: <b>${escapeHtml(k.z)}</b> | Kedalaman: <b>${escapeHtml(k.d)}m</b>
      `;

/** Label tombol filter rute dengan jumlah kerang tersisa. */
export function filterButtonHtml(stats: PotensiStats): Record<"ks-filter-rare" | "ks-filter-priority" | "ks-filter-potensial" | "ks-filter-all", string> {
  return {
    "ks-filter-rare": `💎 Hanya 300 (<b>${stats.langkaAvailable}</b>)`,
    "ks-filter-priority": `👑 Prioritas 300 (<b>${stats.availablePotensi}</b>)`,
    "ks-filter-potensial": `⚡ Semua Terdekat (<b>${stats.availablePotensi}</b>)`,
    "ks-filter-all": `🐚 Semua (<b>${stats.totalAvailable}</b>)`
  };
}

export interface RouteSummaryInput {
  mode: RouteMode;
  activeCount: number;
  totalDist: number;
  eta: { text: string; effectiveSpeedMps: number } | null;
  teleport: boolean;
}

export function routeSummaryHtml(r: RouteSummaryInput): string {
  const distStr = Math.round(r.totalDist || 0);
  const etaHtml = r.eta && r.activeCount > 0
    ? `<span style="color:#4ade80; font-weight:700;">⏱️ ~${escapeHtml(r.eta.text)}${r.teleport ? "" : ` (${escapeHtml(r.eta.effectiveSpeedMps)}m/s)`}</span>`
    : `<span>~${distStr}m</span>`;
  return `<span>🗺️ Rute ${ROUTE_MODE_LABELS[r.mode]}: <b>${r.activeCount}</b> kerang (~${distStr}m)</span>${etaHtml}`;
}

export const compassIdleDistHtml = (stats: PotensiStats): string => `✨ Potensi Sisa: <b>${stats.availablePotensi}</b> kerang`;
export const compassIdleDepthHtml = (stats: PotensiStats): string =>
  `💎 300k: <b>${stats.langkaAvailable}</b> | 🟡 100k: <b>${stats.biasaAvailable}</b>`;
export const compassDistHtml = (dist3D: number): string => `📍 Jarak: <b>${dist3D.toFixed(1)}m</b>`;

/** Petunjuk kedalaman kompas: teks + warna. */
export function compassDepth(dd: number, targetD: number): { html: string; color: string } {
  const d = escapeHtml(targetD);
  if (dd > 1.2) return { html: `⬇ Turun: <b>${dd.toFixed(1)}m</b> (Target ${d}m)`, color: "#38bdf8" };
  if (dd < -1.2) return { html: `⬆ Naik: <b>${Math.abs(dd).toFixed(1)}m</b> (Target ${d}m)`, color: "#fbbf24" };
  return { html: `🎯 Kedalaman Pas (<b>${d}m</b>)`, color: "#4ade80" };
}

export interface KerangItemInput {
  k: HudShell;
  opened: boolean;
  skipped: boolean;
  available: boolean;
  selected: boolean;
  rank: number | null;
  dist: string;
}

export function kerangItemStyle(r: KerangItemInput): string {
  return `
        width: 100%;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 8px;
        text-align: left;
        background: ${r.selected ? "rgba(0, 229, 255, 0.22)" : r.opened ? "rgba(255,255,255,0.02)" : "rgba(255,255,255,0.06)"};
        border-left: 4px solid ${r.opened ? "#475569" : r.skipped ? "#fbbf24" : r.k.badgeColor};
        border-radius: 4px;
        cursor: ${r.available ? "pointer" : "default"};
        opacity: ${r.opened ? "0.45" : "1"};
        text-decoration: ${r.opened ? "line-through" : "none"};
      `;
}

export function kerangItemHtml(r: KerangItemInput): string {
  const { k } = r;
  const rankBadge = r.rank ? `<span style="background: rgba(56,189,248,0.2); color: #38bdf8; padding: 1px 4px; border-radius: 3px; font-size: 10px; margin-right: 4px;">#${r.rank}</span>` : "";
  return `
        <span style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
          <span style="font-weight: bold; color: ${r.opened ? "#94a3b8" : escapeHtml(k.badgeColor)};">${rankBadge}Kerang #${k.i}</span>
          <span class="ks-dist-val" style="font-size: 11px; color: #38bdf8; font-weight: bold;">📍 ${escapeHtml(r.dist)}m</span>
        </span>
        <span style="display:block; font-size: 11px; color: #cbd5e1;">${escapeHtml(k.labelKategori)}</span>
        <span style="display:block; font-size: 10px; color: #94a3b8;">X: ${escapeHtml(k.x)}, Z: ${escapeHtml(k.z)} (Kedalaman ${escapeHtml(k.d)}m)</span>
      `;
}
