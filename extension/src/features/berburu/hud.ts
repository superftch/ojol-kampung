// KampungSebelah - Berburu: markup & render HUD Radar Berburu (presentasi).
// Fungsi di sini hanya menyusun HTML / menggambar ke canvas dari data yang sudah divalidasi;
// state dan pengikatan event ada di content.ts. Teks yang berasal dari dunia halaman di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import { formatDuration, formatKoinCompact } from "../../shared/format.ts";
import { EXECUTION_LABEL, UI_TEXT } from "../../shared/ui-text.ts";
import { switchButton } from "../../shared/hud-shell.ts";
import { overlayControlMarkup } from "../../shared/workspace/overlay.ts";
import {
  SOUND_LEVEL_LABEL,
  berburuEconomy,
  computeRelativeDirection,
  filterAnimals,
  getSoundLevel,
  isUnreachable,
  satwaEconomy,
  summarizeAnimalStatuses,
  type BerburuAnimal,
  type BerburuSnapshot,
  PLAN_KEYS,
  TARGET_JENIS,
  TARGET_KEYS,
  speciesCap,
  type DailyQuota,
  type HuntBudget,
  type HuntingPlan,
  type PlanDraft,
  type PlanMode,
  type TargetCounts
} from "./engine.ts";

export const BERBURU_HUD_ID = "ks-berburu-hud";
/** Jangkauan radar mini (m); juga ditampilkan di bilah overlay. */
export const RADAR_RANGE_M = 110;
/** Overlay radar (R6.3B): id DOM, kunci posisi (terdaftar di hud-registry) dan kunci preferensi visibilitas. */
export const BERBURU_RADAR_OVERLAY_ID = "ks-berburu-radar-overlay";
export const BERBURU_RADAR_POS_KEY = "ks_hud_pos_berburu_radar";
export const BERBURU_RADAR_VISIBLE_KEY = "ks_berburu_radar_visible";

/**
 * Label tetap kontrol biner. R6.3C: Auto-hunt adalah aksi eksekusi (tombol Start/Stop); sisanya preferensi biner
 * yang tampil sebagai baris switch. Semuanya tetap tombol `aria-pressed` dengan id dan pengikat yang sama.
 */
export const TOGGLE_LABELS = {
  autoHunt: "Auto-hunt",
  autoAim: "Auto-aim",
  autoShoot: "Auto-shoot",
  autoAmbil: "Auto-take",
  esp2d: "ESP 2D",
  chams3d: "Chams 3D"
} as const;

export type ToggleKey = keyof typeof TOGGLE_LABELS;

/** Label tombol aksi Auto-hunt: menyebut aksi berikutnya, status eksekusi tetap di lencana dan baris status. */
export const autoHuntText = (on: boolean): string => `${on ? BERBURU_TEXT.stopHunt : BERBURU_TEXT.startHunt}`;

