// KampungSebelah - Berburu: markup & render HUD Radar Berburu (presentasi).
// Fungsi di sini hanya menyusun HTML / menggambar ke canvas dari data yang sudah divalidasi;
// state dan pengikatan event ada di content.ts. Teks yang berasal dari dunia halaman di-escape.
import { escapeHtml } from "../../shared/html.ts";
import {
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

/** Label tombol toggle (dipakai saat render awal dan saat di-toggle). */
export const TOGGLE_LABELS = {
  autoHunt: "🤖 Auto-Jalan & Buru",
  autoAim: "🎯 Auto-Bidik",
  autoShoot: "🔫 Auto-Tembak",
  autoAmbil: "📦 Auto-Ambil",
  esp2d: "👁️ ESP 2D",
  chams3d: "🩻 Chams 3D"
} as const;

export type ToggleKey = keyof typeof TOGGLE_LABELS;

export const toggleText = (key: ToggleKey, on: boolean): string => `${TOGGLE_LABELS[key]}: ${on ? "ON" : "OFF"}`;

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
  return `
        <header id="ks-berburu-hdr" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-berburu-hud-title" class="ks-hud__title">Radar Berburu</h2>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-berburu-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-berburu-body" aria-expanded="true"></button>
          </div>
        </header>
        <div id="ks-berburu-body" class="ks-hud__body" style="display:flex;">
          <div id="ks-berburu-alert" class="ks-hud__alert" role="alert" style="display:none;"></div>
          <div class="ks-bb-radar-wrap">
            <canvas id="ks-berburu-radar" width="116" height="116"></canvas>
            <div class="ks-bb-readout">
              <div id="ks-berburu-stats">
                <span class="ks-bb-span2">Menunggu hutan 3D...</span>
              </div>
              <div id="ks-berburu-compass" class="ks-hud__ellipsis ks-hud__tone-accent">🧭 Radar siap</div>
              <div id="ks-berburu-autostatus" class="ks-hud__ellipsis ks-hud__tone-ok" aria-live="polite">Mode: Manual</div>
            </div>
          </div>
          <div class="ks-bb-card">
            <button type="button" id="ks-bb-plan-toggle" aria-controls="ks-bb-plan-body" aria-expanded="false">
              <span>📋 Rencana &amp; Estimasi Profit</span>
              <span id="ks-bb-plan-badge" class="ks-hud__tone-ok">+44.5k</span>
            </button>
            <div id="ks-bb-plan-body" style="display:none;">
              <div class="ks-bb-presets">
                ${Object.values(HUNTING_PLAN_PRESETS).map((p) => `<button type="button" class="ks-bb-preset ks-hud__ellipsis" data-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`).join("")}
              </div>
              <div class="ks-bb-plan-grid">
                <label class="ks-hud__field ks-bb-span2">
                  <span>🐗 Celeng (13k, max 2)</span>
                  <input id="ks-bb-plan-celeng" type="number" min="0" max="5" value="${num(planDraft.celeng)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>🐗 Babi (8k)</span>
                  <input id="ks-bb-plan-babi" type="number" min="0" max="5" value="${num(planDraft.babi)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>🐔 Ayam (2.5k)</span>
                  <input id="ks-bb-plan-ayam" type="number" min="0" max="5" value="${num(planDraft.ayam)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>🐿️ Tupai (0.8k)</span>
                  <input id="ks-bb-plan-tupai" type="number" min="0" max="5" value="${num(planDraft.tupai)}" class="ks-bb-num">
                </label>
                <label class="ks-hud__field">
                  <span>🐀 Tikus (0.6k)</span>
                  <input id="ks-bb-plan-tikus" type="number" min="0" max="5" value="${num(planDraft.tikus)}" class="ks-bb-num">
                </label>
              </div>
              <div class="ks-bb-plan-opts">
                <label>
                  <input id="ks-bb-plan-izin" type="checkbox" ${planDraft.pakaiIzin ? "checked" : ""}>
                  <span>Izin Hutan (5k)</span>
                </label>
                <label>
                  <span>Peluru/ekor:</span>
                  <select id="ks-bb-plan-peluru">
                    <option value="1" ${planDraft.peluruPerSatwa === 1 ? "selected" : ""}>1x (Tepat)</option>
                    <option value="1.5" ${planDraft.peluruPerSatwa === 1.5 ? "selected" : ""}>1.5x (Aman)</option>
                    <option value="2" ${planDraft.peluruPerSatwa === 2 ? "selected" : ""}>2x (Cadangan)</option>
                  </select>
                </label>
              </div>
              <div id="ks-bb-plan-summary" class="ks-hud__panel"></div>
              <button type="button" id="ks-bb-plan-apply">✅ Terapkan Rencana &amp; Filter</button>
            </div>
          </div>
          <div class="ks-bb-filters">
            <button type="button" class="ks-bb-flt" data-flt="celeng">🐗 Celeng</button>
            <button type="button" class="ks-bb-flt" data-flt="babi">🐗 Babi</button>
            <button type="button" class="ks-bb-flt" data-flt="high-roi">🔥 Cuan</button>
            <button type="button" class="ks-bb-flt" data-flt="ayam">🐔 Ayam</button>
            <button type="button" class="ks-bb-flt" data-flt="all">Semua</button>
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

export const profitColor = (netProfit: number): string =>
  netProfit > 0 ? "var(--hud-success)" : netProfit < 0 ? "var(--hud-danger)" : "var(--hud-warning)";

/** Kelas warna (token) untuk nilai profit. */
const profitTone = (netProfit: number): string =>
  netProfit > 0 ? "ks-hud__tone-ok" : netProfit < 0 ? "ks-hud__tone-danger" : "ks-hud__tone-warn";

export const profitBadge = (netProfit: number): string => `${netProfit > 0 ? "+" : ""}${netProfit}k`;

/** Ringkasan rencana (isi #ks-bb-plan-summary). */
export function planSummaryHtml(plan: HuntingPlan): string {
  const sign = plan.netProfit > 0 ? "+" : "";
  const tone = profitTone(plan.netProfit);
  const firstWarning = plan.warnings[0];
  const warnHtml = firstWarning !== undefined
    ? `<div class="ks-hud__small ks-hud__tone-warn ks-bb-sum-warn">⚠️ ${escapeHtml(firstWarning)}</div>`
    : "";
  return `
            <div class="ks-bb-sum-row">
              <span>Target: <b>${plan.totalTarget}/${berburuEconomy().kuotaHarianWarga}</b> (${plan.totalPorsi} porsi)</span>
              <span>Peluru: <b>${plan.estimasiPeluru}</b> (${plan.packPeluru} pack)</span>
            </div>
            <div class="ks-bb-sum-row">
              <span>Omzet: <b>${plan.omzetKoin}k</b></span>
              <span>Biaya: <b>${plan.totalBiaya}k</b> (Izin ${plan.biayaIzin}k + Plr ${plan.biayaPeluru}k)</span>
            </div>
            <div class="ks-bb-sum-row ks-bb-sum-total">
              <span>Estimasi Profit:</span>
              <span class="ks-bb-profit ${tone}">${sign}${plan.netProfit}k (${plan.roiPersen}% ROI · ${plan.statusLabel})</span>
            </div>
            ${warnHtml}
          `;
}

export const WAITING_STATS_HTML = `<span class="ks-bb-span2">Masuk ke hutan buru (atau mode Latihan) untuk mengaktifkan radar.</span>`;
export const EMPTY_LIST_HTML = `<div class="ks-hud__meta ks-bb-empty">Tidak ada satwa pada filter ini.</div>`;

/** Statistik pemain (isi #ks-berburu-stats) untuk snapshot siap. */
export function statsHtml(snap: BerburuSnapshot): string {
  const st = snap.state || {};
  const windSpeed = (snap.wind?.laju || 0).toFixed(1);
  const kokangTxt = st.kokang != null ? "⏳ Kokang" : ((st.peluru ?? NaN) > 0 ? "✅ Siap" : "❌ Habis");
  const soundLevel = getSoundLevel(st.suara);
  const soundTone =
    soundLevel === "Berisik" ? "ks-hud__tone-danger" :
    soundLevel === "Terdengar" ? "ks-hud__tone-warn" :
    soundLevel === "Pelan" ? "ks-hud__tone-accent" : "ks-hud__tone-ok";
  const coverTag = st.diSemak ? " 🌿" : st.diAir ? " 💧" : "";
  const animalSummary = summarizeAnimalStatuses(snap.animals);
  const statusSummaryParts: string[] = [];
  if (animalSummary.waspada > 0) statusSummaryParts.push(`👀${animalSummary.waspada}`);
  if (animalSummary.kabur > 0) statusSummaryParts.push(`💨${animalSummary.kabur}`);
  if (animalSummary.seruduk > 0) statusSummaryParts.push(`⚠️${animalSummary.seruduk}`);
  const statusSummaryTxt = statusSummaryParts.length > 0 ? statusSummaryParts.join(" ") : `🌿${animalSummary.tenang}`;

  return `
        <div>🔫 <b>${st.peluru ?? 0}</b> · ${kokangTxt}</div>
        <div>💨 <b>${windSpeed} m/s</b> · 🧍 ${escapeHtml(st.sikap || "-")}</div>
        <div>🔊 <b class="${soundTone}">${soundLevel}</b> (${Math.round(st.suara || 0)}m${coverTag})</div>
        <div>🐾 <b>${statusSummaryTxt}</b></div>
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
  const eco = satwaEconomy(a.jenis) || { icon: "🦌", jualKoin: 0 };
  const dir = computeRelativeDirection(a.relAngle || 0);
  const waspadaPct = (a.waspada ?? NaN) > 0 ? ` ${Math.round((a.waspada ?? 0) * 100)}%` : "";
  const speedTag = a.hidup && (a.laju || 0) > 0.3 ? ` · ${a.laju}m/s` : "";
  const statusBadge = !a.hidup
    ? `<b class="ks-hud__tone-ok">💀 MATI</b>`
    : a.keadaan === "seruduk"
    ? `<b class="ks-hud__tone-danger">⚠️ SERUDUK</b>`
    : a.keadaan === "kabur"
    ? `<span class="ks-hud__tone-warn">💨 Kabur${speedTag}</span>`
    : a.keadaan === "waspada"
    ? `<span class="ks-hud__tone-warn">👀 Waspada${waspadaPct}${speedTag}</span>`
    : `<span class="ks-hud__tone-muted">🌿 Tenang${speedTag}</span>`;

  const losIcon = !a.hidup
    ? "📦"
    : a.los
    ? ((a.energiSampai ?? NaN) >= (a.energiKepala ?? NaN)
        ? (typeof a.aimErr === "number" && a.aimErr <= 0.008 ? "🎯 Kunci" : "🎯 Siap")
        : "⚠️ Jauh")
    : "🌲";
  const reachTag = isUnreachable(a)
    ? ` · <span class="ks-hud__tone-accent" title="Terpisah sungai: tidak bisa didatangi">🌊 Seberang${a.hidup && typeof a.reachDist === "number" ? ` ${Math.round(a.reachDist)}m` : ""}</span>`
    : "";

  return `
            <div class="ks-bb-animal">
              <div class="ks-bb-animal__main">
                <div class="ks-bb-animal__name ks-hud__ellipsis">
                  ${eco.icon} ${escapeHtml(String(a.nama))} <span class="ks-hud__tone-ok">(${eco.jualKoin}k)</span>
                </div>
                <div class="ks-hud__small ks-hud__tone-muted">
                  <b>${a.dist}m</b> · ${dir} · ${statusBadge} · ${losIcon}${reachTag}
                </div>
              </div>
              <div class="ks-bb-animal__actions">
                ${a.hidup ? `<button class="ks-bb-aim-one" data-id="${a.i}">🎯</button>` : ""}
                <button class="ks-bb-walk-one" data-x="${a.x}" data-z="${a.z}" data-dead="${!a.hidup}">🚶</button>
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
    return `⚠️ ${(chargingBoar.nama || "BABI").toUpperCase()} MENYERUDUK (${chargingBoar.dist}m)! Menghindar ke samping!`;
  }
  if (snap.state?.jatuh) return "🤕 Terjatuh! Menunggu pulih...";
  return null;
}

/** Warna titik radar untuk satwa. */
export function radarColor(a: BerburuAnimal): string {
  if (!a.hidup) return "#4ade80";
  if (a.keadaan === "seruduk") return "#ef4444";
  if (a.jenis === "celeng") return "#f97316";
  if (a.jenis === "babi-hutan") return "#c084fc";
  if (a.jenis === "ayam-hutan") return "#facc15";
  return "#94a3b8";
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
  ctx.strokeStyle = "rgba(74, 222, 128, 0.2)";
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
  ctx.fillStyle = "rgba(74, 222, 128, 0.14)";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, rMax, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
  ctx.closePath();
  ctx.fill();

  // Player dot
  ctx.fillStyle = "#4ade80";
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
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
