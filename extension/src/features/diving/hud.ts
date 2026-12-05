// Markup HUD diving (kompas + Diving Radar) sebagai string murni tanpa DOM. Semua nilai dinamis
// melewati escapeHtml; content.ts yang memasang ke DOM dan mengikat event.
import { escapeHtml } from "../../shared/html.ts";
import type { FishSpawn, HudShell, PotensiStats, RouteMode } from "./hud-model.ts";
import { ROUTE_MODE_LABELS } from "./hud-model.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT } from "../../shared/ui-text.ts";
import { formatMilliKoin, formatRatio } from "../../shared/format.ts";
import { icon } from "../../shared/icons/icon.ts";
import { switchButton, type Tone } from "../../shared/hud-shell.ts";

/** Teks UI Diving milik fitur (CONTENT-GUIDELINES; Kerang/Mutiara/Tas/koin = istilah game). */
export const DIVING_TEXT = {
  compassLabel: "Diving compass",
  unavailable: "Open Diving in the game to use this activity. The compass stays on the game screen.",
  goToPage: "Go to Diving page",
  pickTarget: "Select a Kerang in the Diving panel",
  allPearlKerangDone: "All pearl Kerang done",
  idleStatus: MESSAGE.readyPressStart,
  copyLog: "Copy diagnostic log",
  copyManual: "Copy manually from the text box",
  logNotReady: "Log not ready. Reload the tab.",
  resetOpened: "Reset Kerang",
  /** Teks tombol saat dipersenjatai (armed confirm): konsekuensi tekan kedua. */
  resetOpenedArmed: (n: number): string => `Confirm: clear ${n} opened Kerang`,
  chainCancelled: "Auto-continue cancelled",
  forceFishHunt: "Fish only: ignoring Kerang…",
  huntRemainingFish: "Hunting the nearest remaining fish…",
  routeEmpty: "No Kerang left on this route.",
  fishHuntDone: "Fish hunt finished",
  skipped: "Skipped",
  skippedRule: "Skipped · problem location",
  retry: "Retry",
  retryLabel: (i: number): string => `Retry Kerang #${i}`,
  noHistoryToday: "No history for today yet. Open a Kerang to start.",
  historyLoadFailed: "Couldn't load today's history. Try Refresh.",
  noPearlsToday: "No Mutiara found yet today.",
  noOpeningsToday: "No Kerang opened yet today.",
  anonymous: "Anonymous",
  opened: (i: number): string => `Kerang #${i} opened`,
  skippedShell: (i: number): string => `Kerang #${i} skipped`,
  stopped: (why: string): string => `Stopped: ${why}`,
  chainCountdown: (why: string, seconds: string): string => `${why} · next in ${seconds} (press Stop to cancel)`,
  fishQuotaFull: (caught: string, tas: string): string => `Fish quota full (${caught}, Tas ${tas}). Continuing with Kerang.`,
  catchStatus: (caught: string, tas: string): string => `Caught: ${caught} · Tas: ${tas}`,
  manualTo: (i: number): string => `Manual control. Release keys to resume → Kerang #${i}`,
  recoverTo: (i: number): string => `Getting clear of a rock → Kerang #${i}`,
  avoidTo: (i: number): string => `Avoiding rocks → Kerang #${i}`,
  swimmingTo: (i: number): string => `Swimming to Kerang #${i}…`,
  readyToOpen: (i: number): string => `Ready to open Kerang #${i}`,
  /** Nilai mutiara per kategori (aturan game: langka 300 koin, biasa 100 koin). */
  pearlReward: (langka: boolean): string => (langka ? "300 koin" : "100 koin"),
  shellReward: (i: number, langka: boolean): string => `Kerang #${i} (${langka ? "300 koin" : "100 koin"})`,
  /** Lencana kategori target saat autopilot tidak berjalan (langka/biasa dari seabed.ts). */
  categoryBadge: (langka: boolean): string => (langka ? "Rare" : "Common"),
  potentialLeft: (available: number, total: number): string => `${formatRatio(available, total)} left`,
  openedCount: (opened: number, total: number): string => `Opened: ${formatRatio(opened, total)} Kerang`,
  skippedCount: (n: number): string => `Skipped: ${n} Kerang`,
  chance: (pct: number): string => `Chance: ~${pct}%`,
  mutiaraToday: (remaining: number, total: number): string => `Mutiara today: ${remaining}/${total} left`,
  historySummary: (opened: number, langka: number, biasa: number): string =>
    `Kerang opened: ${opened} · 300 koin: ${langka}/2 · 100 koin: ${biasa}/5`,
  waitingNow: (pct: number): string => `Chance a Mutiara is waiting now: ~${pct}%`,
  poolFound: (found: number, total: number): string => `Found today (all players): ${found}/${total}`,
  poolUnknown: "Server count not loaded yet. Estimate uses the tracker only.",
  trackerMismatch: (tracker: number, server: number): string =>
    `Tracker logged ${tracker} finds but the server counts ${server}. The chance uses the server count.`,
  missingFromTracker: (n: number): string => `${n} found by players without the extension (not in the tracker).`,
  expectedSpawned: (langka: number, biasa: number): string => `Expected spawned so far: 300 koin ${langka} · 100 koin ${biasa}`,
  windowRow: (langka: boolean, start: number, end: number): string =>
    `${langka ? "300 koin" : "100 koin"} · ${String(start).padStart(2, "0")}:00–${String(end).padStart(2, "0")}:00`,
  windowState: (state: "done" | "active" | "upcoming", spawnedPct: number): string =>
    (state === "done" ? "Spawned" : state === "active" ? `Open · ${spawnedPct}% spawned` : "Upcoming"),
  /** Kuota mutiara memakai tanggal layout WIB (`hari`), jadi direset 00:00 WIB. */
  resetIn: (nowMs: number): string => {
    const dayMs = 86_400_000;
    const into = (((nowMs + 7 * 3_600_000) % dayMs) + dayMs) % dayMs;
    const mins = Math.max(1, Math.ceil((dayMs - into) / 60_000));
    const h = Math.floor(mins / 60);
    return `Resets 00:00 WIB (${h > 0 ? `${h}h ${mins % 60}m` : `${mins % 60}m`})`;
  },
  scheduleHint: "Each window spawns one Mutiara at a random minute (WIB). The shared pool resets daily.",
  pearlLogRow: (user: string, langka: boolean, shellIndex: string): string =>
    `${user} · ${langka ? "300 koin" : "100 koin"} (Kerang #${shellIndex})`,
  /** Isi kerang dari tracker ("mutiara"/"kosong"); nilai lain ditampilkan apa adanya. */
  contents: (isi: string): string => (isi === "mutiara" ? "Mutiara" : isi === "kosong" ? "empty" : isi),
  /** Isi + nilai mutiara (pengganti ikon kategori lama). */
  openedContents: (isi: string, langka: boolean): string =>
    (isi === "mutiara" ? `Mutiara, ${langka ? "300 koin" : "100 koin"}` : isi === "kosong" ? "empty" : isi),
  openingRow: (user: string, shellIndex: string, isi: string): string => `${user} opened #${shellIndex} (${isi})`,
  pearlRow: (langka: boolean, user: string, shellIndex: string): string =>
    `${langka ? "300 koin" : "100 koin"} · ${user} (#${shellIndex})`,
  /** Jarak 3D ke kerang di daftar. */
  shellDist: (dist: string): string => `${dist} m`
} as const;

