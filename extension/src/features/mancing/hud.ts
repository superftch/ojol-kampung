// Markup HUD Mancing (header, status, tab Overview/Lobby/Fish/History/Setup) dan kosakata UI
// khusus Mancing (MANCING_TEXT). Murni: hanya membangun string; pemasangan elemen, pengikatan
// tombol, dan pembaruan isi dilakukan content script. Satu-satunya nilai dinamis (URL server lobby)
// di-escape. Gaya ada di ./hud-styles.ts; inline style hanya tersisa untuk `display: none` awal pada
// elemen yang ditampilkan/disembunyikan JS lewat `style.display`. Teks tanpa emoji/glyph; ikon SVG
// bersama dipasang di sini (batas presentasi), tidak pernah di MANCING_TEXT.
import { escapeHtml } from "../../shared/html.ts";
import { icon, type IconName } from "../../shared/icons/icon.ts";
import { ACTION, EXECUTION_LABEL, MESSAGE, UI_TEXT } from "../../shared/ui-text.ts";
import { LAUT_LEPAS_KAPAL_LABEL } from "./gear.ts";
import { PROTECTION_LABELS } from "./protection.ts";

/** Urutan tab HUD (sama dengan VALID_TABS di ./settings.ts). */
/** Kunci localStorage posisi HUD Mancing (juga dipakai reset posisi dari popup). */
export const MANCING_HUD_POS_KEY = "ks_hud_pos_mancing";
export const MANCING_HUD_TABS = ["main", "lobby", "ikan", "history", "settings"] as const;

/**
 * Kosakata UI Mancing (English-first, docs/CONTENT-GUIDELINES.md). Kunci = nilai internal
 * (enum setelan, aksi riwayat tersimpan, status lobby) yang TIDAK diubah; hanya label tampilnya.
 */
export const MANCING_TEXT = {
  title: "Mancing",
  tabs: { main: "Overview", lobby: "Lobby", ikan: "Fish", history: "History", settings: "Setup" },
  start: "Start",
  stop: "Stop",
  refresh: "Refresh",
  chooseTemplate: "Choose a template",
  finishCatch: "Finish current catch",
  /** Label saat "Finish current catch" aktif (aria-pressed=true): tekan lagi untuk membatalkan. */
  finishCatchArmed: "Stopping after this catch",
  openMiniWindow: "Open mini window",
  /** R7A.2: aksi di pemberitahuan Mancing (di luar /mancing), dulu tombol popup "Mancing mini window". */
  openMancingMiniWindow: "Open Mancing mini window",
  pressStart: "Press Start to begin.",
  crewLogCopy: "Copy crew log",
  /** Workspace (R6.2D): pemberitahuan di luar /mancing (panel lama juga hanya ada di /mancing). */
  unavailable: "Open Mancing in the game to use this activity.",
  /** R6.3D: di luar /mancing selama Auto-Mancing menyala (menunggu); Stop memakai jalur Stop yang sama. */
  offRouteWaiting: "Auto-Mancing is on and resumes when you open Mancing in the game. Stop it here to keep it from resuming.",
  offRouteStop: "Stop Auto-Mancing",
  footerLegacy: "Press <b>Esc</b> to stop · Drag the panel edges or corners to resize",
  footerWorkspace: "Press <b>Esc</b> to stop",
  /** Template (nilai strategiUmpan). "Cumi" & "Laut Lepas" = nama game; sisanya mode buatan extension. */
  templates: { "just-go": "Just go", cumi: "Cumi", "ternak-ikan": "Bait farm", "laut-lepas": "Laut Lepas", numpang: "Ride along" } as Record<string, string>,
  ternakModes: { normal: "Normal", agresif: "Aggressive" } as Record<string, string>,
  speedModes: { natural: "Natural", fast: "Fast" },
  /** Kepadatan sonar game (nilai internal "Ramai"/"Lumayan"/"Sepi"). */
  crowd: { Ramai: "Busy", Lumayan: "Fair", Sepi: "Quiet", unknown: "Unknown" } as Record<string, string>,
  /** Aksi riwayat tersimpan (nilai lama Indonesia di localStorage) → label tampil. */
  historyActions: {
    jual: "Sold",
    simpan: "Kept",
    lepas: "Released",
    buang: "Discarded",
    makan: "Eaten",
    umpan: "Made Umpan",
    dimakan: "Umpan eaten",
    putus: "Line snapped",
    batal: "Pulled in"
  } as Record<string, string>,
  /** Status fase Host di lobby (nilai protokol) → label tampil. */
  lobbyStatus: {
    standby: "Standby",
    jemput: "Picking up crew",
    "menuju-spot": "Heading to spot",
    mancing: "Fishing",
    berlayar: "Sailing"
  } as Record<string, string>
} as const;