/** Teks HUD Berburu (English, docs/CONTENT-GUIDELINES.md). Harga Berburu sudah dalam koin (jual_milli ÷ 1000). */
export const BERBURU_TEXT = {
  title: "Berburu",
  startHunt: "Start Auto-hunt",
  stopHunt: "Stop Auto-hunt",
  assists: "Assists",
  unavailable: "Open Berburu in the game to use this activity. Its controls stay here while Auto-hunt is on.",
  waitingForest: "Waiting for the forest…",
  noAnimalsInFilter: "No animals match this filter.",
  compassReady: "Radar ready",
  compassNoTarget: "No target animals",
  statusReady: `${EXECUTION_LABEL.ready} · manual control`,
  statusWaiting: `${EXECUTION_LABEL.waiting} for the forest · enter it or start practice`,
  statusRunning: EXECUTION_LABEL.running,
  statusStopped: `${EXECUTION_LABEL.stopped} · manual control`,
  stoppedEsc: `${EXECUTION_LABEL.stopped} manually (Esc)`,
  manualHeld: "Paused for manual control (WASD). Resumes when you release the keys.",
  resumingSoon: "Resuming shortly…",
  takeCooldown: (seconds: number): string => `Take cooldown (${formatDuration(seconds * 1000)})…`,
  tooFast: "Too fast. Waiting 8s…",
  planToggle: "Hunt planner",
  plannerLabel: "Planner",
  modeBest: "Best value",
  modeCustom: "Custom",
  modeBestHint: "Fills today's remaining quota with the most valuable animals, within each animal's forest limit.",
  todayQuota: (left: number): string => `Daily quota · ${left} left to hunt`,
  noneLeft: "None left in forest",
  caughtNoneLeft: (n: number): string => `${n} caught · none left`,
  notPlanned: "Not planned",
  caughtOf: (caught: number, target: number): string => `${caught} of ${target} caught`,
  caughtDone: (caught: number, target: number): string => `${caught} of ${target} · done`,
  progressLabel: "Hunt progress",
  sellValue: (n: number): string => `Sell value · ${n} ${n === 1 ? "animal" : "animals"}`,
  permit: "Permit",
  permitPaid: "Paid",
  ammoCost: (n: number): string => `Ammo · ${n} ${n === 1 ? "bullet" : "bullets"}`,
  estProfit: "Estimated profit",
  estLoss: "Estimated loss",
  maxCount: (n: number): string => `max ${n}`,
  planNone: "Nothing left to hunt today.",
  filterAll: "All",
  filterLabel: "Animal filter",
  cocking: "Cocking",
  loaded: "Ready",
  empty: "Empty",
  dead: "Dead",
  charging: "Charging",
  fleeing: "Fleeing",
  alert: "Alert",
  calm: "Calm",
  locked: "Locked",
  inRange: "In range",
  tooFar: "Too far",
  acrossRiver: "Across river",
  acrossRiverHint: "Across the river: can't be reached",
  aimAt: (name: string): string => `Aim at ${name}`,
  walkTo: (name: string): string => `Walk to ${name}`,
  chargeAlert: (name: string, dist: number | undefined): string => `${name} is charging (${dist ?? "?"}m). Dodge sideways!`,
  fellAlert: "You fell. Waiting to recover…",
  nearest: (name: string, dist: number | undefined, dir: string): string => `Nearest: ${name} (${dist ?? "?"}m) · ${dir}`,
  ammo: "Ammo",
  wind: "Wind",
  stance: "Stance",
  noise: "Noise",
  animals: "Animals",
  inBushes: "in bushes",
  inWater: "in water",
  alertCount: (n: number): string => `${n} alert`,
  fleeingCount: (n: number): string => `${n} fleeing`,
  chargingCount: (n: number): string => `${n} charging`,
  calmCount: (n: number): string => `${n} calm`,
  carcassReady: "Ready to take",
  noLineOfSight: "No line of sight",
  radarTitle: "Radar",
  radarLabel: "Berburu radar",
  radarCanvasLabel: "Berburu radar: animals around you, facing up. The animal list in the workspace shows the same targets.",
  radarHintShown: "Visible · drag to move",
  radarHintContext: "Shows in the hunting forest",
  radarHintHidden: "Hidden",
  nearestShort: (name: string, dist: number | undefined): string => `${name} · ${dist ?? "?"} m`
} as const;

export interface HudToggles {
  autoHunt: boolean;
  autoAim: boolean;
  autoShoot: boolean;
  autoAmbil: boolean;
  esp2d: boolean;
  chams3d: boolean;
}

function toggleButton(id: string, key: ToggleKey, on: boolean): string {
  return switchButton(id, TOGGLE_LABELS[key], on);
}

/** Markup awal HUD (isi #ks-berburu-hud). Angka rencana sudah dinormalisasi parseSavedPlan. */
export function hudMarkup(planDraft: PlanDraft, toggles: HudToggles): string {
  return `
        <header id="ks-berburu-hdr" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-berburu-hud-title" class="ks-hud__title kp-with-icon">${icon("berburu", { size: "lg" })}${BERBURU_TEXT.title}</h2>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-berburu-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-berburu-body" aria-expanded="true"></button>
          </div>
        </header>${hudBodyMarkup(planDraft, toggles, { bodyClass: "ks-hud__body", listClass: "ks-hud__scroll" })}`;
}

/**
 * Isi kontrol Berburu (bersama panel lama dan tampilan workspace R6.2C). Di workspace daftar satwa tidak
 * menggulir sendiri: tampilan aktivitas sudah satu wadah gulir (L-01).
 */
