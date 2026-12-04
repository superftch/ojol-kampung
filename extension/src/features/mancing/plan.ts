// Baris "Plan" di kartu Overview HUD mancing: langkah per template (Just go, Bait farm, Ride along,
// Laut Lepas, Cumi) dengan tanda selesai (ikon success) / aktif (›) / belum (·). Murni: content script mengisi PlanInput
// dari profil, sonar, dan setelan; nilai yang berasal dari game di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import { LAUT_LEPAS_KAPAL_LABEL, umpanShortName } from "./gear.ts";
import { formatKoin } from "../../shared/format.ts";
import { MESSAGE } from "../../shared/ui-text.ts";
import { MANCING_TEXT } from "./hud.ts";
import { roundCoin } from "./loot.ts";

const T = MANCING_TEXT.templates;

export interface PlanNumpang {
  aboard: boolean;
  kaptenNama: string;
  hasAjakan: boolean;
  pengajak: string;
}

export interface PlanReadiness {
  ready: boolean;
  isNumpang: boolean;
  joranOk: boolean;
  kapalOk: boolean;
  kapalNama: string;
}

export interface PlanInput {
  loaded: boolean;
  strategi: string;
  ternakMode: string;
  justGoCastMode: string;
  sellMethod: string;
  sellMinPrice: unknown;
  autoUmpan: boolean;
  ternakTarget: unknown;
  /** Umpan yang sedang terpasang (game). */
  equipped: string;
  /** Stok umpan terpasang. */
  stok: number;
  sonar: { depth: number; crowd: string };
  target: { minDepth: number; maxDepth?: number | null };
  umpanIkanStok: number;
  batchTarget: number;
  /** Umpan pilihan template aktif & stoknya. */
  selectedBait: string;
  selectedBaitStock: number;
  desiredRods: number;
  ternakNotice: string;
  /** Dibaca hanya untuk template Numpang. */
  numpang: () => PlanNumpang;
  /** Dibaca hanya untuk template Laut Lepas. */
  readiness: () => PlanReadiness;
}

/** Tanda langkah: `data-step` (done/active/todo) untuk gaya; selesai memakai ikon berlabel (bukan glyph). */
const markFor = (active: number) => (n: number, done: boolean): string =>
  done
    ? `<span class="ks-plan-mark" data-step="done">${icon("success", { size: "xs", label: "Done" })}</span>`
    : active === n
    ? '<span class="ks-plan-mark" data-step="active">›</span>'
    : '<span class="ks-plan-mark" data-step="todo">·</span>';

/** Teks Plan saat profil belum dimuat atau template belum dipilih; null bila plan lengkap bisa dirender. */
export function renderPlanPendingHtml(loaded: boolean, strategi: string): string | null {
  if (!loaded) return `<b>Plan:</b> ${MESSAGE.loading}`;
  // R6.3C: tanpa template, baris Plan kosong (disembunyikan); pengingatnya ada di status dan kartu Template.
  if (!strategi) return "";
  return null;
}