/** Label tombol autopilot per mode (kompas sempit, radar lebih deskriptif). */
export const AP_LABELS = {
  idle: { compass: "Start", radar: "Start autopilot to this Kerang" },
  run: { compass: "Stop", radar: "Stop autopilot" },
  wait: { compass: "Stop (waiting)", radar: "Cancel next Kerang" }
} as const;

export type ApMode = keyof typeof AP_LABELS;

/** Isi tombol autopilot: ikon start/stop (presentasi) + label polos. */
export const autopilotButtonHtml = (mode: ApMode, variant: "compass" | "radar"): string =>
  `${icon(mode === "idle" ? "start" : "stop", { size: "sm" })}<span>${AP_LABELS[mode][variant]}</span>`;

export type LiveBadge = "ready" | "running" | "waiting";
/** Lencana eksekusi radar: autopilot berjalan, jeda rantai, atau siap. */
export const liveBadge = (running: boolean, chainPending: boolean): LiveBadge =>
  running ? "running" : chainPending ? "waiting" : "ready";
export const liveBadgeText = (state: LiveBadge): string => EXECUTION_LABEL[state];

/** Umpan balik salin log diagnostik. */
export const copiedLogText = (text: string): string => MESSAGE.copiedLines(text ? text.split("\n").length : 0);