export function hudBodyMarkup(planDraft: PlanDraft, toggles: HudToggles, opts: { bodyClass: string; listClass: string; overlay?: boolean }): string {
  const num = (v: number): string => escapeHtml(String(v));
  const eco = berburuEconomy();
  // Nama satwa = nama game (SATWA_ECONOMY); harga jual sudah dalam koin.
  const satwaLabel = (jenis: string, extra = ""): string => {
    const s = satwaEconomy(jenis);
    return s ? `${s.nama} (${formatKoinCompact(s.jualKoin)}${extra})` : jenis;
  };
  return `
        <div id="ks-berburu-body" class="${opts.bodyClass}" style="display:flex;">
          <div id="ks-berburu-alert" class="ks-hud__alert" role="alert" hidden></div>
          <div class="ks-bb-radar-wrap"${opts.overlay ? ' data-overlay="true"' : ""}>
            ${opts.overlay ? "" : `<canvas id="ks-berburu-radar" width="116" height="116"></canvas>`}
            <div class="ks-bb-readout">
              <div id="ks-berburu-stats" hidden></div>
              <div id="ks-berburu-compass" class="ks-hud__ellipsis ks-hud__tone-accent" hidden>${BERBURU_TEXT.compassReady}</div>
              <div id="ks-berburu-autostatus" class="ks-hud__ellipsis" aria-live="polite">${BERBURU_TEXT.statusWaiting}</div>
            </div>
          </div>
          <div class="ks-bb-card">
            <button type="button" id="ks-bb-plan-toggle" aria-controls="ks-bb-plan-body" aria-expanded="false">
              <span>${escapeHtml(BERBURU_TEXT.planToggle)} · <span id="ks-bb-plan-mode-label">${escapeHtml(modeLabel(planDraft.mode))}</span></span>
              <span id="ks-bb-plan-badge" class="ks-hud__tone-ok"></span>
            </button>
            <div id="ks-bb-progress" class="ks-hud__small" role="status" aria-label="${BERBURU_TEXT.progressLabel}"></div>
            <div id="ks-bb-plan-body" style="display:none;">
              <div class="kp-seg kp-seg--buttons" role="group" aria-label="${BERBURU_TEXT.plannerLabel}">
                ${(["best", "custom"] as const).map((m) => `<button type="button" class="ks-bb-mode" data-mode="${m}" aria-pressed="${planDraft.mode === m}">${escapeHtml(modeLabel(m))}</button>`).join("")}
              </div>
              <div id="ks-bb-plan-best-hint" class="ks-hud__small ks-hud__tone-muted"${planDraft.mode === "best" ? "" : " hidden"}>${escapeHtml(BERBURU_TEXT.modeBestHint)}</div>
              <div id="ks-bb-plan-custom" class="ks-bb-plan-custom"${planDraft.mode === "custom" ? "" : " hidden"}>
                <div class="ks-bb-plan-grid">
                  ${PLAN_KEYS.map((k) => `<label class="ks-hud__field">
                    <span>${escapeHtml(satwaLabel(TARGET_JENIS[k]))} <small id="ks-bb-plan-max-${k}" class="ks-hud__tone-muted"></small></span>
                    <input id="ks-bb-plan-${k}" type="number" min="0" max="${eco.kuotaHarianWarga}" value="${num(planDraft[k])}" class="ks-bb-num" inputmode="numeric">
                  </label>`).join("")}
                </div>
              </div>
              <div id="ks-bb-plan-summary" class="ks-hud__panel"></div>
            </div>
          </div>
          <div class="ks-bb-filters kp-seg kp-seg--buttons" role="group" aria-label="${BERBURU_TEXT.filterLabel}">
            <button type="button" class="ks-bb-flt" data-flt="all">${BERBURU_TEXT.filterAll}</button>
            <button type="button" class="ks-bb-flt" data-flt="celeng">Celeng</button>
            <button type="button" class="ks-bb-flt" data-flt="babi">Babi</button>
            <button type="button" class="ks-bb-flt" data-flt="ayam">Ayam</button>
          </div>
          <button type="button" id="ks-bb-autohunt" class="ks-hud__primary" aria-pressed="${toggles.autoHunt}"${toggles.autoHunt ? ' data-action="stop"' : ""}>${autoHuntText(toggles.autoHunt)}</button>
          ${opts.overlay ? overlayControlMarkup("ks-berburu") : ""}
          <div class="ks-bb-toggles kp-group" role="group" aria-label="${BERBURU_TEXT.assists}">
            ${toggleButton("ks-bb-autoaim", "autoAim", toggles.autoAim)}
            ${toggleButton("ks-bb-autoshoot", "autoShoot", toggles.autoShoot)}
            ${toggleButton("ks-bb-autoambil", "autoAmbil", toggles.autoAmbil)}
            ${toggleButton("ks-bb-esp2d", "esp2d", toggles.esp2d)}
            ${toggleButton("ks-bb-chams3d", "chams3d", toggles.chams3d)}
          </div>
          <div id="ks-berburu-list"${opts.listClass ? ` class="${opts.listClass}"` : ""}></div>
        </div>
      `;
}

