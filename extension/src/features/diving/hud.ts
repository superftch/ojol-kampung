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

// Blok penyusun HUD. Semua argumen adalah teks statis milik extension (bukan data game).
type Tone = "warn" | "safe";

function toggleRow(id: string, on: boolean, title: string, hint: string, tone?: Tone): string {
  return `
            <label class="ks-diving-toggle"${tone ? ` data-tone="${tone}"` : ""}>
              <input type="checkbox" id="${id}" ${checked(on)}>
              <span class="ks-diving-toggle__text"><b>${title}</b><small>${hint}</small></span>
            </label>`;
}

function group(title: string, body: string, attrs = ""): string {
  return `
          <section class="ks-hud__section ks-diving-group"${attrs ? ` ${attrs}` : ""}>
            <h3 class="ks-diving-group__title">${title}</h3>${body}
          </section>`;
}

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
        <div class="ks-hud__status ks-diving-live">
          <div id="ks-diving-live-action" class="ks-diving-live__text" role="status">⏸️ Idle (Auto-Pilot tidak aktif)</div>
          <span id="ks-diving-live-pill" class="ks-hud__badge" data-live="false">IDLE</span>
        </div>

        <div class="ks-hud__tabs" role="tablist" aria-label="Bagian Diving Radar">
          <button type="button" id="ks-diving-tab-main" class="ks-hud__tab" role="tab" aria-selected="true">Utama</button>
          <button type="button" id="ks-diving-tab-fish" class="ks-hud__tab" role="tab" aria-selected="false">Ikan</button>
          <button type="button" id="ks-diving-tab-shells" class="ks-hud__tab" role="tab" aria-selected="false">Kerang</button>
          <button type="button" id="ks-diving-tab-tracker" class="ks-hud__tab" role="tab" aria-selected="false">Tracker</button>
          <button type="button" id="ks-diving-tab-settings" class="ks-hud__tab" role="tab" aria-selected="false">Setelan</button>
        </div>

        <!-- TAB UTAMA: rute → target → potensi -->
        <div id="ks-diving-panel-main" class="ks-diving-panel" style="display: block;">
          ${group("🗺️ Rute Kerang", `
            <div class="ks-diving-seg ks-diving-seg--2">
              <button type="button" id="ks-filter-rare">💎 Hanya 300</button>
              <button type="button" id="ks-filter-priority">👑 Prioritas 300</button>
              <button type="button" id="ks-filter-potensial">⚡ Semua Terdekat</button>
              <button type="button" id="ks-filter-all">🐚 Semua</button>
            </div>
            <div id="ks-route-summary" class="ks-diving-summary">
              <span>🗺️ Rute Optimal: --</span>
              <span id="ks-route-dist">-- m</span>
            </div>
            <button type="button" id="ks-pick-nearest" class="ks-diving-wide">⚡ Arahkan Panah ke Kerang Terdekat</button>`)}

          <section id="ks-target-tracker" class="ks-hud__section ks-diving-group ks-diving-target" style="display: none;">
            <h3 class="ks-diving-group__title" id="ks-target-title">Target: Kerang #X</h3>
            <div class="ks-diving-target__coords" id="ks-target-coords">X: 0, Z: 0, Dalam: 0m</div>
            <button type="button" id="ks-radar-autopilot-btn" class="ks-hud__primary ks-diving-wide">🚀 Mulai Auto Berenang ke Sini</button>
            <div class="ks-diving-seg ks-diving-seg--2">
              <button type="button" id="ks-mark-opened">✔️ Sudah Dibuka</button>
              <button type="button" id="ks-skip-shell">⏭️ Lewati</button>
            </div>
            <div class="ks-diving-hint">Buka otomatis &amp; lanjut berikutnya diatur di tab Setelan.</div>
          </section>

          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">✨ Potensi <span id="ks-potensi-available-num" class="ks-diving-num">--</span></h3>
              <span id="ks-stat-total-opened" class="ks-diving-hint">0 kerang</span>
            </div>
            <div id="ks-stat-skipped" role="status" class="ks-diving-warn" hidden></div>
            <div class="ks-diving-seg ks-diving-seg--2">
              <div class="ks-diving-stat">
                <div class="ks-hud__row"><span class="ks-diving-stat__label" style="color:var(--hud-accent);">💎 300</span><span id="ks-stat-langka-count" class="ks-diving-stat__value">-- sisa</span></div>
                <div id="ks-stat-langka-prob" class="ks-diving-stat__sub">Peluang: --%</div>
              </div>
              <div class="ks-diving-stat">
                <div class="ks-hud__row"><span class="ks-diving-stat__label" style="color:#facc15;">🟡 100</span><span id="ks-stat-biasa-count" class="ks-diving-stat__value">-- sisa</span></div>
                <div id="ks-stat-biasa-prob" class="ks-diving-stat__sub">Peluang: --%</div>
              </div>
            </div>
            <div id="ks-stat-mutiara-server" class="ks-diving-hint" hidden></div>
          </section>
        </div>

        <!-- TAB IKAN: aturan buru → spawn -->
        <div id="ks-diving-panel-fish" class="ks-diving-panel" style="display: none;">
          ${group("🐟 Buru Ikan", `
            ${toggleRow("ks-fish-hunt-check", s.fishHunt, "Buru Ikan Sekalian", "Tombak &amp; tangan, jalur A* memutari batu")}
            <div id="ks-fish-hunt-options" class="ks-diving-sub" style="display: ${s.fishHunt ? "flex" : "none"};">
              <div class="ks-diving-label">Target</div>
              <label class="ks-diving-radio">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-near" value="near_route" ${checked(s.fishMode === "near_route")}>
                <span>Dekat rute kerang</span>
              </label>
              <label class="ks-diving-radio">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-all" value="all" ${checked(s.fishMode === "all")}>
                <span>Semua ikan (termahal dulu)</span>
              </label>
              ${toggleRow("ks-fish-force-check", s.fishForce, "⚡ Paksa Buru", "Abaikan kerang, langsung buru ikan", "warn")}
              <div id="ks-fish-hunt-status" class="ks-diving-status">Tangkapan: 0/12 · Tas: 0/12</div>
            </div>
            <div class="ks-diving-divider"></div>
            ${toggleRow("ks-anti-rugi-check", s.antiRugi, "🛡️ Mode Anti Rugi", "Buru ikan mahal bila belum dapat mutiara &amp; oksigen menipis", "safe")}`)}
          <section class="ks-hud__section ks-diving-group">
            <h3 class="ks-diving-group__title">📍 Spawn Laut</h3>
            <div id="ks-fish-spawn-list" class="ks-diving-list">Menunggu data spawn ikan...</div>
          </section>
          <div class="ks-diving-hint">ESP &amp; Chams ikan ada di Setelan → Visual.</div>
        </div>

        <!-- TAB KERANG -->
        <div id="ks-diving-panel-shells" class="ks-diving-panel" style="display: none;">
          <div class="ks-hud__row ks-diving-toolbar">
            <span class="ks-diving-hint">Cetek (&lt;18m): 100% kosong</span>
            <button type="button" id="ks-reset-opened-btn">🔄 Reset Kerang</button>
          </div>
          <div id="ks-kerang-list" class="ks-diving-list ks-diving-list--tall"></div>
        </div>

        <!-- TAB TRACKER -->
        <div id="ks-diving-panel-tracker" class="ks-diving-panel" style="display: none;">
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">📊 Tracker Hari Ini</h3>
              <button type="button" id="ks-tracker-refresh-btn">↻ Muat Ulang</button>
            </div>
            <div id="ks-tracker-summary" class="ks-diving-hint">Memuat data tracker...</div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <h3 class="ks-diving-group__title">💎 Penemu Mutiara</h3>
            <div id="ks-tracker-pearls-list" class="ks-diving-list ks-diving-list--short">Belum ada data</div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <h3 class="ks-diving-group__title">🕒 Pembukaan Terbaru</h3>
            <div id="ks-tracker-recent-list" class="ks-diving-list ks-diving-list--short">Belum ada aktivitas</div>
          </section>
        </div>

        <!-- TAB SETELAN: auto-pilot → gerak → visual → lainnya -->
        <div id="ks-diving-panel-settings" class="ks-diving-panel" style="display: none;">
          ${group("🤖 Auto-Pilot", `
            ${toggleRow("ks-auto-open-check", true, "✅ Otomatis Buka", "Buka kerang saat tiba")}
            ${toggleRow("ks-auto-chain-check", true, "🔁 Lanjut Otomatis", "Pindah ke kerang berikutnya (loop)")}
            ${toggleRow("ks-random-targets-check", s.randomTargets, "🎲 Acak Target", "Urutan kerang saat lanjut otomatis")}`)}
          ${group("🏊 Gerak", `
            <div class="ks-diving-label">Kecepatan renang</div>
            <div class="ks-diving-seg ks-diving-seg--4">
              <button type="button" id="ks-swim-speed-1" data-ks-swim-speed="1">1x<small>Normal</small></button>
              <button type="button" id="ks-swim-speed-1_5" data-ks-swim-speed="1.5">1.5x<small>Aman</small></button>
              <button type="button" id="ks-swim-speed-2" data-ks-swim-speed="2">2x<small>Cepat</small></button>
              <button type="button" id="ks-swim-speed-3" data-ks-swim-speed="3">3x<small>Turbo</small></button>
            </div>
            ${toggleRow("ks-humanize-check", s.humanize, "🧍 Mode Manusia", "Goyang arah dan jeda sesekali")}
            ${toggleRow("ks-teleport-check", s.teleport, "✨ Teleport Instan", "Langsung ke target, berisiko", "warn")}`)}
          ${group("👁️ Visual", `
            ${toggleRow("ks-route-3d-check", s.route3D, "🗺️ Garis Rute 3D", "Jalur merah A* di laut")}
            <div class="ks-diving-seg ks-diving-seg--3">
              <button type="button" id="ks-shell-esp2d" aria-pressed="false">🐚 ESP Kerang: OFF</button>
              <button type="button" id="ks-fish-esp2d" aria-pressed="false">🐟 ESP 2D: OFF</button>
              <button type="button" id="ks-fish-chams3d" aria-pressed="false">🩻 Chams 3D: OFF</button>
            </div>
            <div class="ks-diving-label">Filter ESP ikan</div>
            <div class="ks-diving-seg ks-diving-seg--4">
              <button type="button" id="ks-fish-wh-flt-all" data-fish-flt="all" aria-pressed="true">Semua</button>
              <button type="button" id="ks-fish-wh-flt-tombak" data-fish-flt="tombak" aria-pressed="false">🔱 Tombak</button>
              <button type="button" id="ks-fish-wh-flt-tangan" data-fish-flt="tangan" aria-pressed="false">✋ Tangan</button>
              <button type="button" id="ks-fish-wh-flt-mahal" data-fish-flt="mahal" aria-pressed="false">💎 Mahal</button>
            </div>`)}
          ${group("🛟 Lainnya", `
            <div class="ks-diving-hint"><b style="color:var(--hud-danger);">⚠️ Hiu:</b> aman di &lt; 6 m · otomatis pindah ke kerang aman lain saat hiu muncul.</div>
            <button type="button" id="ks-copy-log-btn" class="ks-diving-wide">📋 Salin Log Diagnostik</button>`)}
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