const COLLAPSE_LABEL = UI_TEXT.collapsePanel;

/** Label tetap tombol ESP/Chams (state Enabled/Disabled ditampilkan terpisah). */
export const DIVING_TOGGLE_LABELS = {
  shellEsp: "Kerang ESP",
  fishEsp: "Fish ESP",
  fishChams: "Fish Chams"
} as const;

export const COMPASS_HUD_HTML = `
      <div id="ks-compass-drag-handle" aria-hidden="true" title="Drag to move">${icon("drag")}</div>

      <div id="ks-arrow-box">
        <svg id="ks-arrow-svg" aria-hidden="true" viewBox="0 0 24 24" width="34" height="34">
          <!-- Panah Navigasi Segitiga Presisi -->
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>

      <button type="button" id="ks-compass-info" class="ks-hud__compass-info" aria-label="Open Diving panel">
        <span id="ks-compass-title">${DIVING_TEXT.pickTarget}</span>
        <span id="ks-compass-badge" class="ks-hud__badge" style="display:none;">Target</span>
        <span class="ks-hud__meta">
          <span id="ks-compass-dist">Distance: –</span>
          <span id="ks-compass-depth">Depth: –</span>
        </span>
      </button>
      <button type="button" id="ks-hud-autopilot-btn" class="ks-hud__primary kp-with-icon">${autopilotButtonHtml("idle", "compass")}</button>
    `;

/** Status awal kontrol radar (dari setelan tersimpan). */
export interface RadarHudInitial {
  /** Auto-open & Auto-continue: state sesi milik mesin (bukan dibaca dari checkbox). */
  autoOpen: boolean;
  autoChain: boolean;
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
type ToggleTone = "warn" | "safe";

function toggleRow(id: string, on: boolean, title: string, hint: string, tone?: ToggleTone): string {
  // R6.3C: preferensi biner = switch (`role="switch"`); id, `checked` dan event `change` tetap.
  return `
            <label class="kp-row ks-diving-toggle"${tone ? ` data-tone="${tone}"` : ""}>
              <span class="kp-row__text"><span class="kp-t-label">${title}</span><span class="kp-t-desc">${hint}</span></span>
              <input type="checkbox" role="switch" class="kp-switch" id="${id}" ${checked(on)}>
            </label>`;
}

/** Kunci localStorage posisi radar & kompas Diving (juga dipakai reset posisi dari popup). */
export const DIVING_RADAR_POS_KEY = "ks_hud_pos_diving_radar";
export const DIVING_COMPASS_POS_KEY = "ks_hud_pos_compass";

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
          <h2 id="ks-diving-radar-hud-title" class="ks-hud__title kp-with-icon">${icon("diving", { size: "lg" })}Diving</h2>
        </div>
        <div class="ks-hud__tools">
          <button id="ks-radar-toggle" class="ks-hud__icon" type="button" aria-label="${COLLAPSE_LABEL}" aria-controls="ks-radar-content" aria-expanded="true"></button>
        </div>
      </header>
      <div id="ks-radar-content" class="ks-hud__body">${radarBodyHtml(s)}
      </div>
    `;
}

/** Isi kontrol Diving (panel radar lama dan tampilan workspace R6.2C). */
function radarBodyHtml(s: RadarHudInitial): string {
  return `
        <div class="ks-hud__status ks-diving-live">
          <div id="ks-diving-live-action" class="ks-diving-live__text" role="status" data-idle="true">${DIVING_TEXT.idleStatus}</div>
          <span id="ks-diving-live-pill" class="ks-hud__badge" data-live="false">${liveBadgeText("ready")}</span>
        </div>

        <div class="ks-hud__tabs" role="tablist" aria-label="Diving sections">
          <button type="button" id="ks-diving-tab-main" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-main" aria-selected="true">Overview</button>
          <button type="button" id="ks-diving-tab-pearls" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-pearls" aria-selected="false">Mutiara</button>
          <button type="button" id="ks-diving-tab-fish" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-fish" aria-selected="false">Fish</button>
          <button type="button" id="ks-diving-tab-shells" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-shells" aria-selected="false">Kerang</button>
          <button type="button" id="ks-diving-tab-tracker" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-tracker" aria-selected="false">History</button>
          <button type="button" id="ks-diving-tab-settings" class="ks-hud__tab" role="tab" aria-controls="ks-diving-panel-settings" aria-selected="false">Setup</button>
        </div>