export const modeLabel = (mode: PlanMode): string => mode === "best" ? BERBURU_TEXT.modeBest : BERBURU_TEXT.modeCustom;

/**
 * Progres buruan (isi #ks-bb-progress): meter jatah harian, lalu satu baris per satwa dengan status teks
 * (tertangkap/target, selesai, stok hutan habis); tidak hanya warna.
 */
export function planProgressHtml(forest: Readonly<TargetCounts>, today: Readonly<TargetCounts>, quota: DailyQuota | null | undefined, budget: HuntBudget): string {
  const perDay = quota?.perHari ?? berburuEconomy().kuotaHarianWarga;
  const doneToday = Math.min(perDay, quota ? quota.hariIni : TARGET_KEYS.reduce((n, k) => n + today[k], 0));
  const ratio = perDay > 0 ? doneToday / perDay : 1;
  const meter = `<div class="kp-meter" data-level="${doneToday >= perDay ? "warn" : "ok"}">
      <span class="kp-t-desc">${escapeHtml(BERBURU_TEXT.todayQuota(budget.total))}</span>
      <span class="kp-meter__value">${doneToday}/${perDay}</span>
      <span class="kp-meter__track"><span class="kp-meter__fill" style="--value:${ratio.toFixed(3)}"></span></span>
    </div>`;
  const rows = TARGET_KEYS.filter((k) => PLAN_KEYS.includes(k) || forest[k] > 0).map((k) => {
    const name = satwaEconomy(TARGET_JENIS[k])?.nama ?? k;
    const caught = forest[k];
    const target = budget.plan[k];
    const capped = budget.capped[k] && speciesCap(k) !== Infinity && budget.remaining[k] === 0 && caught < speciesCap(k);
    let text: string;
    let tone = "";
    if (capped) { text = caught > 0 ? BERBURU_TEXT.caughtNoneLeft(caught) : BERBURU_TEXT.noneLeft; tone = "ks-hud__tone-warn"; }
    else if (target === 0) { text = BERBURU_TEXT.notPlanned; tone = "ks-hud__tone-muted"; }
    else if (budget.remaining[k] === 0) { text = BERBURU_TEXT.caughtDone(caught, target); tone = "ks-hud__tone-ok"; }
    else text = BERBURU_TEXT.caughtOf(caught, target);
    return `<dt>${escapeHtml(name)}</dt><dd${tone ? ` class="${tone}"` : ""}>${escapeHtml(text)}</dd>`;
  }).join("");
  return `${meter}<dl class="kp-kv ks-bb-animals">${rows}</dl>`;
}

/** Kelas warna (token) untuk nilai profit. */
export const profitTone = (netProfit: number): string =>
  netProfit > 0 ? "ks-hud__tone-ok" : netProfit < 0 ? "ks-hud__tone-danger" : "ks-hud__tone-warn";

/** Nilai sudah dalam koin: "+44.5 koin" / "−2.1 koin" / "0 koin". */
export const profitBadge = (netProfit: number): string => `${netProfit > 0 ? "+" : ""}${formatKoinCompact(netProfit)}`;

