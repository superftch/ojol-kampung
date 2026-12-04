// KampungSebelah - Berburu: markup & render HUD Radar Berburu (presentasi).
// Fungsi di sini hanya menyusun HTML / menggambar ke canvas dari data yang sudah divalidasi;
// state dan pengikatan event ada di content.ts. Teks yang berasal dari dunia halaman di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import { formatDuration, formatKoinCompact, formatPercent } from "../../shared/format.ts";
import { EXECUTION_LABEL, UI_TEXT, configLabel } from "../../shared/ui-text.ts";
import {
  SOUND_LEVEL_LABEL,
  berburuEconomy,
  HUNTING_PLAN_PRESETS,
  computeRelativeDirection,
  filterAnimals,
  getSoundLevel,
  isUnreachable,
  satwaEconomy,
  summarizeAnimalStatuses,
  type BerburuAnimal,
  type BerburuSnapshot,
  type HuntingPlan,
  type PlanDraft
} from "./engine.ts";

export const BERBURU_HUD_ID = "ks-berburu-hud";

/** Label tetap tombol toggle; state tampil terpisah sebagai Enabled/Disabled (aria-pressed tetap). */
export const TOGGLE_LABELS = {
  autoHunt: "Auto-hunt",
  autoAim: "Auto-aim",
  autoShoot: "Auto-shoot",
  autoAmbil: "Auto-take",
  esp2d: "ESP 2D",
  chams3d: "Chams 3D"
} as const;

export type ToggleKey = keyof typeof TOGGLE_LABELS;

export const toggleText = (key: ToggleKey, on: boolean): string => `${TOGGLE_LABELS[key]} · ${configLabel(on)}`;

/** Status rencana (enum engine) → label tampilan. */
const PLAN_STATUS_LABEL: Readonly<Record<HuntingPlan["statusLabel"], string>> = {
  UNTUNG: "profit",
  RUGI: "loss",
  IMPAS: "break-even"
};

/** Teks HUD Berburu (English, docs/CONTENT-GUIDELINES.md). Harga Berburu sudah dalam koin (jual_milli ÷ 1000). */
export const BERBURU_TEXT = {
  title: "Berburu",
  waitingForest: "Waiting for the 3D forest…",
  enterForest: "Enter a hunting forest (or practice mode) to start the radar.",
  noAnimalsInFilter: "No animals match this filter.",
  compassReady: "Radar ready",
  compassWaiting: "Radar waiting for the forest",
  compassNoTarget: "No target animals",
  statusReady: `${EXECUTION_LABEL.ready} · manual control`,
  statusWaiting: `${EXECUTION_LABEL.waiting} for the forest`,
  statusRunning: EXECUTION_LABEL.running,
  statusStopped: `${EXECUTION_LABEL.stopped} · manual control`,
  stoppedEsc: `${EXECUTION_LABEL.stopped} manually (Esc)`,
  manualHeld: "Paused for manual control (WASD). Resumes when you release the keys.",
  resumingSoon: "Resuming shortly…",
  takeCooldown: (seconds: number): string => `Take cooldown (${formatDuration(seconds * 1000)})…`,
  tooFast: "Too fast. Waiting 8s…",
  planApplied: (targets: number, netProfit: number): string =>
    `Plan: ${targets} ${targets === 1 ? "animal" : "animals"} (${profitBadge(netProfit)})`,
  planToggle: "Plan & profit estimate",
  permit: (koin: number): string => `Forest permit (${formatKoinCompact(koin)})`,
  ammoPerAnimal: "Ammo per animal",
  ammoExact: "1× (exact)",
  ammoSafe: "1.5× (safe)",
  ammoSpare: "2× (spare)",
  applyPlan: "Apply plan & filter",
  filterHighRoi: "Best value",
  filterAll: "All",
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
  noLineOfSight: "No line of sight"
} as const;

export interface HudToggles {
  autoHunt: boolean;
  autoAim: boolean;
  autoShoot: boolean;
  autoAmbil: boolean;
  esp2d: boolean;
  chams3d: boolean;
}

function toggleButton(id: string, key: ToggleKey, on: boolean, extraClass = ""): string {
  const cls = extraClass ? ` class="${extraClass}"` : "";
  return `<button type="button" id="${id}"${cls} aria-pressed="${on}">${toggleText(key, on)}</button>`;
}

