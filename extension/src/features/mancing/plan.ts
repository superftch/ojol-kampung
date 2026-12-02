// Baris "Plan" di kartu Ringkasan HUD mancing: langkah per template (Gas Aja, Ternak, Numpang,
// Laut Lepas, Cumi) dengan tanda selesai (✓) / aktif (›). Murni: content script mengisi PlanInput
// dari profil, sonar, dan setelan; nilai yang berasal dari game di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { LAUT_LEPAS_KAPAL_LABEL, umpanShortName } from "./gear.ts";
import { roundCoin } from "./loot.ts";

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

const markFor = (active: number) => (n: number, done: boolean): string =>
  done
    ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
    : active === n
    ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
    : '<span style="color:#6b7280;">·</span>';

/** Teks Plan saat profil belum dimuat atau template belum dipilih; null bila plan lengkap bisa dirender. */
export function renderPlanPendingHtml(loaded: boolean, strategi: string): string | null {
  if (!loaded) return "<b>Plan:</b> Memuat status `/api/pancing`...";
  if (!strategi) return "<b>Plan:</b> Pilih template (Gas Aja / Cumi / Ternak / Laut Lepas / Numpang) dulu.";
  return null;
}

export function renderPlanHtml(p: PlanInput): string {
  const pending = renderPlanPendingHtml(p.loaded, p.strategi);
  if (pending !== null) return pending;

  const { equipped, stok, sonar, target, umpanIkanStok } = p;
  const lootStepLabel = p.sellMethod === "above-min"
    ? `Jual >=${roundCoin(p.sellMinPrice).toFixed(2)} / Simpan`
    : "Jual Semua";

  if (p.strategi === "just-go") {
    const activeName = umpanShortName(p.selectedBait);
    const castLabel = p.justGoCastMode === "lempar" ? "Lempar" : "Celup";
    const g1Done = equipped === p.selectedBait && stok > 0;
    const g2Done = g1Done && (target.maxDepth == null ? sonar.depth > 30 : (sonar.depth >= target.minDepth && sonar.depth <= target.maxDepth)) && sonar.crowd !== "Sepi";
    const markG = markFor(!g1Done ? 1 : !g2Done ? 2 : 3);
    const step2Label = target.maxDepth == null
      ? "2. Ke &gt;30m (5/5)"
      : `2. Area ${target.minDepth}–${target.maxDepth}m`;
    return `<div style="color:#d1d5db;"><b>Plan Gas Aja (${escapeHtml(activeName)} · ${castLabel})</b></div>` +
      `<div>${markG(1, g1Done)} 1. ${escapeHtml(activeName)} (${Math.max(0, p.selectedBaitStock)}) · ${markG(2, g2Done)} ${step2Label} · ${markG(3, false)} 3. ${castLabel} &amp; ${lootStepLabel}</div>`;
  }

  const ternakNoteHtml = p.ternakNotice ? `<div style="color:#4ade80;">${escapeHtml(p.ternakNotice)}</div>` : "";
  const step1Ternak = p.autoUmpan ? "1. Pakai/Beli Cacing" : "1. Pakai Cacing";

  if (p.strategi === "ternak-ikan") {
    if (p.ternakMode === "agresif") {
      const s1Done = equipped === "umpan-cacing" && stok > 0;
      const s2Done = s1Done && sonar.depth >= target.minDepth && (target.maxDepth == null || sonar.depth <= target.maxDepth) && sonar.crowd !== "Sepi";
      const mark = markFor(!s1Done ? 1 : !s2Done ? 2 : 3);
      const targetVal = Math.max(0, Math.round(Number(p.ternakTarget) || 0));
      const targetProgress = targetVal > 0 ? `${umpanIkanStok}/${targetVal}` : `${umpanIkanStok}`;
      return `<div style="color:#fbbf24;"><b>Plan Ternak Agresif</b></div>` +
        `<div>${mark(1, s1Done)} ${step1Ternak} · ${mark(2, s2Done)} 2. Dangkal 2–10m</div>` +
        `<div>${mark(3, false)} 3. Lempar · Jadi Umpan (${targetProgress}) / Jual-Simpan non-umpan</div>` +
        ternakNoteHtml;
    }
    const s1Done = (equipped === "umpan-cacing" && stok > 0) || (equipped === "umpan-ikan" && stok > 0);
    const s2Done = (equipped === "umpan-ikan" && stok > 0) || umpanIkanStok >= p.batchTarget;
    const s3Done = equipped === "umpan-ikan" && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
    const mark = markFor(!s1Done ? 1 : !s2Done ? 2 : !s3Done ? 3 : 4);
    return `<div style="color:#d1d5db;"><b>Plan Ternak Umpan</b></div>` +
      `<div>${mark(1, s1Done)} ${step1Ternak} · ${mark(2, s2Done)} 2. Kumpul Ikan (${umpanIkanStok}/${p.batchTarget})</div>` +
      `<div>${mark(3, s3Done)} 3. Ke ≥25m (5/5) · ${mark(4, false)} 4. Celup 2.3× &amp; ${lootStepLabel}</div>` +
      ternakNoteHtml;
  }

  if (p.strategi === "numpang") {
    const st = p.numpang();
    const baitName = umpanShortName(p.selectedBait);
    const n1Done = st.aboard;
    const n2Done = n1Done && stok > 0;
    const markN = markFor(!n1Done ? 1 : !n2Done ? 2 : 3);
    const step1 = st.aboard
      ? `Ikut kapal ${escapeHtml(st.kaptenNama || "teman")}`
      : st.hasAjakan
      ? `Naik ajakan ${escapeHtml(st.pengajak || "teman")}`
      : "Tunggu ajakan teman";
    return `<div style="color:#d1d5db;"><b>Plan Numpang (Naik Bareng)</b></div>` +
      `<div>${markN(1, n1Done)} 1. ${step1} · ${markN(2, n2Done)} 2. ${escapeHtml(baitName)} (ikan ${umpanIkanStok})</div>` +
      `<div>${markN(3, false)} 3. Celup &amp; ${lootStepLabel} (kemudi oleh kapten)</div>`;
  }

  if (p.strategi === "laut-lepas") {
    const ready = p.readiness();
    const baitName = umpanShortName(p.selectedBait);
    const l1Done = ready.ready;
    const l2Done = l1Done && Math.max(stok, p.selectedBaitStock) > 0;
    const l3Done = l2Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
    const markL = markFor(!l1Done ? 1 : !l2Done ? 2 : !l3Done ? 3 : 4);
    const l1Label = ready.isNumpang
      ? `Numpang kapal kapten${ready.joranOk ? " + Joran samudra" : ""}`
      : `${ready.kapalOk ? (ready.kapalNama || "Kapal") : LAUT_LEPAS_KAPAL_LABEL} + Joran samudra`;
    const l3Label = ready.isNumpang ? `Kapten ke laut lepas` : `Ke laut lepas ≥${target.minDepth}m`;
    return `<div style="color:#d1d5db;"><b>Plan Laut Lepas (Endgame · ${p.desiredRods} joran)</b></div>` +
      `<div>${markL(1, l1Done)} 1. ${escapeHtml(l1Label)} · ${markL(2, l2Done)} 2. ${escapeHtml(baitName)} (ikan ${umpanIkanStok})</div>` +
      `<div>${markL(3, l3Done)} 3. ${escapeHtml(l3Label)} · ${markL(4, false)} 4. Celup &amp; ${lootStepLabel}</div>`;
  }

  const c1Done = stok > 0;
  const c2Done = c1Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
  const markC = markFor(!c1Done ? 1 : !c2Done ? 2 : 3);
  return `<div style="color:#d1d5db;"><b>Plan Langsung Cumi</b></div>` +
    `<div>${markC(1, c1Done)} 1. Siap Cumi · ${markC(2, c2Done)} 2. Ke ≥25m (5/5) · ${markC(3, false)} 3. Celup &amp; ${lootStepLabel}</div>`;
}