/** Ringkasan biaya & hasil (isi #ks-bb-plan-summary); jumlah per satwa ada di baris progres. */
export function planSummaryHtml(plan: HuntingPlan, extra: { notice?: string | null; permitActive?: boolean } = {}): string {
  const warn = (text: string): string =>
    `<div class="ks-hud__small ks-hud__tone-warn ks-bb-sum-warn kp-with-icon">${icon("warning", { size: "sm" })}<span>${escapeHtml(text)}</span></div>`;
  // Tidak ada yang bisa diburu (jatah harian habis, batas tercapai): tampilkan alasannya saja.
  if (plan.totalTarget === 0) return warn(extra.notice ?? BERBURU_TEXT.planNone);
  const tone = profitTone(plan.netProfit);
  const firstWarning = plan.warnings[0];
  return `<dl class="kp-kv ks-bb-plan-kv">
      <dt>${BERBURU_TEXT.sellValue(plan.totalTarget)}</dt><dd>${formatKoinCompact(plan.omzetKoin)}</dd>
      <dt>${BERBURU_TEXT.permit}</dt><dd>${extra.permitActive ? BERBURU_TEXT.permitPaid : formatKoinCompact(plan.biayaIzin)}</dd>
      <dt>${BERBURU_TEXT.ammoCost(plan.estimasiPeluru)}</dt><dd>${formatKoinCompact(plan.biayaPeluru)}</dd>
      <dt class="ks-bb-sum-total">${plan.netProfit < 0 ? BERBURU_TEXT.estLoss : BERBURU_TEXT.estProfit}</dt><dd class="ks-bb-sum-total ks-bb-profit ${tone}">${profitBadge(plan.netProfit)}</dd>
    </dl>${firstWarning !== undefined ? warn(firstWarning) : ""}`;
}

export const EMPTY_LIST_HTML = `<div class="ks-hud__meta ks-bb-empty">${BERBURU_TEXT.noAnimalsInFilter}</div>`;

/** Statistik pemain (isi #ks-berburu-stats) untuk snapshot siap. */
export function statsHtml(snap: BerburuSnapshot): string {
  const st = snap.state || {};
  const windSpeed = (snap.wind?.laju || 0).toFixed(1);
  const kokangTxt = st.kokang != null ? BERBURU_TEXT.cocking : ((st.peluru ?? NaN) > 0 ? BERBURU_TEXT.loaded : BERBURU_TEXT.empty);
  const soundLevel = getSoundLevel(st.suara);
  const soundTone =
    soundLevel === "Berisik" ? "ks-hud__tone-danger" :
    soundLevel === "Terdengar" ? "ks-hud__tone-warn" :
    soundLevel === "Pelan" ? "ks-hud__tone-accent" : "ks-hud__tone-ok";
  const coverTag = st.diSemak ? ` · ${BERBURU_TEXT.inBushes}` : st.diAir ? ` · ${BERBURU_TEXT.inWater}` : "";
  const animalSummary = summarizeAnimalStatuses(snap.animals);
  const statusSummaryParts: string[] = [];
  if (animalSummary.waspada > 0) statusSummaryParts.push(BERBURU_TEXT.alertCount(animalSummary.waspada));
  if (animalSummary.kabur > 0) statusSummaryParts.push(BERBURU_TEXT.fleeingCount(animalSummary.kabur));
  if (animalSummary.seruduk > 0) statusSummaryParts.push(BERBURU_TEXT.chargingCount(animalSummary.seruduk));
  const statusSummaryTxt = statusSummaryParts.length > 0 ? statusSummaryParts.join(" · ") : BERBURU_TEXT.calmCount(animalSummary.tenang);

  return `
        <div>${BERBURU_TEXT.ammo} <b>${st.peluru ?? 0}</b> · ${kokangTxt}</div>
        <div>${BERBURU_TEXT.wind} <b>${windSpeed} m/s</b> · ${BERBURU_TEXT.stance} ${escapeHtml(st.sikap || "–")}</div>
        <div>${BERBURU_TEXT.noise} <b class="${soundTone}">${SOUND_LEVEL_LABEL[soundLevel]}</b> (${Math.round(st.suara || 0)}m${coverTag})</div>
        <div>${BERBURU_TEXT.animals} <b>${statusSummaryTxt}</b></div>
      `;
}

/** Satwa yang ditampilkan: bangkai dulu (untuk diambil), lalu satwa hidup sesuai filter terdekat; maks 8. */
export function displayAnimals(animals: readonly BerburuAnimal[], filter: string): BerburuAnimal[] {
  const corpses = animals.filter((a) => !a.hidup);
  const living = filterAnimals(animals, filter)
    .filter((a) => a.hidup)
    .sort((a, b) => (a.dist ?? NaN) - (b.dist ?? NaN));
  return [...corpses, ...living].slice(0, 8);
}