/** Markup awal HUD (isi #ks-berburu-hud). Angka rencana sudah dinormalisasi parseSavedPlan. */
export function hudMarkup(planDraft: PlanDraft, toggles: HudToggles): string {
  const num = (v: number): string => escapeHtml(String(v));
  const eco = berburuEconomy();
  // Nama satwa = nama game (SATWA_ECONOMY); harga jual sudah dalam koin.
  const satwaLabel = (jenis: string, extra = ""): string => {
    const s = satwaEconomy(jenis);
    return s ? `${s.nama} (${formatKoinCompact(s.jualKoin)}${extra})` : jenis;
  };
  return `
        <header id="ks-berburu-hdr" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-berburu-hud-title" class="ks-hud__title kp-with-icon">${icon("berburu", { size: "lg" })}${BERBURU_TEXT.title}</h2>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-berburu-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-berburu-body" aria-expanded="true"></button>
          </div>
        </header>
        <div id="ks-berburu-body" class="ks-hud__body" style="display:flex;">
          <div id="ks-berburu-alert" class="ks-hud__alert" role="alert" hidden></div>
          <div class="ks-bb-radar-wrap">
            <canvas id="ks-berburu-radar" width="116" height="116"></canvas>
            <div class="ks-bb-readout">
              <div id="ks-berburu-stats">
                <span class="ks-bb-span2">${BERBURU_TEXT.waitingForest}</span>
              </div>
              <div id="ks-berburu-compass" class="ks-hud__ellipsis ks-hud__tone-accent">${BERBURU_TEXT.compassReady}</div>
              <div id="ks-berburu-autostatus" class="ks-hud__ellipsis" aria-live="polite">${BERBURU_TEXT.statusReady}</div>
            </div>
          </div>
          <div class="ks-bb-card">
            <button type="button" id="ks-bb-plan-toggle" aria-controls="ks-bb-plan-body" aria-expanded="false">
              <span>${escapeHtml(BERBURU_TEXT.planToggle)}</span>
              <span id="ks-bb-plan-badge" class="ks-hud__tone-ok"></span>
            </button>
            <div id="ks-bb-plan-body" style="display:none;">
              <div class="ks-bb-presets">
                ${Object.values(HUNTING_PLAN_PRESETS).map((p) => `<button type="button" class="ks-bb-preset ks-hud__ellipsis" data-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`).join("")}
              </div>
              <div class="ks-bb-plan-grid">
                <label class="ks-hud__field ks-bb-span2">
                  <span>${escapeHtml(satwaLabel("celeng", `, max ${eco.kuotaCelengPerHutan}`))}</span>
                  <input id="ks-bb-plan-celeng" type="number" min="0" max="5" value="${num(planDraft.celeng)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>${escapeHtml(satwaLabel("babi-hutan"))}</span>
                  <input id="ks-bb-plan-babi" type="number" min="0" max="5" value="${num(planDraft.babi)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>${escapeHtml(satwaLabel("ayam-hutan"))}</span>
                  <input id="ks-bb-plan-ayam" type="number" min="0" max="5" value="${num(planDraft.ayam)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>${escapeHtml(satwaLabel("tupai-kelapa"))}</span>
                  <input id="ks-bb-plan-tupai" type="number" min="0" max="5" value="${num(planDraft.tupai)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>${escapeHtml(satwaLabel("tikus-sawah"))}</span>
                  <input id="ks-bb-plan-tikus" type="number" min="0" max="5" value="${num(planDraft.tikus)}" class="ks-bb-num">
                </label>
              </div>
              <div class="ks-bb-plan-opts">
                <label>
                  <input id="ks-bb-plan-izin" type="checkbox" ${planDraft.pakaiIzin ? "checked" : ""}>
                  <span>${escapeHtml(BERBURU_TEXT.permit(eco.izinKoin))}</span>
                </label>
                <label>
                  <span>${BERBURU_TEXT.ammoPerAnimal}</span>
                  <select id="ks-bb-plan-peluru">
                    <option value="1" ${planDraft.peluruPerSatwa === 1 ? "selected" : ""}>${BERBURU_TEXT.ammoExact}</option>
                    <option value="1.5" ${planDraft.peluruPerSatwa === 1.5 ? "selected" : ""}>${BERBURU_TEXT.ammoSafe}</option>
                    <option value="2" ${planDraft.peluruPerSatwa === 2 ? "selected" : ""}>${BERBURU_TEXT.ammoSpare}</option>
                  </select>
                </label>
              </div>
              <div id="ks-bb-plan-summary" class="ks-hud__panel"></div>
              <button type="button" id="ks-bb-plan-apply">${escapeHtml(BERBURU_TEXT.applyPlan)}</button>
            </div>
          </div>
          <div class="ks-bb-filters">
            <button type="button" class="ks-bb-flt" data-flt="celeng">Celeng</button>
            <button type="button" class="ks-bb-flt" data-flt="babi">Babi</button>
            <button type="button" class="ks-bb-flt" data-flt="high-roi">${BERBURU_TEXT.filterHighRoi}</button>
            <button type="button" class="ks-bb-flt" data-flt="ayam">Ayam</button>
            <button type="button" class="ks-bb-flt" data-flt="all">${BERBURU_TEXT.filterAll}</button>
          </div>
          ${toggleButton("ks-bb-autohunt", "autoHunt", toggles.autoHunt, "ks-hud__primary")}
          <div class="ks-bb-toggles">
            ${toggleButton("ks-bb-autoaim", "autoAim", toggles.autoAim)}
            ${toggleButton("ks-bb-autoshoot", "autoShoot", toggles.autoShoot)}
            ${toggleButton("ks-bb-autoambil", "autoAmbil", toggles.autoAmbil)}
            ${toggleButton("ks-bb-esp2d", "esp2d", toggles.esp2d)}
            ${toggleButton("ks-bb-chams3d", "chams3d", toggles.chams3d)}
          </div>
          <div id="ks-berburu-list" class="ks-hud__scroll"></div>
        </div>
      `;
}