export function renderPlanHtml(p: PlanInput): string {
  const pending = renderPlanPendingHtml(p.loaded, p.strategi);
  if (pending !== null) return pending;

  const { equipped, stok, sonar, target, umpanIkanStok } = p;
  const lootStepLabel = p.sellMethod === "above-min"
    ? `sell ≥${formatKoin(roundCoin(p.sellMinPrice))}, keep the rest`
    : "sell all";

  if (p.strategi === "just-go") {
    const activeName = umpanShortName(p.selectedBait);
    const castLabel = p.justGoCastMode === "lempar" ? "Lempar" : "Celup";
    const g1Done = equipped === p.selectedBait && stok > 0;
    const g2Done = g1Done && (target.maxDepth == null ? sonar.depth > 30 : (sonar.depth >= target.minDepth && sonar.depth <= target.maxDepth)) && sonar.crowd !== "Sepi";
    const markG = markFor(!g1Done ? 1 : !g2Done ? 2 : 3);
    const step2Label = target.maxDepth == null
      ? "2. Go to &gt;30m (5/5)"
      : `2. Go to ${target.minDepth}–${target.maxDepth}m`;
    return `<div class="ks-plan-head"><b>Plan: ${T["just-go"]} (${escapeHtml(activeName)} · ${castLabel})</b></div>` +
      `<div>${markG(1, g1Done)} 1. ${escapeHtml(activeName)} (${Math.max(0, p.selectedBaitStock)}) · ${markG(2, g2Done)} ${step2Label} · ${markG(3, false)} 3. ${castLabel} &amp; ${lootStepLabel}</div>`;
  }

  const ternakNoteHtml = p.ternakNotice ? `<div class="ks-hud__tone-ok">${escapeHtml(p.ternakNotice)}</div>` : "";
  const step1Ternak = p.autoUmpan ? "1. Use or buy Cacing" : "1. Use Cacing";

  if (p.strategi === "ternak-ikan") {
    if (p.ternakMode === "agresif") {
      const s1Done = equipped === "umpan-cacing" && stok > 0;
      const s2Done = s1Done && sonar.depth >= target.minDepth && (target.maxDepth == null || sonar.depth <= target.maxDepth) && sonar.crowd !== "Sepi";
      const mark = markFor(!s1Done ? 1 : !s2Done ? 2 : 3);
      const targetVal = Math.max(0, Math.round(Number(p.ternakTarget) || 0));
      const targetProgress = targetVal > 0 ? `${umpanIkanStok}/${targetVal}` : `${umpanIkanStok}`;
      return `<div class="ks-plan-head ks-hud__tone-warn"><b>Plan: ${T["ternak-ikan"]} · ${MANCING_TEXT.ternakModes.agresif}</b></div>` +
        `<div>${mark(1, s1Done)} ${step1Ternak} · ${mark(2, s2Done)} 2. Shallow water 2–10m</div>` +
        `<div>${mark(3, false)} 3. Lempar · make Umpan (${targetProgress}), sell or keep other fish</div>` +
        ternakNoteHtml;
    }
    const s1Done = (equipped === "umpan-cacing" && stok > 0) || (equipped === "umpan-ikan" && stok > 0);
    const s2Done = (equipped === "umpan-ikan" && stok > 0) || umpanIkanStok >= p.batchTarget;
    const s3Done = equipped === "umpan-ikan" && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
    const mark = markFor(!s1Done ? 1 : !s2Done ? 2 : !s3Done ? 3 : 4);
    return `<div class="ks-plan-head"><b>Plan: ${T["ternak-ikan"]}</b></div>` +
      `<div>${mark(1, s1Done)} ${step1Ternak} · ${mark(2, s2Done)} 2. Collect fish Umpan (${umpanIkanStok}/${p.batchTarget})</div>` +
      `<div>${mark(3, s3Done)} 3. Go to ≥25m (5/5) · ${mark(4, false)} 4. Celup 2.3× &amp; ${lootStepLabel}</div>` +
      ternakNoteHtml;
  }

  if (p.strategi === "numpang") {
    const st = p.numpang();
    const baitName = umpanShortName(p.selectedBait);
    const n1Done = st.aboard;
    const n2Done = n1Done && stok > 0;
    const markN = markFor(!n1Done ? 1 : !n2Done ? 2 : 3);
    const step1 = st.aboard
      ? `Aboard ${st.kaptenNama ? `${escapeHtml(st.kaptenNama)}'s boat` : "a friend's boat"}`
      : st.hasAjakan
      ? `Accept ${st.pengajak ? `${escapeHtml(st.pengajak)}'s` : "a friend's"} invite`
      : "Wait for a friend's invite";
    return `<div class="ks-plan-head"><b>Plan: ${T.numpang}</b></div>` +
      `<div>${markN(1, n1Done)} 1. ${step1} · ${markN(2, n2Done)} 2. ${escapeHtml(baitName)} (fish Umpan ${umpanIkanStok})</div>` +
      `<div>${markN(3, false)} 3. Celup &amp; ${lootStepLabel} (captain steers)</div>`;
  }

  if (p.strategi === "laut-lepas") {
    const ready = p.readiness();
    const baitName = umpanShortName(p.selectedBait);
    const l1Done = ready.ready;
    const l2Done = l1Done && Math.max(stok, p.selectedBaitStock) > 0;
    const l3Done = l2Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
    const markL = markFor(!l1Done ? 1 : !l2Done ? 2 : !l3Done ? 3 : 4);
    const l1Label = ready.isNumpang
      ? `Ride the captain's boat${ready.joranOk ? " + Joran samudra" : ""}`
      : `${ready.kapalOk ? (ready.kapalNama || "Boat") : LAUT_LEPAS_KAPAL_LABEL} + Joran samudra`;
    const l3Label = ready.isNumpang ? "Captain sails to Laut Lepas" : `Go to Laut Lepas ≥${target.minDepth}m`;
    return `<div class="ks-plan-head"><b>Plan: ${T["laut-lepas"]} (Endgame · ${p.desiredRods} ${p.desiredRods === 1 ? "rod" : "rods"})</b></div>` +
      `<div>${markL(1, l1Done)} 1. ${escapeHtml(l1Label)} · ${markL(2, l2Done)} 2. ${escapeHtml(baitName)} (fish Umpan ${umpanIkanStok})</div>` +
      `<div>${markL(3, l3Done)} 3. ${escapeHtml(l3Label)} · ${markL(4, false)} 4. Celup &amp; ${lootStepLabel}</div>`;
  }

  const c1Done = stok > 0;
  const c2Done = c1Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
  const markC = markFor(!c1Done ? 1 : !c2Done ? 2 : 3);
  return `<div class="ks-plan-head"><b>Plan: ${T.cumi}</b></div>` +
    `<div>${markC(1, c1Done)} 1. Cumi ready · ${markC(2, c2Done)} 2. Go to ≥25m (5/5) · ${markC(3, false)} 3. Celup &amp; ${lootStepLabel}</div>`;
}