function animalRowHtml(a: BerburuAnimal): string {
  const eco = satwaEconomy(a.jenis) || { jualKoin: 0 };
  const dir = computeRelativeDirection(a.relAngle || 0);
  const waspadaPct = (a.waspada ?? NaN) > 0 ? ` ${Math.round((a.waspada ?? 0) * 100)}%` : "";
  const speedTag = a.hidup && (a.laju || 0) > 0.3 ? ` · ${a.laju}m/s` : "";
  const statusBadge = !a.hidup
    ? `<b class="ks-hud__tone-ok">${BERBURU_TEXT.dead}</b>`
    : a.keadaan === "seruduk"
    ? `<b class="ks-hud__tone-danger">${BERBURU_TEXT.charging}</b>`
    : a.keadaan === "kabur"
    ? `<span class="ks-hud__tone-warn">${BERBURU_TEXT.fleeing}${speedTag}</span>`
    : a.keadaan === "waspada"
    ? `<span class="ks-hud__tone-warn">${BERBURU_TEXT.alert}${waspadaPct}${speedTag}</span>`
    : `<span class="ks-hud__tone-muted">${BERBURU_TEXT.calm}${speedTag}</span>`;

  const losIcon = !a.hidup
    ? BERBURU_TEXT.carcassReady
    : a.los
    ? ((a.energiSampai ?? NaN) >= (a.energiKepala ?? NaN)
        ? (typeof a.aimErr === "number" && a.aimErr <= 0.008 ? BERBURU_TEXT.locked : BERBURU_TEXT.inRange)
        : BERBURU_TEXT.tooFar)
    : BERBURU_TEXT.noLineOfSight;
  const aimLabel = escapeHtml(BERBURU_TEXT.aimAt(String(a.nama)));
  const walkLabel = escapeHtml(BERBURU_TEXT.walkTo(String(a.nama)));
  const reachTag = isUnreachable(a)
    ? ` · <span class="ks-hud__tone-accent" title="${BERBURU_TEXT.acrossRiverHint}">${BERBURU_TEXT.acrossRiver}${a.hidup && typeof a.reachDist === "number" ? ` ${Math.round(a.reachDist)}m` : ""}</span>`
    : "";

  return `
            <div class="ks-bb-animal">
              <div class="ks-bb-animal__main">
                <div class="ks-bb-animal__name ks-hud__ellipsis">
                  ${escapeHtml(String(a.nama))} <span class="ks-hud__tone-ok">(${formatKoinCompact(eco.jualKoin)})</span>
                </div>
                <div class="ks-hud__small ks-hud__tone-muted">
                  <b>${a.dist}m</b> · ${dir} · ${statusBadge} · ${losIcon}${reachTag}
                </div>
              </div>
              <div class="ks-bb-animal__actions">
                ${a.hidup ? `<button class="ks-bb-aim-one" data-id="${a.i}" aria-label="${aimLabel}" title="${aimLabel}">${icon("target", { size: "sm" })}</button>` : ""}
                <button class="ks-bb-walk-one" data-x="${a.x}" data-z="${a.z}" data-dead="${!a.hidup}" aria-label="${walkLabel}" title="${walkLabel}">${icon("navigation", { size: "sm" })}</button>
              </div>
            </div>
          `;
}

/** Daftar satwa (isi #ks-berburu-list). */
export function animalListHtml(list: readonly BerburuAnimal[]): string {
  return list.length === 0 ? EMPTY_LIST_HTML : list.map(animalRowHtml).join("");
}

/** Teks peringatan (#ks-berburu-alert), atau null bila disembunyikan. */
export function alertText(snap: BerburuSnapshot): string | null {
  const chargingBoar = (snap.animals || []).find((a) => a.keadaan === "seruduk");
  if (chargingBoar) {
    return BERBURU_TEXT.chargeAlert(chargingBoar.nama || "Babi hutan", chargingBoar.dist);
  }
  if (snap.state?.jatuh) return BERBURU_TEXT.fellAlert;
  return null;
}

/** HTML peringatan (#ks-berburu-alert): ikon peringatan (dekoratif) + teks ter-escape. */
export const alertHtml = (text: string): string => `${icon("warning", { size: "sm" })}<span>${escapeHtml(text)}</span>`;

