// Aturan perlengkapan pancing (umpan & joran): jenis umpan, harga per butir, jumlah joran, syarat
// profil Laut Lepas, dan target batch Ternak. Murni: state (profil pancing, konfigurasi) dan
// pembacaan DOM tetap di content script dan diteruskan sebagai argumen.
import { calcDepth, getBoatSafeBounds } from "./sea.ts";

export type BaitId = "umpan-ikan" | "umpan-cacing" | "umpan-udang" | "umpan-cumi";

export interface BaitListing {
  id?: string;
  hargaMilli?: number;
  stok?: number;
}

/** Jenis umpan dari teks bebas (label tombol, nama dari API); "" bila tidak dikenali. */
export function normalizeUmpanType(raw: unknown): BaitId | "" {
  const s = String(raw || "").toLowerCase().trim();
  if (!s) return "";
  if (s.includes("ikan")) return "umpan-ikan";
  if (s.includes("cacing")) return "umpan-cacing";
  if (s.includes("udang")) return "umpan-udang";
  if (s.includes("cumi")) return "umpan-cumi";
  return "";
}

/** Harga fallback per butir (koin), dari config game 30 Nov 2026. */
const FALLBACK_BAIT_COST: Readonly<Record<BaitId, number>> = {
  "umpan-ikan": 0,
  "umpan-cumi": 0.5,
  "umpan-udang": 0.3,
  "umpan-cacing": 0.2
};

/**
 * Harga umpan PER BUTIR (koin). Harga live dari GET /api/pancing umpan[].hargaMilli menang;
 * fallback ke tabel config, lalu 0,5.
 */
export function umpanCostByType(active: unknown, umpanList: unknown = []): number {
  const norm = normalizeUmpanType(active);
  const list = Array.isArray(umpanList) ? (umpanList as BaitListing[]) : [];
  const live = list.find((u) => u && u.id === norm && typeof u.hargaMilli === "number" && Number.isFinite(u.hargaMilli));
  if (live && typeof live.hargaMilli === "number") return Math.max(0, live.hargaMilli) / 1000;
  return norm ? FALLBACK_BAIT_COST[norm] : 0.5;
}

const SHORT_NAMES: Readonly<Record<BaitId, string>> = {
  "umpan-ikan": "Ikan",
  "umpan-cumi": "Cumi",
  "umpan-udang": "Udang",
  "umpan-cacing": "Cacing"
};

export function umpanShortName(active: unknown): string {
  const norm = normalizeUmpanType(active);
  return norm ? SHORT_NAMES[norm] : "Umpan";
}

/** "Cumi ×3" saat lebih dari satu joran. */
export function formatBaitWithRods(active: unknown, rods: unknown = 1): string {
  const base = umpanShortName(active);
  const n = Math.round(Number(rods));
  return Number.isFinite(n) && n > 1 ? `${base} ×${Math.min(3, n)}` : base;
}

// ---- Joran ----

/** Jumlah joran dari state lemparan (kail), 1..3. */
export function castRodCount(castState: { kail?: unknown } | null | undefined): number {
  const n = Math.round(Number(castState?.kail));
  return Number.isFinite(n) && n >= 1 ? Math.min(3, n) : 1;
}

/**
 * Jumlah joran yang dipasang. Jatah harian dibatasi jumlah ikan, jadi 1 joran paling hemat umpan
 * di semua profil; pilihan manual 2/3 dihormati sampai batas kapal. Numpang selalu 1.
 */
export function desiredRodCount(strategi: unknown, joranMaks: unknown, rodMode: unknown = "auto"): number {
  const maxCap = Math.max(1, Math.min(3, Math.round(Number(joranMaks)) || 1));
  if (strategi === "numpang") return 1;
  if (rodMode === "1" || rodMode === "2" || rodMode === "3") return Math.min(Number(rodMode), maxCap);
  return 1;
}

interface RodButtonLike {
  getAttribute?(name: string): string | null;
  querySelector?(selector: string): { textContent: string | null } | null;
  textContent?: string | null;
}

const capRods = (raw: unknown): number | null => {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.min(3, Math.round(n)) : null;
};