        <!-- TAB OVERVIEW: rute → target → potensi -->
        <div id="ks-diving-panel-main" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-main" style="display: block;">
          ${group("Kerang route", `
            <div class="ks-diving-seg ks-diving-seg--2">
              <button type="button" id="ks-filter-rare">${ROUTE_MODE_LABELS.langka}</button>
              <button type="button" id="ks-filter-priority">${ROUTE_MODE_LABELS.prioritas_300}</button>
              <button type="button" id="ks-filter-potensial">${ROUTE_MODE_LABELS.potensial}</button>
              <button type="button" id="ks-filter-all">${ROUTE_MODE_LABELS.all}</button>
            </div>
            <div id="ks-route-summary" class="ks-diving-summary">
              <span class="ks-diving-summary__head">Route: –</span>
              <span id="ks-route-dist" class="ks-diving-summary__metrics">–</span>
            </div>
            <button type="button" id="ks-pick-nearest" class="ks-diving-wide">Point arrow to nearest Kerang</button>`)}

          <section id="ks-target-tracker" class="ks-hud__section ks-diving-group ks-diving-target" style="display: none;">
            <h3 class="ks-diving-group__title" id="ks-target-title">Target: –</h3>
            <div class="ks-diving-target__coords" id="ks-target-coords">X: –, Z: – · Depth: –</div>
            <button type="button" id="ks-radar-autopilot-btn" class="ks-hud__primary ks-diving-wide kp-with-icon">${autopilotButtonHtml("idle", "radar")}</button>
            <div class="ks-diving-seg ks-diving-seg--2">
              <button type="button" id="ks-mark-opened">Mark opened</button>
              <button type="button" id="ks-skip-shell">Skip</button>
            </div>
            <div class="ks-diving-hint">Auto-open and auto-continue are in Setup.</div>
          </section>

          <div class="ks-diving-hint">Pearl potential, chance and spawn schedule are in the Mutiara tab.</div>
        </div>

        <!-- TAB MUTIARA: potensi → kuota hari ini → jadwal spawn → log penemu -->
        <div id="ks-diving-panel-pearls" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-pearls" style="display: none;">
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">Pearl potential <span id="ks-potensi-available-num" class="ks-diving-num">–</span></h3>
              <span id="ks-stat-total-opened" class="ks-diving-hint">Opened: –</span>
            </div>
            <div id="ks-stat-skipped" role="status" class="ks-diving-warn" hidden></div>
            <div class="ks-diving-seg ks-diving-seg--2">
              <div class="ks-diving-stat">
                <div class="ks-hud__row"><span class="ks-diving-stat__label ks-hud__tone-accent">300 koin</span><span id="ks-stat-langka-count" class="ks-diving-stat__value">– left</span></div>
                <div id="ks-stat-langka-prob" class="ks-diving-stat__sub">Chance: –</div>
              </div>
              <div class="ks-diving-stat">
                <div class="ks-hud__row"><span class="ks-diving-stat__label ks-hud__tone-warn">100 koin</span><span id="ks-stat-biasa-count" class="ks-diving-stat__value">– left</span></div>
                <div id="ks-stat-biasa-prob" class="ks-diving-stat__sub">Chance: –</div>
              </div>
            </div>
            <div id="ks-stat-waiting" class="ks-diving-stat__sub" role="status">–</div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">Today's pool</h3>
              <span id="ks-stat-mutiara-server" class="ks-diving-hint">–</span>
            </div>
            <div id="ks-pearl-pool-found" class="ks-diving-hint">–</div>
            <div id="ks-pearl-pool-note" class="ks-diving-warn" hidden></div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">Spawn schedule</h3>
              <span id="ks-pearl-reset" class="ks-diving-hint">–</span>
            </div>
            <div id="ks-pearl-schedule" class="ks-diving-list"></div>
            <div id="ks-pearl-expected" class="ks-diving-hint">–</div>
            <div class="ks-diving-hint">${DIVING_TEXT.scheduleHint}</div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">Mutiara finders</h3>
              <button type="button" id="ks-pearl-refresh-btn" class="kp-with-icon">${icon("refresh", { size: "sm" })}Refresh</button>
            </div>
            <div id="ks-tracker-pearls-list" class="ks-diving-list">${DIVING_TEXT.noPearlsToday}</div>
          </section>
        </div>