/** Warna titik radar untuk satwa (kanvas fungsional; arti juga tampil sebagai teks di daftar). */
export function radarColor(a: BerburuAnimal): string {
  if (!a.hidup) return "#4ade80"; // design-allow: functional radar canvas dot (carcass)
  if (a.keadaan === "seruduk") return "#ef4444"; // design-allow: functional radar canvas dot (charging)
  if (a.jenis === "celeng") return "#f97316"; // design-allow: functional radar canvas dot (species)
  if (a.jenis === "babi-hutan") return "#c084fc"; // design-allow: functional radar canvas dot (species)
  if (a.jenis === "ayam-hutan") return "#facc15"; // design-allow: functional radar canvas dot (species)
  return "#94a3b8"; // design-allow: functional radar canvas dot (other species)
}

/** Bagian CanvasRenderingContext2D yang dipakai radar (memudahkan uji dengan canvas tiruan). */
export type RadarContext = Pick<CanvasRenderingContext2D,
  "clearRect" | "beginPath" | "arc" | "stroke" | "moveTo" | "lineTo" | "closePath" | "fill"> & {
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
};

/** Gambar radar mini: cincin, kerucut pandang, titik satwa (filter + bangkai), cincin target terkunci. */
export function drawRadar(
  ctx: RadarContext,
  w: number,
  h: number,
  snap: BerburuSnapshot | null,
  filter: string,
  lockedId: number | null
): void {
  const cx = w / 2;
  const cy = h / 2;
  const maxRange = RADAR_RANGE_M;
  const rMax = w / 2 - 4;

  ctx.clearRect(0, 0, w, h);

  // Concentric radar rings
  ctx.strokeStyle = "rgba(74, 222, 128, 0.2)"; // design-allow: functional radar canvas rings
  ctx.lineWidth = 1;
  for (const frac of [0.33, 0.66, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rMax * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Crosshair lines
  ctx.beginPath();
  ctx.moveTo(cx, 4);
  ctx.lineTo(cx, h - 4);
  ctx.moveTo(4, cy);
  ctx.lineTo(w - 4, cy);
  ctx.stroke();

  // Player FOV cone (pointing UP)
  ctx.fillStyle = "rgba(74, 222, 128, 0.14)"; // design-allow: functional radar canvas view cone
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, rMax, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
  ctx.closePath();
  ctx.fill();

  // Player dot
  ctx.fillStyle = "#4ade80"; // design-allow: functional radar canvas player dot
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();

  if (!snap || !snap.ready || !Array.isArray(snap.animals)) return;

  const list = filterAnimals(snap.animals, filter);
  const corpses = snap.animals.filter((a) => !a.hidup);
  const allDots = [...list.filter((a) => a.hidup), ...corpses];

  for (const a of allDots) {
    const clampedDist = Math.min(maxRange, a.dist || 0);
    const r = (clampedDist / maxRange) * rMax;
    // relAngle > 0 means left of facing; in canvas UP is -PI/2, left is -PI/2 - relAngle
    const screenAngle = -Math.PI / 2 - (a.relAngle || 0);
    const px = cx + Math.cos(screenAngle) * r;
    const py = cy + Math.sin(screenAngle) * r;

    ctx.fillStyle = radarColor(a);
    ctx.beginPath();
    ctx.arc(px, py, !a.hidup || a.jenis === "celeng" || a.jenis === "babi-hutan" ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fill();

    if (lockedId === a.i) {
      ctx.strokeStyle = "#38bdf8"; // design-allow: functional radar canvas lock ring
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** Tampilan workspace (R6.2C): judul, pemberitahuan di luar rute, dan kontrol yang sama dengan panel lama. */
export function berburuViewMarkup(planDraft: PlanDraft, toggles: HudToggles): string {
  return `
      <div class="ks-hud__stack" data-activity="berburu" id="ks-berburu-view">
        <div class="ks-hud__row">
          <h3 id="ks-berburu-hud-title" class="ks-hud__title kp-with-icon">${icon("berburu", { size: "lg" })}${BERBURU_TEXT.title}</h3>
        </div>
        <div id="ks-berburu-unavailable" class="ks-hud__status" role="status" hidden>${escapeHtml(BERBURU_TEXT.unavailable)}</div>${hudBodyMarkup(planDraft, toggles, { bodyClass: "ks-hud__stack", listClass: "", overlay: true })}
      </div>`;
}