/** Joran aktif dari tombol kail game ("2 dari 3" di aria-label, atau angka di <b>/teks). */
export function readActiveRodCount(btnKail: RodButtonLike | null | undefined): number | null {
  if (!btnKail) return null;
  const aria = typeof btnKail.getAttribute === "function" ? (btnKail.getAttribute("aria-label") || "") : "";
  const ariaMatch = aria.match(/(\d+)\s+dari\s+(\d+)/i);
  const fromAria = ariaMatch ? capRods(ariaMatch[1]) : null;
  if (fromAria !== null) return fromAria;
  const bEl = typeof btnKail.querySelector === "function" ? btnKail.querySelector("b") : null;
  const raw = String(bEl?.textContent || btnKail.textContent || "").trim();
  const numMatch = raw.match(/(\d+)/);
  return numMatch ? capRods(numMatch[1]) : null;
}

/** Joran maksimum kapal dari tombol kail ("dari N"), fallback ke profil. */
export function readBoatMaxRodCount(btnKail: RodButtonLike | null | undefined, fallback: unknown): number {
  const aria = typeof btnKail?.getAttribute === "function" ? (btnKail.getAttribute("aria-label") || "") : "";
  const ariaMax = aria.match(/dari\s+(\d+)/i);
  const fromAria = ariaMax ? capRods(ariaMax[1]) : null;
  if (fromAria !== null) return fromAria;
  return capRods(fallback) ?? 1;
}

/** Prioritas joran terbaik selain Joran Karang (Mode Ternak). */
export const NON_KARANG_ROD_PRIORITY: ReadonlyArray<{ id: string; nama: string }> = [
  { id: "joran-samudra", nama: "Joran Samudra" },
  { id: "joran-tonda", nama: "Joran Tonda" },
  { id: "joran-bambu", nama: "Joran Bambu" }
];

export function pickBestNonKarangRod(joranList: unknown = []): { id: string; nama: string } {
  const list = Array.isArray(joranList) ? (joranList as Array<{ id?: unknown; punya?: unknown; dipakai?: unknown } | null>) : [];
  const owned = new Set(
    list.filter((j) => j && (j.punya || j.dipakai || j.id === "joran-bambu")).map((j) => String(j?.id || "").toLowerCase())
  );
  owned.add("joran-bambu"); // Joran awal selalu dimiliki
  const fallback = NON_KARANG_ROD_PRIORITY[NON_KARANG_ROD_PRIORITY.length - 1]!;
  return NON_KARANG_ROD_PRIORITY.find((cand) => owned.has(cand.id)) ?? fallback;
}

// ---- Laut Lepas ----
// Syarat profil (config pancing 3a5rfgc5wb229.js, 30 Nov 2026): kapal-nelayan lepas_m 450 (kapal-besar
// 600 juga lolos), joran-samudra suka kuwe/tuna/layaran/marlin. Ikan laut lepas: tuna 40m, layaran 44m,
// marlin 50m, hanya di utara batas pelampung (z < -640).
export const LAUT_LEPAS_MIN_LEPAS_M = 450;
export const LAUT_LEPAS_TARGET_DEPTH = 50;
export const LAUT_LEPAS_KAPAL_IDS: ReadonlySet<string> = new Set(["kapal-nelayan", "kapal-besar"]);
export const LAUT_LEPAS_KAPAL_LABEL = "Kapal nelayan / Kapal besar"; // ui-text-allow: game boat names

export interface GearProfile {
  lepasM?: number;
  kapalId?: string;
  kapalNama?: string;
  joranId?: string;
}

/** Kesiapan profil Laut Lepas. Penumpang (numpang) tidak butuh kapal & joran endgame sendiri. */
export function lautLepasReadiness(profile: GearProfile | null | undefined, isNumpang: boolean) {
  const lepasM = profile?.lepasM || 0;
  const kapalId = String(profile?.kapalId || "").toLowerCase();
  const joranId = String(profile?.joranId || "").toLowerCase();
  const kapalOk = isNumpang || LAUT_LEPAS_KAPAL_IDS.has(kapalId) || lepasM >= LAUT_LEPAS_MIN_LEPAS_M;
  const joranOk = joranId.includes("samudra");
  return { kapalOk, joranOk, ready: kapalOk && (isNumpang || joranOk), isNumpang, lepasM, kapalNama: profile?.kapalNama || "" };
}

