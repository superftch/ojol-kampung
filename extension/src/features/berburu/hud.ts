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
        <div id="ks-berburu-body" class="ks-hud__body" style="display:flex;flex-direction:column;gap:8px;">
          <div id="ks-berburu-alert" class="ks-hud__alert" role="alert" style="display:none;"></div>
          <div style="display:flex;align-items:center;gap:10px;background:var(--hud-surface);border:1px solid var(--hud-control);border-radius:10px;padding:7px;">
            <canvas id="ks-berburu-radar" width="116" height="116" style="flex-shrink:0;border-radius:50%;background:var(--hud-surface);border:1px solid var(--hud-control);"></canvas>
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;font-size:12px;">
              <div id="ks-berburu-stats" style="display:grid;grid-template-columns:1fr 1fr;gap:3px 6px;color:var(--hud-muted);">
                <span style="grid-column:span 2;">Menunggu hutan 3D...</span>
              </div>
              <div id="ks-berburu-compass" style="font-size:12px;color:var(--hud-accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🧭 Radar siap</div>
              <div id="ks-berburu-autostatus" style="font-size:12px;color:#4ade80;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" aria-live="polite">Mode: Manual</div>
            </div>
          </div>
          <div style="background:var(--hud-surface);border:1px solid var(--hud-control);border-radius:8px;overflow:hidden;">
            <button type="button" id="ks-bb-plan-toggle" aria-controls="ks-bb-plan-body" aria-expanded="false" style="width:100%;display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-weight:700;">
              <span>📋 Rencana &amp; Estimasi Profit</span>
              <span id="ks-bb-plan-badge" style="color:var(--hud-success);">+44.5k</span>
            </button>
            <div id="ks-bb-plan-body" style="padding:8px;display:none;flex-direction:column;gap:6px;border-top:1px solid var(--hud-control);">
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
                ${Object.values(HUNTING_PLAN_PRESETS).map((p) => `<button type="button" class="ks-bb-preset" data-preset="${escapeHtml(p.id)}" style="cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.label)}</button>`).join("")}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:12px;">
                <label class="ks-hud__field" style="grid-column:span 2;">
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
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;color:var(--hud-muted);">
                <label style="display:flex;align-items:center;gap:4px;cursor:pointer;">
                  <input id="ks-bb-plan-izin" type="checkbox" ${planDraft.pakaiIzin ? "checked" : ""}>
                  <span>Izin Hutan (5k)</span>
                </label>
                <label style="display:flex;align-items:center;gap:4px;">
                  <span>Peluru/ekor:</span>
                  <select id="ks-bb-plan-peluru">
                    <option value="1" ${planDraft.peluruPerSatwa === 1 ? "selected" : ""}>1x (Tepat)</option>
                    <option value="1.5" ${planDraft.peluruPerSatwa === 1.5 ? "selected" : ""}>1.5x (Aman)</option>
                    <option value="2" ${planDraft.peluruPerSatwa === 2 ? "selected" : ""}>2x (Cadangan)</option>
                  </select>
                </label>
              </div>
              <div id="ks-bb-plan-summary" style="background:var(--hud-surface);border-radius:6px;padding:6px 8px;font-size:12px;line-height:1.45;"></div>
              <button type="button" id="ks-bb-plan-apply" style="width:100%;cursor:pointer;font-weight:700;">✅ Terapkan Rencana &amp; Filter</button>
            </div>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            <button type="button" class="ks-bb-flt" data-flt="celeng" style="cursor:pointer;">🐗 Celeng</button>
            <button type="button" class="ks-bb-flt" data-flt="babi" style="cursor:pointer;font-weight:600;">🐗 Babi</button>
            <button type="button" class="ks-bb-flt" data-flt="high-roi" style="cursor:pointer;">🔥 Cuan</button>
            <button type="button" class="ks-bb-flt" data-flt="ayam" style="cursor:pointer;">🐔 Ayam</button>
            <button type="button" class="ks-bb-flt" data-flt="all" style="cursor:pointer;">Semua</button>
          </div>
          ${toggleButton("ks-bb-autohunt", "autoHunt", toggles.autoHunt, "ks-hud__primary")}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            ${toggleButton("ks-bb-autoaim", "autoAim", toggles.autoAim)}
            ${toggleButton("ks-bb-autoshoot", "autoShoot", toggles.autoShoot)}
            ${toggleButton("ks-bb-autoambil", "autoAmbil", toggles.autoAmbil)}
            ${toggleButton("ks-bb-esp2d", "esp2d", toggles.esp2d)}
            ${toggleButton("ks-bb-chams3d", "chams3d", toggles.chams3d)}
          </div>
          <div id="ks-berburu-list" style="display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto;"></div>
        </div>
      `;
}

export const profitColor = (netProfit: number): string =>
  netProfit > 0 ? "#4ade80" : netProfit < 0 ? "#f87171" : "#facc15";

export const profitBadge = (netProfit: number): string => `${netProfit > 0 ? "+" : ""}${netProfit}k`;

/** Ringkasan rencana (isi #ks-bb-plan-summary). */
export function planSummaryHtml(plan: HuntingPlan): string {
  const sign = plan.netProfit > 0 ? "+" : "";
  const color = profitColor(plan.netProfit);
  const firstWarning = plan.warnings[0];
  const warnHtml = firstWarning !== undefined
    ? `<div style="color:#fbbf24;font-size:10px;margin-top:3px;">⚠️ ${escapeHtml(firstWarning)}</div>`
    : "";
  return `
            <div style="display:flex;justify-content:space-between;">
              <span>Target: <b>${plan.totalTarget}/${berburuEconomy().kuotaHarianWarga}</b> (${plan.totalPorsi} porsi)</span>
              <span>Peluru: <b>${plan.estimasiPeluru}</b> (${plan.packPeluru} pack)</span>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span>Omzet: <b>${plan.omzetKoin}k</b></span>
              <span>Biaya: <b>${plan.totalBiaya}k</b> (Izin ${plan.biayaIzin}k + Plr ${plan.biayaPeluru}k)</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;padding-top:3px;border-top:1px solid rgba(255,255,255,0.08);">
              <span>Estimasi Profit:</span>
              <span style="font-weight:700;color:${color};">${sign}${plan.netProfit}k (${plan.roiPersen}% ROI · ${plan.statusLabel})</span>
            </div>
            ${warnHtml}
          `;
}

export const WAITING_STATS_HTML = `<span style="grid-column:span 2;">Masuk ke hutan buru (atau mode Latihan) untuk mengaktifkan radar.</span>`;
export const EMPTY_LIST_HTML = `<div class="ks-hud__meta" style="text-align:center;padding:8px;">Tidak ada satwa pada filter ini.</div>`;

/** Statistik pemain (isi #ks-berburu-stats) untuk snapshot siap. */
export function statsHtml(snap: BerburuSnapshot): string {
  const st = snap.state || {};
  const windSpeed = (snap.wind?.laju || 0).toFixed(1);
  const kokangTxt = st.kokang != null ? "⏳ Kokang" : ((st.peluru ?? NaN) > 0 ? "✅ Siap" : "❌ Habis");
  const soundLevel = getSoundLevel(st.suara);
  const soundColor =
    soundLevel === "Berisik" ? "#f87171" :
    soundLevel === "Terdengar" ? "#fbbf24" :
    soundLevel === "Pelan" ? "#38bdf8" : "#4ade80";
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
        <div>🔊 <b style="color:${soundColor};">${soundLevel}</b> (${Math.round(st.suara || 0)}m${coverTag})</div>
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
    ? `<span style="color:#4ade80;font-weight:700;">💀 MATI</span>`
    : a.keadaan === "seruduk"
    ? `<span style="color:#f87171;font-weight:700;">⚠️ SERUDUK</span>`
    : a.keadaan === "kabur"
    ? `<span style="color:#fbbf24;">💨 Kabur${speedTag}</span>`
    : a.keadaan === "waspada"
    ? `<span style="color:#facc15;">👀 Waspada${waspadaPct}${speedTag}</span>`
    : `<span style="color:#94a3b8;">🌿 Tenang${speedTag}</span>`;

  const losIcon = !a.hidup
    ? "📦"
    : a.los
    ? ((a.energiSampai ?? NaN) >= (a.energiKepala ?? NaN)
        ? (typeof a.aimErr === "number" && a.aimErr <= 0.008 ? "🎯 Kunci" : "🎯 Siap")
        : "⚠️ Jauh")
    : "🌲";
  const reachTag = isUnreachable(a)
    ? ` · <span style="color:#38bdf8;" title="Terpisah sungai: tidak bisa didatangi">🌊 Seberang${a.hidup && typeof a.reachDist === "number" ? ` ${Math.round(a.reachDist)}m` : ""}</span>`
    : "";

  return `
            <div style="display:flex;align-items:center;justify-content:space-between;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:7px;padding:5px 7px;gap:6px;">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${eco.icon} ${escapeHtml(String(a.nama))} <span style="color:#4ade80;">(${eco.jualKoin}k)</span>
                </div>
                <div style="font-size:10px;color:#94a3b8;">
                  <b>${a.dist}m</b> · ${dir} · ${statusBadge} · ${losIcon}${reachTag}
                </div>
              </div>
              <div style="display:flex;gap:4px;flex-shrink:0;">
                ${a.hidup ? `<button class="ks-bb-aim-one" data-id="${a.i}" style="background:#0284c7;border:none;color:#fff;border-radius:5px;padding:4px 7px;cursor:pointer;font-size:11px;">🎯</button>` : ""}
                <button class="ks-bb-walk-one" data-x="${a.x}" data-z="${a.z}" data-dead="${!a.hidup}" style="background:#334155;border:none;color:#e2e8f0;border-radius:5px;padding:4px 7px;cursor:pointer;font-size:11px;">🚶</button>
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