/** Kelas warna (token) untuk nilai profit. */
export const profitTone = (netProfit: number): string =>
  netProfit > 0 ? "ks-hud__tone-ok" : netProfit < 0 ? "ks-hud__tone-danger" : "ks-hud__tone-warn";

/** Nilai sudah dalam koin: "+44.5 koin" / "−2.1 koin" / "0 koin". */
export const profitBadge = (netProfit: number): string => `${netProfit > 0 ? "+" : ""}${formatKoinCompact(netProfit)}`;

/** Ringkasan rencana (isi #ks-bb-plan-summary). */
export function planSummaryHtml(plan: HuntingPlan): string {
  const tone = profitTone(plan.netProfit);
  const firstWarning = plan.warnings[0];
  const warnHtml = firstWarning !== undefined
    ? `<div class="ks-hud__small ks-hud__tone-warn ks-bb-sum-warn kp-with-icon">${icon("warning", { size: "sm" })}<span>${escapeHtml(firstWarning)}</span></div>`
    : "";
  return `
            <div class="ks-bb-sum-row">
              <span>Targets: <b>${plan.totalTarget}/${berburuEconomy().kuotaHarianWarga}</b> (${plan.totalPorsi} portions)</span>
              <span>Ammo: <b>${plan.estimasiPeluru}</b> (${plan.packPeluru} ${plan.packPeluru === 1 ? "pack" : "packs"})</span>
            </div>
            <div class="ks-bb-sum-row">
              <span>Revenue: <b>${formatKoinCompact(plan.omzetKoin)}</b></span>
              <span>Costs: <b>${formatKoinCompact(plan.totalBiaya)}</b> (permit ${formatKoinCompact(plan.biayaIzin)} + ammo ${formatKoinCompact(plan.biayaPeluru)})</span>
            </div>
            <div class="ks-bb-sum-row ks-bb-sum-total">
              <span>Estimated profit:</span>
              <span class="ks-bb-profit ${tone}">${profitBadge(plan.netProfit)} (${formatPercent(plan.roiPersen)} ROI · ${PLAN_STATUS_LABEL[plan.statusLabel]})</span>
            </div>
            ${warnHtml}
          `;
}

export const WAITING_STATS_HTML = `<span class="ks-bb-span2">${BERBURU_TEXT.enterForest}</span>`;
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
  const maxRange = 110;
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