/** Laut Lepas: umpan-ikan (2.3x besar/raksasa) selama stoknya ada, selain itu Cumi. */
export const lautLepasBait = (umpanIkanStock: number): BaitId => (umpanIkanStock > 0 ? "umpan-ikan" : "umpan-cumi");

// ---- Ternak ----

export interface TernakProfile {
  loaded?: boolean;
  jualMaks?: number;
  jualHariIni?: number;
  tasMaks?: number;
  tasIkan?: number;
}

/** Target batch umpan-ikan Ternak: setelan pengguna (default 5), dibatasi sisa jatah jual (+ tas). */
export function ternakBatchTarget(ternakTarget: unknown, stopRule: unknown, profile: TernakProfile): number {
  const rawTarget = Math.round(Number(ternakTarget));
  const configured = Number.isFinite(rawTarget) && rawTarget > 0 ? Math.min(999, rawTarget) : 5;
  if (!profile.loaded) return configured;
  const sisaJual = Math.max(0, (profile.jualMaks ?? 0) - (profile.jualHariIni ?? 0));
  const sisaTas = Math.max(0, (profile.tasMaks ?? 0) - (profile.tasIkan ?? 0));
  const sisaTarget = stopRule === "sell-full" ? Math.max(1, sisaJual) : Math.max(1, sisaJual + sisaTas);
  return Math.min(configured, sisaTarget);
}

// ---- Target kedalaman ----

export interface TargetDepthInput {
  activeUmpan: string;
  strategi: string;
  justGoCastMode: string;
  lepasM: number;
  joranId: string;
  /** Id upgrade joran yang sudah dipasang sesi ini. */
  installedRods?: readonly string[];
}

export interface DepthPlan {
  minDepth: number;
  maxDepth?: number;
  optimalDepth: number;
  allowCrowdStopAt: number;
  targetFish: string;
  reason: string;
}