/** Isi tombol aksi HUD: ikon dekoratif + label teks (label tetap nama aksesibel tombol). */
export function actionButtonHtml(label: string, iconName?: IconName): string {
  return `${iconName ? icon(iconName) : ""}<span>${escapeHtml(label)}</span>`;
}

/** Label opsi "Stop when" dengan kuota live (jual & Tas). */
export function stopRuleOptionLabel(rule: string, sellMax: number, tasMax: number): string {
  if (rule === "sell-full") return `Sell quota used (${sellMax}/${sellMax})`;
  if (rule === "bait-empty") return "Out of Umpan";
  const total = sellMax + tasMax;
  return `Sell quota used and Tas full (${total}/${total})`;
}

/** Label tampil aksi riwayat; nilai tak dikenal ditampilkan apa adanya. */
export function historyActionLabel(action: unknown): string {
  const raw = String(action ?? "").trim();
  if (!raw) return "–";
  return MANCING_TEXT.historyActions[raw.toLowerCase()] ?? raw;
}

/** Label tampil status lobby; nilai tak dikenal ditampilkan apa adanya. */
export function lobbyStatusLabel(status: unknown): string {
  const raw = String(status ?? "").trim();
  return MANCING_TEXT.lobbyStatus[raw] ?? raw;
}

/** Label tampil kepadatan sonar ("Ramai" → "Busy"). */
export function crowdLabel(crowd: unknown): string {
  const raw = String(crowd ?? "");
  return MANCING_TEXT.crowd[raw] ?? raw;
}

/** Nama template untuk badge/konfirmasi (Ternak memakai mode Normal/Aggressive). */
export function templateLabel(strategi: string, ternakMode = "normal"): string {
  if (strategi === "ternak-ikan" && ternakMode === "agresif") return "Bait farm · Aggressive";
  return MANCING_TEXT.templates[strategi] ?? strategi;
}

/** Nama item umpan di game (dropdown Just go). */
// ui-text-allow: game item names
const BAIT_OPTION_NAMES = { cacing: "Cacing Laut", udang: "Udang Hidup", cumi: "Potongan Cumi", ikan: "Ikan Kecil Hidup" } as const;

const MINI_WINDOW_BUTTON = `<button type="button" id="ks-mancing-mini-win" class="ks-hud__icon" aria-label="${MANCING_TEXT.openMiniWindow}" title="${MANCING_TEXT.openMiniWindow}">${icon("miniWindow")}</button>`;

/** Panel lama (hanya dipakai tes perilaku mesin): header seret + lipat, isi kontrol, dan tepi ubah ukuran. */
export function renderMancingHudMarkup(lobbyServerUrl: string): string {
  return `
    <header id="ks-mancing-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-mancing-title" class="ks-hud__title kp-with-icon">${icon("mancing", { size: "lg" })}${MANCING_TEXT.title}</h2>
        <span id="ks-mode-pill" class="ks-hud__badge">Natural</span>
      </div>
      <div class="ks-hud__tools">
        ${MINI_WINDOW_BUTTON}
        <button type="button" id="ks-mancing-toggle" class="ks-hud__icon" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-mancing-content" aria-expanded="true"></button>
      </div>
    </header>
${mancingContentMarkup(lobbyServerUrl, MANCING_TEXT.footerLegacy)}
    <div class="ks-resize-edge ks-resize-w" data-ks-resize="w" title="Drag to resize width"></div>
    <div class="ks-resize-edge ks-resize-e" data-ks-resize="e" title="Drag to resize width"></div>
    <div class="ks-resize-edge ks-resize-s" data-ks-resize="s" title="Drag to resize height"></div>
    <div class="ks-resize-edge ks-resize-sw" data-ks-resize="sw" title="Drag to resize"></div>
    <div class="ks-resize-edge ks-resize-se" data-ks-resize="se" title="Drag to resize"></div>
  `;
}

/**
 * Tampilan workspace (R6.2D): judul, mode, jendela mini, dan isi kontrol yang sama dengan panel lama. Tanpa
 * header seret/lipat dan tanpa tepi ubah ukuran: workspace memiliki bingkai, lipat, dan satu wadah gulir (L-01).
 */