        <!-- TAB FISH: aturan buru → spawn -->
        <div id="ks-diving-panel-fish" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-fish" style="display: none;">
          ${group("Fish hunting", `
            ${toggleRow("ks-fish-hunt-check", s.fishHunt, "Hunt fish too", "Spear and hand catches; the A* path avoids rocks")}
            <div id="ks-fish-hunt-options" class="ks-diving-sub" style="display: ${s.fishHunt ? "flex" : "none"};">
              <div class="ks-diving-label">Targets</div>
              <label class="ks-diving-radio">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-near" value="near_route" ${checked(s.fishMode === "near_route")}>
                <span>Near the Kerang route</span>
              </label>
              <label class="ks-diving-radio">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-all" value="all" ${checked(s.fishMode === "all")}>
                <span>All fish (most valuable first)</span>
              </label>
              ${toggleRow("ks-fish-force-check", s.fishForce, "Fish only", "Ignore Kerang and hunt fish directly", "warn")}
              <div id="ks-fish-hunt-status" class="ks-diving-status">${DIVING_TEXT.catchStatus("0/12", "0/12")}</div>
            </div>
            <div class="ks-diving-divider"></div>
            ${toggleRow("ks-anti-rugi-check", s.antiRugi, "No-loss mode", "Hunts valuable fish when no Mutiara yet and oxygen runs low", "safe")}`)}
          <section class="ks-hud__section ks-diving-group">
            <h3 class="ks-diving-group__title">Fish spawns</h3>
            <div id="ks-fish-spawn-list" class="ks-diving-list">Waiting for fish spawn data…</div>
          </section>
          <div class="ks-diving-hint">Fish ESP and Chams are in Setup › Advanced.</div>
        </div>

        <!-- TAB KERANG -->
        <div id="ks-diving-panel-shells" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-shells" style="display: none;">
          <div class="ks-hud__row ks-diving-toolbar">
            <span class="ks-diving-hint">Shallow (&lt;18 m): always empty</span>
            <button type="button" id="ks-reset-opened-btn" data-armed="false">${DIVING_TEXT.resetOpened}</button>
          </div>
          <div id="ks-kerang-list" class="ks-diving-list ks-diving-list--tall"></div>
        </div>

        <!-- TAB HISTORY (id tracker) -->
        <div id="ks-diving-panel-tracker" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-tracker" style="display: none;">
          <section class="ks-hud__section ks-diving-group">
            <div class="ks-diving-group__head">
              <h3 class="ks-diving-group__title">Today</h3>
              <button type="button" id="ks-tracker-refresh-btn" class="kp-with-icon">${icon("refresh", { size: "sm" })}Refresh</button>
            </div>
            <div id="ks-tracker-summary" class="ks-diving-hint">${MESSAGE.loading}</div>
          </section>
          <section class="ks-hud__section ks-diving-group">
            <h3 class="ks-diving-group__title">Recent openings</h3>
            <div id="ks-tracker-recent-list" class="ks-diving-list ks-diving-list--short">${DIVING_TEXT.noOpeningsToday}</div>
          </section>
        </div>