/** Target kedalaman & ikan paling bernilai sesuai joran aktif, jangkauan kapal (lepasM), dan umpan. */
export function targetDepthFor(input: TargetDepthInput): DepthPlan {
const { activeUmpan, strategi, justGoCastMode } = input;
const lepasM = input.lepasM || 0;
const installed = input.installedRods ?? [];
  const isIkanHidup = activeUmpan === "umpan-ikan";
  const isCumi = activeUmpan === "umpan-cumi";
  const isUdang = activeUmpan === "umpan-udang";
  const joranKey = (input.joranId || "").toLowerCase();
  const hasOffshoreAccess = lepasM > 0;

  const hasSamudra = joranKey.includes("samudra") || installed.some((j) => j.toLowerCase().includes("samudra"));
  const hasTonda = joranKey.includes("tonda") || installed.some((j) => j.toLowerCase().includes("tonda"));
  const hasKarang = joranKey.includes("karang") || installed.some((j) => j.toLowerCase().includes("karang"));

  // 0. Mode Ternak Umpan Ikan dengan Cacing: tetap di dangkal agar ikan kecil cepat didapat
  if (strategi === "ternak-ikan" && activeUmpan === "umpan-cacing") {
    return {
      minDepth: 2,
      maxDepth: 10,
      optimalDepth: 5,
      allowCrowdStopAt: 2,
      targetFish: "Small fish (made into Umpan, 2.3×)",
      reason: "Bait farm (Cacing in shallow water)"
    };
  }

  // 0b. Mode Just Go + Lempar + Cacing: cukup di perairan dangkal/menengah
  if (strategi === "just-go" && justGoCastMode === "lempar" && activeUmpan === "umpan-cacing") {
    return {
      minDepth: 2,
      maxDepth: 15,
      optimalDepth: 8,
      allowCrowdStopAt: 2,
      targetFish: "Small to medium fish (Lempar)",
      reason: "Just go · Cacing Lempar"
    };
  }

  // 0c. Profil Laut Lepas (endgame): masuk laut lepas ke zona marlin (≥50m), tuna/layaran ikut tersambar
  if (strategi === "laut-lepas" && hasOffshoreAccess) {
    const b = getBoatSafeBounds(lepasM);
    const maxReach = calcDepth(0, b.safeZ0);
    const minDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH, Math.max(41, Math.floor(maxReach - 3)));
    const optimalDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH + 5, Math.max(minDepth + 1, Math.floor(maxReach - 2)));
    return {
      minDepth,
      optimalDepth,
      allowCrowdStopAt: minDepth,
      targetFish: minDepth >= LAUT_LEPAS_TARGET_DEPTH
        ? "Marlin, Layaran, Tuna & Kuwe GT (Laut Lepas)"
        : "Tuna & Layaran (Laut Lepas)",
      reason: hasSamudra ? "Laut Lepas · Joran Samudra (2× giant fish)" : "Laut Lepas"
    };
  }

  // 0d. Mode Ternak Normal saat membakar umpan-ikan: bila kapal bisa ke laut lepas, sesuaikan kedalaman dengan batas kapal
  if (strategi === "ternak-ikan" && isIkanHidup && hasOffshoreAccess) {
    const b = getBoatSafeBounds(lepasM);
    const maxReach = calcDepth(0, b.safeZ0);
    const minDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH, Math.max(25, Math.floor(maxReach - 5)));
    const optimalDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH + 5, Math.max(minDepth + 1, Math.floor(maxReach - 2)));
    return {
      minDepth,
      optimalDepth,
      allowCrowdStopAt: minDepth,
      targetFish: minDepth >= LAUT_LEPAS_TARGET_DEPTH
        ? "Marlin, Layaran, Tuna & Kuwe GT (2.3×)"
        : minDepth >= 40
        ? "Tuna, Layaran & Kuwe GT (2.3×)"
        : "Kuwe GT & Barakuda (2.3×)",
      reason: "Bait farm · fish Umpan (2.3× on Laut Lepas)"
    };
  }

  // 1. Umpan Ikan Hidup (2.3x), Umpan Cumi (1.7x), atau Joran Samudra: Target Ikan Raksasa
  if (hasSamudra || isIkanHidup || isCumi) {
    const targetFish = hasOffshoreAccess
      ? "Kuwe GT, Barakuda, Tuna/Marlin (Laut Lepas)"
      : "Barakuda (≥24m) & Kuwe GT (≥30m)";
    return {
      minDepth: 25,
      optimalDepth: hasOffshoreAccess ? 35 : 28,
      allowCrowdStopAt: 25,
      targetFish,
      reason: isIkanHidup
        ? "Fish Umpan (2.3× big fish)"
        : hasSamudra
        ? "Joran Samudra (2× giant fish)"
        : "Cumi Umpan (best-paying fish in the bay)"
    };
  }

  // 2. Joran Tonda: Target Ikan Cepat (Tenggiri 20m, Cakalang 18m)
  if (hasTonda) {
    return {
      minDepth: 20,
      optimalDepth: 24,
      allowCrowdStopAt: 19,
      targetFish: "Tenggiri & Cakalang",
      reason: "Joran Tonda (1.8× fast fish)"
    };
  }

  // 3. Joran Karang / Umpan Udang: Target Ikan Sedang/Besar (Tongkol 15m, Kerapu 12m)
  if (hasKarang || isUdang) {
    return {
      minDepth: 15,
      optimalDepth: 18,
      allowCrowdStopAt: 14,
      targetFish: "Tongkol & Kerapu",
      reason: hasKarang ? "Joran Karang (1.8× reef fish)" : "Udang Umpan"
    };
  }

  // 4. Joran Bambu + Umpan Cacing: Target Pemula (Kakap 8m, Bawal 6m)
  return {
    minDepth: 8,
    optimalDepth: 12,
    allowCrowdStopAt: 7,
    targetFish: "Kakap & Bawal",
    reason: "Joran Bambu & Cacing (beginner targets)"
  };
}