export function renderMancingViewMarkup(lobbyServerUrl: string): string {
  return `
    <div id="ks-mancing-view" class="ks-hud__stack" data-activity="mancing">
      <div class="ks-hud__row">
        <div class="ks-hud__heading">
          <h3 id="ks-mancing-title" class="ks-hud__title kp-with-icon">${icon("mancing", { size: "lg" })}${MANCING_TEXT.title}</h3>
          <span id="ks-mode-pill" class="ks-hud__badge">Natural</span>
        </div>
        ${MINI_WINDOW_BUTTON}
      </div>
${mancingContentMarkup(lobbyServerUrl, MANCING_TEXT.footerWorkspace)}
    </div>`;
}

/** Isi kontrol Mancing (bersama panel lama dan tampilan workspace): status, tab, dan semua setelan. */
function mancingContentMarkup(lobbyServerUrl: string, footerHint: string): string {
  return `
    <div id="ks-mancing-content" class="ks-content">
      <!-- Pinned Hero: Compact Live Status + Inline Start/Stop -->
      <div class="ks-hero">
        <div id="ks-mancing-status-card" class="ks-status-card">
          <div class="ks-hero-row">
            <div class="ks-hero-info">
              <div class="ks-hrow">
                <div id="ks-mancing-status" class="ks-status-title">${MANCING_TEXT.pressStart}</div>
                <span id="ks-mancing-live-badge" class="ks-hud__badge ks-live-pill" data-live="false">${EXECUTION_LABEL.ready}</span>
              </div>
              <div id="ks-mancing-detail" class="ks-hud__meta ks-status-detail"></div>
            </div>
            <div class="ks-hero-actions">
              <button type="button" id="ks-mancing-lastone-btn" class="ks-lastone-btn" data-armed="false" aria-pressed="false" title="Finish this catch (sell or keep it), then stop automatically.">
                ${MANCING_TEXT.finishCatch}
              </button>
              <button type="button" id="ks-mancing-start-btn" class="ks-hud__primary ks-start-btn kp-with-icon">${actionButtonHtml(MANCING_TEXT.start, "start")}</button>
            </div>
          </div>
          <div class="ks-protection-status" role="status">
            <span class="ks-hud__badge ks-live-pill" title="While running, asks Chrome to keep the computer and screen awake.">Keep awake <b id="ks-mancing-anti-sleep" data-state="idle">${PROTECTION_LABELS.idle}</b></span>
            <span class="ks-hud__badge ks-live-pill" title="While running, stops Chrome from discarding (and reloading) this tab to save memory.">Keep tab loaded <b id="ks-mancing-anti-reload" data-state="idle">${PROTECTION_LABELS.idle}</b></span>
          </div>
          <div id="ks-mancing-reel-bars" class="ks-hud__divider" style="display: none;">
            <div class="ks-reel-grid">
              <div>
                <div class="ks-reel-head">
                  <span>Line</span><b id="ks-reel-tension-val" class="ks-hud__tone-ok">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-tension-bar" class="ks-bar-fill" data-tone="ok"></div></div>
              </div>
              <div>
                <div class="ks-reel-head">
                  <span>Fish</span><b id="ks-reel-progress-val" class="ks-hud__tone-accent">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-progress-bar" class="ks-bar-fill"></div></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 5-Tab Switcher: Overview | Lobby | Fish | History | Setup -->
      <div class="ks-tabs-wrap">
        <div class="ks-hud__tabs" role="tablist" aria-label="Mancing sections">
          <button type="button" id="ks-tab-main" data-tab="main" aria-controls="ks-panel-main" aria-selected="true" role="tab" class="ks-hud__tab">${MANCING_TEXT.tabs.main}</button>
          <button type="button" id="ks-tab-lobby" data-tab="lobby" aria-controls="ks-panel-lobby" aria-selected="false" tabindex="-1" role="tab" class="ks-hud__tab">Lobby</button>
          <button type="button" id="ks-tab-ikan" data-tab="ikan" aria-controls="ks-panel-ikan" aria-selected="false" tabindex="-1" role="tab" class="ks-hud__tab">${MANCING_TEXT.tabs.ikan}</button>
          <button type="button" id="ks-tab-history" data-tab="history" aria-controls="ks-panel-history" aria-selected="false" tabindex="-1" role="tab" class="ks-hud__tab">${MANCING_TEXT.tabs.history}</button>
          <button type="button" id="ks-tab-settings" data-tab="settings" aria-controls="ks-panel-settings" aria-selected="false" tabindex="-1" role="tab" class="ks-hud__tab">${MANCING_TEXT.tabs.settings}</button>
        </div>
      </div>

      <!-- Tab Panels -->
      <div class="ks-body ks-scroll">
        <!-- PANEL 1: HOME (Clean Calm) -->
        <div id="ks-panel-main" data-panel="main" role="tabpanel" aria-labelledby="ks-tab-main">
          <!-- 1. Unified 4-Stat Strip: Tas | Sold | Avg wait | Profit -->
          <div class="ks-kpi-grid">
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Tas</span>
              <span id="ks-stat-tas" class="ks-kpi-val">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Sold</span>
              <span id="ks-stat-jual" class="ks-kpi-val">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Avg wait</span>
              <span id="ks-main-avg-time" class="ks-kpi-val">–</span>
            </div>
            <button type="button" id="ks-main-profit-row" aria-label="Show profit history" class="ks-kpi ks-kpi-clickable" title="Open History for profit and timing details.">
              <span class="ks-kpi-lbl">Profit</span>
              <span id="ks-mancing-profit" class="ks-kpi-val ks-hud__tone-ok">+0.00</span>
            </button>
          </div>

          <!-- 2. Self-Explanatory Gear & Session Card -->
          <div class="ks-card">
            <div class="ks-info-grid">
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Balance</span>
                <span id="ks-stat-saldo" class="ks-info-val">—</span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Casts</span>
                <span class="ks-info-val"><span id="ks-stat-hari-ini">—</span> <span class="ks-aux ks-aux--semibold">(<span id="ks-mancing-count">0 caught</span>)</span></span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Joran</span>
                <span id="ks-stat-joran" class="ks-info-val">—</span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Umpan</span>
                <span id="ks-stat-umpan" class="ks-info-val">${MESSAGE.loading}</span>
              </div>
            </div>
            <div class="ks-kv ks-rule-sm">
              <span class="ks-info-lbl">Boat</span>
              <b id="ks-stat-kapal" class="ks-kv-val">${MESSAGE.loading}</b>
            </div>
            <div id="ks-stat-fitur-row" class="ks-kv" style="display: none;">
              <span class="ks-info-lbl">Boat extras</span>
              <b id="ks-stat-fitur-kapal" class="ks-kv-val">–</b>
            </div>
          </div>

          <!-- 3. Template (1-Click Presets + Umpan + Plan) -->
          <div class="ks-card">
            <div class="ks-head ks-head--spaced">
              <span class="ks-sec-title">Template</span>
              <span id="ks-tpl-badge" class="ks-aux ks-aux--bold">Required</span>
            </div>
            <div id="ks-tpl-grid" class="ks-tpl-grid">
              <button type="button" id="ks-tpl-just-go" data-template="just-go" class="ks-tpl-btn" title="Pick your own Umpan and Celup or Lempar; sells every fish worth more than its Umpan.">${MANCING_TEXT.templates["just-go"]}</button>
              <button type="button" id="ks-tpl-cumi" data-template="cumi" class="ks-tpl-btn" title="Uses Cumi Umpan straight away in deep water (≥25m, Celup) and sells every fish.">${MANCING_TEXT.templates.cumi}</button>
              <button type="button" id="ks-tpl-ternak" data-template="ternak-ikan" class="ks-tpl-btn" title="Catches small fish with Cacing in shallow water (2–10m) to farm fish Umpan (2.3×), then Celup at ≥25m and sells.">${MANCING_TEXT.templates["ternak-ikan"]}</button>
              <button type="button" id="ks-tpl-laut-lepas" data-template="laut-lepas" class="ks-tpl-btn ks-span-all" title="Endgame: needs ${LAUT_LEPAS_KAPAL_LABEL} (rentals count) and Joran samudra. Sails to Laut Lepas (≥50m) with fish Umpan (Cumi as fallback), uses every rod on the boat (3 Umpan per cast), Celup and sells.">${MANCING_TEXT.templates["laut-lepas"]} · Endgame</button>
            </div>
            <!-- Inline Options untuk Just go (hanya tampil saat Just go aktif) -->
            <div id="ks-just-go-opts" class="ks-hud__divider ks-opts" style="display: none;">
              <select id="ks-justgo-umpan" class="ks-select ks-grow" aria-label="Just go Umpan" title="Umpan for Just go (Auto Umpan buys this one too).">
                <option value="umpan-cacing">${BAIT_OPTION_NAMES.cacing}</option>
                <option value="umpan-udang">${BAIT_OPTION_NAMES.udang}</option>
                <option value="umpan-cumi" selected>${BAIT_OPTION_NAMES.cumi}</option>
                <option value="umpan-ikan">${BAIT_OPTION_NAMES.ikan}</option>
              </select>
              <div class="ks-seg2">
                <button type="button" id="ks-justgo-mode-celup" data-cast-mode="celup" class="ks-tpl-btn ks-btn-seg" title="Celup: drops the hook straight down (big fish in deep water).">Celup</button>
                <button type="button" id="ks-justgo-mode-lempar" data-cast-mode="lempar" class="ks-tpl-btn ks-btn-seg" title="Lempar: casts the hook far out (small to medium fish).">Lempar</button>
              </div>
            </div>
            <!-- Inline Options untuk Bait farm (hanya tampil saat Ternak aktif) -->
            <div id="ks-ternak-opts" class="ks-hud__divider ks-opts ks-opts--wrap" style="display: none;">
              <div class="ks-field-inline">
                <span class="ks-aux ks-aux--bold">Target</span>
                <input type="number" id="ks-ternak-target" class="ks-select ks-num-sm" min="0" max="999" step="1" value="5" aria-label="Fish Umpan target" title="Fish Umpan to collect. Normal: collect this many, then move to ≥25m. Aggressive: stop at this many (0 = no limit).">
                <span class="ks-aux">fish</span>
              </div>
              <div class="ks-seg2">
                <button type="button" id="ks-ternak-mode-normal" data-ternak-mode="normal" class="ks-tpl-btn ks-btn-seg" title="Normal: collect the fish Umpan target, then Celup at ≥25m and sell.">${MANCING_TEXT.ternakModes.normal}</button>
                <button type="button" id="ks-ternak-mode-agresif" data-ternak-mode="agresif" class="ks-tpl-btn ks-btn-seg" title="Aggressive: keep farming with Cacing in shallow water until the target; other fish follow the Selling setting.">${MANCING_TEXT.ternakModes.agresif}</button>
              </div>
            </div>
            <div id="ks-tpl-desc" class="ks-note ks-mt-5" hidden></div>
            <div id="ks-mancing-plan" class="ks-note ks-plan-line">
              <b>Plan:</b> ${MESSAGE.loading}
            </div>
            <div id="ks-plan-change-alert" class="ks-plan-alert" role="alert">
              <div id="ks-plan-alert-msg"></div>
              <div class="ks-plan-alert-actions">
                <button type="button" id="ks-plan-alert-cancel" class="ks-alert-btn">${ACTION.cancel}</button>
                <button type="button" id="ks-plan-alert-confirm" class="ks-alert-btn ks-alert-btn-ok">${ACTION.apply}</button>
              </div>
            </div>
          </div>

          <!-- 4. Sonar -->
          <div class="ks-card">
            <div class="ks-head">
              <span class="ks-sec-title">Sonar</span>
              <b id="ks-mancing-sonar-info" class="ks-fs-12">Reading…</b>
            </div>
            <div id="ks-mancing-ramai-spots" class="ks-soft ks-mt-5">
              Busy spots: ${MESSAGE.loading}
            </div>
          </div>

          <!-- 5. Mode Kapal: Pilot (kemudi sendiri + ajak teman) / Ride along (ikut kapal teman) -->
        </div>

        <!-- PANEL 1B: LOBBY SERVER (Host & Join) -->
        <div id="ks-panel-lobby" data-panel="lobby" role="tabpanel" aria-labelledby="ks-tab-lobby" style="display: none;">
          <div class="ks-card ks-card--flush ks-fs-12" id="ks-crew-card">
            <div class="ks-head ks-head--spaced">
              <span class="ks-sec-title">Lobby</span>
              <span class="ks-hrow">
                <span id="ks-crew-badge" class="ks-mini-tag"></span>
                <span class="ks-stack-end">
                  <span id="ks-lobby-server-status" class="ks-mini-tag ks-hud__tone-muted">Not checked</span>
                  <span id="ks-lobby-conn-mode" class="ks-mini-tag ks-mini-tag--light ks-hud__tone-muted" style="display: none;"></span>
                </span>
                <button type="button" id="ks-lobby-scan-btn" class="ks-tpl-btn ks-btn-xs" aria-label="Refresh lobbies" title="Refresh lobbies">${icon("refresh")}</button>
              </span>
            </div>
            <input type="hidden" id="ks-lobby-server-url" value="${escapeHtml(lobbyServerUrl)}">
            <div id="ks-lobby-invites" class="ks-mb-6" style="display: none;"></div>
            <div id="ks-crew-lobby-box" class="ks-hrow ks-mb-6">
              <div id="ks-lobby-host-controls" class="ks-shrink-0">
                <button type="button" id="ks-lobby-host-btn" class="ks-tpl-btn ks-hud__primary">Create lobby</button>
              </div>
              <span id="ks-lobby-divider" class="ks-sep-bar">|</span>
              <div id="ks-lobby-guest-controls" class="ks-lobby-guest">
                <input type="text" id="ks-lobby-code-input" class="ks-code-input" placeholder="Lobby code" aria-label="Lobby code">
                <button type="button" id="ks-lobby-join-btn" class="ks-tpl-btn ks-hud__primary">Join</button>
              </div>
            </div>
            <div id="ks-lobby-host-info" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;"></div>
            <div id="ks-crew-pilot-panel" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;">
              <div id="ks-crew-list"></div>
            </div>
            <div id="ks-crew-numpang-panel" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;">
              <div id="ks-crew-numpang-status"></div>
            </div>
            <div id="ks-lobby-guest-info" class="ks-rule ks-hud__small ks-hud__tone-muted">${MESSAGE.loading}</div>
            <details class="ks-disclosure" id="ks-lobby-diagnostics">
              <summary>Diagnostics</summary>
              <button type="button" id="ks-crew-log-copy" class="ks-tpl-btn ks-btn-ghost-wide kp-with-icon" title="Copies the ride-along diagnostic log (who sent leave, when the captain was out of view).">${actionButtonHtml(MANCING_TEXT.crewLogCopy, "copy")}</button>
            </details>
          </div>
        </div>

        <!-- PANEL 2: FISH (Tas & Kulkas) -->
        <div id="ks-panel-ikan" data-panel="ikan" role="tabpanel" aria-labelledby="ks-tab-ikan" style="display: none;">
          <div class="ks-card ks-head">
            <span id="ks-ikan-summary" class="ks-soft ks-aux--bold">Tas: – · Kulkas: –</span>
            <button type="button" id="ks-ikan-refresh" class="ks-ikan-btn ks-btn-compact kp-with-icon">${actionButtonHtml(MANCING_TEXT.refresh, "refresh")}</button>
          </div>
          <div id="ks-ikan-action-status" class="ks-action-status" style="display: none;"></div>

          <!-- Inventory Tas -->
          <div class="ks-card">
            <div class="ks-head">
              <span id="ks-tas-title" class="ks-sec-title">Tas</span>
              <span class="ks-field-inline">
                <select id="ks-tas-sort" class="ks-select ks-select-compact" aria-label="Sort Tas fish" title="Order of fish in Tas.">
                  <option value="price" selected>Most expensive</option>
                  <option value="newest">Newest</option>
                </select>
                <button type="button" id="ks-tas-select-all" class="ks-ikan-btn ks-btn-compact">Select all</button>
              </span>
            </div>
            <div id="ks-tas-list" class="ks-ikan-list ks-scroll">
              <div class="ks-empty">No fish in Tas yet.</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-tas-sell-sel" class="ks-ikan-btn">Sell selected</button>
              <button type="button" id="ks-tas-sell-all" class="ks-ikan-btn">Sell all</button>
              <button type="button" id="ks-tas-eat-sel" class="ks-ikan-btn">Eat selected</button>
              <button type="button" id="ks-tas-eat-all" class="ks-ikan-btn">Eat all</button>
              <button type="button" id="ks-tas-to-kulkas" class="ks-ikan-btn ks-span-all">Move all to Kulkas</button>
            </div>
          </div>

          <!-- Inventory Kulkas -->
          <div class="ks-card ks-card--flush">
            <div class="ks-head">
              <span class="ks-sec-title">Kulkas</span>
              <span id="ks-kulkas-badge" class="ks-aux ks-aux--bold">Not loaded</span>
            </div>
            <div id="ks-kulkas-list" class="ks-ikan-list ks-scroll">
              <div class="ks-empty">Kulkas not loaded yet. Press Refresh.</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-kulkas-take-sel" class="ks-ikan-btn">Take selected</button>
              <button type="button" id="ks-kulkas-take-all" class="ks-ikan-btn">Take all fish</button>
              <button type="button" id="ks-kulkas-trash" class="ks-ikan-btn ks-span-all kp-btn--danger" style="display: none;">Discard spoiled items</button>
            </div>
            <div id="ks-bag-ikan-row" class="ks-hud__divider ks-head" style="display: none;">
              <span id="ks-bag-ikan-label" class="ks-soft"></span>
              <button type="button" id="ks-bag-sell-ikan" class="ks-ikan-btn ks-btn-compact">Sell</button>
            </div>
          </div>
        </div>

        <!-- PANEL 3: HISTORY (Full Daily Log + Timing Stats) -->
        <div id="ks-panel-history" data-panel="history" role="tabpanel" aria-labelledby="ks-tab-history" class="ks-panel-fill" style="display: none;">
          <div class="ks-kpi-grid-2x2 ks-shrink-0">
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Caught</span>
              <span id="ks-hist-catches" class="ks-kpi-val ks-hud__tone-ok">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Lost</span>
              <span id="ks-hist-losses" class="ks-kpi-val ks-hud__tone-danger">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Profit</span>
              <span id="ks-hist-profit" class="ks-kpi-val ks-hud__tone-ok">+0.00</span>
            </div>
            <div id="ks-hist-avg-card" class="ks-kpi" title="Average wait for a bite per cast.">
              <span class="ks-kpi-lbl">Avg wait</span>
              <div><span id="ks-hist-avg-time" class="ks-kpi-val">–</span><span id="ks-hist-avg-wait" class="ks-kpi-sub"></span></div>
            </div>
          </div>
          <div id="ks-mancing-last" class="ks-card ks-card--flush ks-hist-card">
            <div class="ks-hist-empty">No catches yet today. Press Start to begin.</div>
          </div>
        </div>

        <!-- PANEL 4: SETUP (Grouped & Calm) -->
        <div id="ks-panel-settings" data-panel="settings" role="tabpanel" aria-labelledby="ks-tab-settings" style="display: none;">
          <div class="ks-card">
            <div class="ks-sec-hd"><span id="ks-opt-stop-rule-lbl">Stop when</span></div>
            <div class="ks-field-row">
              <select id="ks-opt-stop-rule" class="ks-select ks-grow" aria-labelledby="ks-opt-stop-rule-lbl" title="When Mancing stops on its own.">
                <option value="all-full" selected>${stopRuleOptionLabel("all-full", 30, 20)}</option>
                <option value="sell-full">${stopRuleOptionLabel("sell-full", 30, 20)}</option>
                <option value="bait-empty">${stopRuleOptionLabel("bait-empty", 30, 20)}</option>
              </select>
            </div>
            <div class="ks-sec-hd ks-mt-8"><span id="ks-opt-sell-method-lbl">Selling</span></div>
            <div class="ks-field-row">
              <select id="ks-opt-sell-method" class="ks-select ks-grow" aria-labelledby="ks-opt-sell-method-lbl" title="Sell every fish, or only fish at or above a minimum price.">
                <option value="all" selected>Sell all</option>
                <option value="above-min">Sell at or above a minimum, keep the rest</option>
              </select>
              <div id="ks-sell-min-wrap" class="ks-field-inline ks-shrink-0" style="display: none;">
                <input type="number" id="ks-opt-sell-min-price" class="ks-select ks-num-md" min="0" max="100" step="0.05" value="1.00" aria-label="Minimum sell price (koin)" title="Minimum sell price in koin. Example: 1.00 sells fish worth 1.00 koin or more and keeps the rest.">
                <span class="ks-aux">koin</span>
              </div>
            </div>
            <div id="ks-rod-count-wrap" class="ks-mt-8" style="display: none;">
              <div class="ks-sec-hd"><span id="ks-opt-rod-count-lbl">Rods (boats with extra rods)</span></div>
              <select id="ks-opt-rod-count" class="ks-select ks-select-full" aria-labelledby="ks-opt-rod-count-lbl" title="Rods to use. 1 saves Umpan; 2–3 get bites faster but use 2–3 Umpan per cast.">
                <option value="auto" selected>Auto (1 rod; all rods on Laut Lepas)</option>
                <option value="1">1 rod (saves Umpan)</option>
                <option value="2">2 rods</option>
                <option value="3">3 rods (fastest)</option>
              </select>
            </div>
            <div id="ks-settings-summary" class="ks-note">
              ${MESSAGE.loading}
            </div>
          </div>

          <!-- Advanced (terlipat): otomatisasi inti jarang diubah; belanja & kapal opt-in. -->
          <details class="ks-disclosure ks-disclosure--card" id="ks-settings-advanced">
            <summary>Advanced</summary>
            <!-- 7 Core Checkboxes (Line protection selalu aktif & digabung ke deskripsi Auto Gulung) -->
            <div class="ks-card">
              <div class="ks-sec-hd"><span>Core automation</span></div>
              <div class="ks-chk-grid kp-group">
                <label class="kp-row ks-chk" title="Adds human-like timing to every action (Celup, Lempar, Sentak, Gulung, catch handling) and varies click positions."><span class="kp-row__text"><span class="kp-t-label">Natural</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-natural" checked></label>
                <label class="kp-row ks-chk" title="Keeps fish in Tas when they aren't sold right away (for example after the sell quota is used)."><span class="kp-row__text"><span class="kp-t-label">Keep unsold fish</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-simpan" checked></label>
                <label class="kp-row ks-chk" title="Casts automatically: Celup in deep water, or Lempar when Just go or Bait farm uses it."><span class="kp-row__text"><span class="kp-t-label">Auto Celup</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-celup" checked></label>
                <label class="kp-row ks-chk" title="Steers the boat to a busy spot (5/5 bars) at the best depth and keeps clear of area limits."><span class="kp-row__text"><span class="kp-t-label">Autopilot</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-auto-navigasi" checked></label>
                <label class="kp-row ks-chk" title="Uses Sentak as soon as a fish bites, well within the 10-second limit."><span class="kp-row__text"><span class="kp-t-label">Auto Sentak</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-sentak" checked></label>
                <label class="kp-row ks-chk" title="Discards sea trash (like flip-flops) and sells fish when Tas is full and sell quota is left."><span class="kp-row__text"><span class="kp-t-label">Trash &amp; full Tas</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-jual-penuh" checked></label>
                <label class="kp-row ks-chk" title="Reels automatically. Line protection is always on: releases at ≥82% or in the red zone so the line won't snap, and reels again below 15% so it won't go slack."><span class="kp-row__text"><span class="kp-t-label">Auto Gulung <span class="ks-chk-hint">(with line protection)</span></span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-gulung" checked></label>
              </div>
            </div>

            <!-- Opt-in shopping & boat extras -->
            <div class="ks-card">
              <div class="ks-sec-hd"><span>Shopping &amp; boat (optional)</span></div>
              <div class="ks-chk-grid kp-group">
                <label id="ks-opt-auto-umpan-wrap" class="kp-row ks-chk" title="Off by default. Buys the selected Umpan when you run out (Bait farm always buys Cacing Laut)."><span class="kp-row__text"><span class="kp-t-label">Auto Umpan</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-auto-umpan"></label>
                <label class="kp-row ks-chk" title="Off by default. Buys the best Joran upgrade (Samudra → Tonda → Karang) and a cooler box (+Tas slots) when you have enough koin."><span class="kp-row__text"><span class="kp-t-label">Auto upgrade</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-auto-upgrade"></label>
                <label id="ks-opt-jaring-lampu-wrap" class="kp-row ks-chk" title="Casts the Jaring for free daily Umpan and turns on the boat light at night (18:30–04:30)."><span class="kp-row__text"><span class="kp-t-label">Auto Jaring &amp; night light</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-jaring-lampu" checked></label>
                <label class="kp-row ks-chk" title="Off by default. Moves sea fish from Tas to your home Kulkas whenever Tas has fish."><span class="kp-row__text"><span class="kp-t-label">Auto move to Kulkas</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-auto-kulkas"></label>
                <label class="kp-row ks-chk" title="When Tas is full, moves fish to Kulkas if it fits; otherwise eats the cheapest fish (doesn't use sell quota)."><span class="kp-row__text"><span class="kp-t-label">Keep 1 Tas slot free</span></span><input type="checkbox" role="switch" class="kp-switch" id="ks-opt-smart-tas"></label>
              </div>
            </div>
          </details>

          <div class="ks-footer-hint">${footerHint}</div>
        </div>
      </div>
    </div>`;
}

/**
 * R6.3D: tampilan workspace di luar /mancing selama Auto-Mancing menyala (state Waiting). Hanya status + Stop;
 * kontrol lain tetap di /mancing. Stop memanggil jalur Stop yang sudah ada (toggleAutoMancing(false)).
 */
export function renderMancingOffRouteMarkup(): string {
  return `
      <div class="ks-hud__stack" data-activity="mancing" id="ks-mancing-offroute">
        <div class="ks-hud__row">
          <h3 class="ks-hud__title kp-with-icon">${icon("mancing", { size: "lg" })}${MANCING_TEXT.title}</h3>
          <span class="ks-hud__badge" data-state="waiting">${EXECUTION_LABEL.waiting}</span>
        </div>
        <div class="ks-hud__status" role="status">${MANCING_TEXT.offRouteWaiting}</div>
        <div class="ks-hud__actions">
          <button type="button" id="ks-mancing-offroute-stop" class="kp-btn kp-btn--stop kp-with-icon">${icon("stop", { size: "sm" })}${MANCING_TEXT.offRouteStop}</button>
        </div>
      </div>`;
}