        <!-- TAB SETUP (id settings): autopilot → gerak → advanced → diagnostics -->
        <div id="ks-diving-panel-settings" class="ks-diving-panel" role="tabpanel" aria-labelledby="ks-diving-tab-settings" style="display: none;">
          ${group("Autopilot", `
            ${toggleRow("ks-auto-open-check", s.autoOpen, "Auto-open", "Open the Kerang on arrival")}
            ${toggleRow("ks-auto-chain-check", s.autoChain, "Auto-continue", "Move on to the next Kerang (loop)")}
            ${toggleRow("ks-random-targets-check", s.randomTargets, "Random order", "Shuffle the Kerang order when auto-continuing")}`)}
          ${group("Movement", `
            <div class="ks-diving-label">Swim speed</div>
            <div class="ks-diving-seg ks-diving-seg--4" role="group" aria-label="Fish ESP filter">
              <button type="button" id="ks-swim-speed-1" data-ks-swim-speed="1">1x<small>Normal</small></button>
              <button type="button" id="ks-swim-speed-1_5" data-ks-swim-speed="1.5">1.5x<small>Safe</small></button>
              <button type="button" id="ks-swim-speed-2" data-ks-swim-speed="2">2x<small>Fast</small></button>
              <button type="button" id="ks-swim-speed-3" data-ks-swim-speed="3">3x<small>Turbo</small></button>
            </div>
            ${toggleRow("ks-humanize-check", s.humanize, "Human-like movement", "Slight heading wobble and occasional pauses")}
            ${toggleRow("ks-teleport-check", s.teleport, "Instant teleport", "Jumps straight to the target. Risky.", "warn")}`)}
          <details class="ks-hud__section ks-diving-group" id="ks-diving-advanced">
            <summary>Advanced</summary>
            <h3 class="ks-diving-group__title">Visual</h3>
            ${toggleRow("ks-route-3d-check", s.route3D, "3D route line", "Draws the red A* path in the sea")}
            <div class="kp-group">
              ${switchButton("ks-shell-esp2d", DIVING_TOGGLE_LABELS.shellEsp, false)}
              ${switchButton("ks-fish-esp2d", DIVING_TOGGLE_LABELS.fishEsp, false)}
              ${switchButton("ks-fish-chams3d", DIVING_TOGGLE_LABELS.fishChams, false)}
            </div>
            <div class="ks-diving-label">Fish ESP filter</div>
            <div class="ks-diving-seg ks-diving-seg--4" role="group" aria-label="Fish ESP filter">
              <button type="button" id="ks-fish-wh-flt-all" data-fish-flt="all" aria-pressed="true">All</button>
              <button type="button" id="ks-fish-wh-flt-tombak" data-fish-flt="tombak" aria-pressed="false">Spear</button>
              <button type="button" id="ks-fish-wh-flt-tangan" data-fish-flt="tangan" aria-pressed="false">Hand</button>
              <button type="button" id="ks-fish-wh-flt-mahal" data-fish-flt="mahal" aria-pressed="false">Valuable</button>
            </div>
          </details>
          <div class="ks-diving-hint"><b class="ks-hud__tone-danger kp-with-icon">${icon("warning", { size: "sm" })}Shark:</b> safe at &lt; 6 m depth. Autopilot switches to a safer Kerang when a shark appears.</div>
          <details class="ks-hud__section ks-diving-group" id="ks-diving-diagnostics">
            <summary>Diagnostics</summary>
            <button type="button" id="ks-copy-log-btn" class="ks-diving-wide">${DIVING_TEXT.copyLog}</button>
          </details>
        </div>`;
}

/** Tampilan workspace Diving (R6.2C): kontrol panel radar tanpa header/lipat; kompas tetap di layar game. */
export function divingViewHtml(s: RadarHudInitial): string {
  return `
      <div class="ks-hud__stack" data-activity="diving" id="ks-diving-view">
        <div class="ks-hud__row">
          <h3 id="ks-diving-radar-hud-title" class="ks-hud__title kp-with-icon">${icon("diving", { size: "lg" })}Diving</h3>
        </div>
        <div id="ks-radar-content">${radarBodyHtml(s)}
        </div>
      </div>`;
}

/** Daftar spawn ikan (data dunia halaman, di-escape). */
export function fishSpawnListHtml(spawns: readonly FishSpawn[]): string {
  const totalSpawn = spawns.reduce((acc, s) => acc + (s.total || 0), 0);
  const totalSisa = spawns.reduce((acc, s) => acc + (s.sisa || 0), 0);
  const rows = spawns.map((s) => {
    // jualMilli = milli-koin server (dibagi 1000 oleh formatMilliKoin).
    const koin = formatMilliKoin(s.jualMilli);
    return `<div class="ks-diving-spawn"><span>${escapeHtml(s.nama)} <span class="ks-hud__tone-warn">(${escapeHtml(koin)})</span></span><span class="${s.sisa > 0 ? "ks-hud__tone-ok" : "ks-diving-dim"}">${escapeHtml(s.sisa)}/${escapeHtml(s.total)}</span></div>`;
  }).join("");
  return `<div class="ks-diving-spawn__total">Fish left: ${escapeHtml(formatRatio(totalSisa, totalSpawn))}</div>${rows}`;
}

export const targetTitleText = (k: HudShell): string =>
  `Target: Kerang #${k.i} (${k.kategori === "langka" ? "rare, 300 koin" : k.kategori === "biasa" ? "100 koin" : "shallow, empty"})`;

export const targetCoordsHtml = (k: HudShell): string => `
        X: <b>${escapeHtml(k.x)}</b>, Z: <b>${escapeHtml(k.z)}</b> · Depth: <b>${escapeHtml(k.d)} m</b>
      `;

/** Label tombol filter rute dengan jumlah kerang tersisa. */
export function filterButtonHtml(stats: PotensiStats): Record<"ks-filter-rare" | "ks-filter-priority" | "ks-filter-potensial" | "ks-filter-all", string> {
  return {
    "ks-filter-rare": `${ROUTE_MODE_LABELS.langka} (<b>${stats.langkaAvailable}</b>)`,
    "ks-filter-priority": `${ROUTE_MODE_LABELS.prioritas_300} (<b>${stats.availablePotensi}</b>)`,
    "ks-filter-potensial": `${ROUTE_MODE_LABELS.potensial} (<b>${stats.availablePotensi}</b>)`,
    "ks-filter-all": `${ROUTE_MODE_LABELS.all} (<b>${stats.totalAvailable}</b>)`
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
  const cell = (label: string, value: string): string =>
    `<span class="ks-diving-metric"><span class="ks-diving-metric__label">${label}</span><span class="ks-diving-metric__value">${value}</span></span>`;
  const cells = [cell("Distance", `~${distStr} m`)];
  if (r.eta && r.activeCount > 0) {
    cells.push(cell("ETA", `~${escapeHtml(r.eta.text)}`));
    if (!r.teleport) cells.push(cell("Speed", `${escapeHtml(r.eta.effectiveSpeedMps)} m/s`));
  }
  return `<span class="ks-diving-summary__head">${ROUTE_MODE_LABELS[r.mode]}: <b>${r.activeCount}</b> Kerang</span>`
    + `<span class="ks-diving-summary__metrics">${cells.join("")}</span>`;
}

export const compassIdleDistHtml = (stats: PotensiStats): string => `Pearl Kerang left: <b>${stats.availablePotensi}</b>`;
export const compassIdleDepthHtml = (stats: PotensiStats): string =>
  `300 koin: <b>${stats.langkaAvailable}</b> · 100 koin: <b>${stats.biasaAvailable}</b>`;
export const compassDistHtml = (dist3D: number): string => `Distance: <b>${dist3D.toFixed(1)} m</b>`;

/** Petunjuk kedalaman kompas: teks + tone (warna lewat `data-tone` di hud.css). */
export function compassDepth(dd: number, targetD: number): { html: string; tone: Tone } {
  const d = escapeHtml(targetD);
  if (dd > 1.2) return { html: `Down <b>${dd.toFixed(1)} m</b> (target ${d} m)`, tone: "info" };
  if (dd < -1.2) return { html: `Up <b>${Math.abs(dd).toFixed(1)} m</b> (target ${d} m)`, tone: "warn" };
  return { html: `Depth OK (<b>${d} m</b>)`, tone: "ok" };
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

export type KerangItemState = "selected" | "opened" | "skipped" | "open";

/** State tampilan baris kerang; warna & coretan dari `data-state`/`data-kategori` di hud.css. */
export const kerangItemState = (r: KerangItemInput): KerangItemState =>
  r.selected ? "selected" : r.opened ? "opened" : r.skipped ? "skipped" : "open";

export function kerangItemHtml(r: KerangItemInput): string {
  const { k } = r;
  const rankBadge = r.rank ? `<span class="ks-diving-rank">#${r.rank}</span>` : "";
  return `
        <span class="ks-diving-item__head">
          <span class="ks-diving-item__name">${rankBadge}Kerang #${k.i}</span>
          <span class="ks-dist-val ks-diving-item__dist">${escapeHtml(DIVING_TEXT.shellDist(r.dist))}</span>
        </span>
        <span class="ks-diving-item__line ks-hud__strong">${escapeHtml(k.labelKategori)}</span>
        <span class="ks-diving-item__line ks-hud__tone-muted">X: ${escapeHtml(k.x)}, Z: ${escapeHtml(k.z)} (depth ${escapeHtml(k.d)} m)</span>
      `;
}
