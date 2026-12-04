// Aturan hasil tangkapan mancing: harga ikan, deteksi sampah, keputusan jual/simpan/umpan, dan
// aturan berhenti. Murni: pembacaan DOM kartu hasil tetap di content script, modul ini hanya
// menerima teks/angka yang sudah dibaca.

export const roundCoin = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

const parseCoin = (raw: string | undefined): number | null => {
  if (!raw) return null;
  const p = parseFloat(raw.replace(",", "."));
  return !isNaN(p) && p > 0 ? p : null;
};

/** Harga yang tertulis di kartu hasil ("Dijual: 1,2 koin") atau tombol jual ("+1,2"). Teks game. */
export function parseListedPrice(cardText: string, sellButtonText: string | null): number | null {
  const listed = parseCoin(cardText.match(/Dijual:\s*([\d,\.]+)\s*koin/i)?.[1]);
  if (listed !== null) return listed;
  return sellButtonText === null ? null : parseCoin(sellButtonText.match(/\+\s*([\d,\.]+)/)?.[1]);
}

/** Perkiraan harga (koin) dari nama, kelas, dan berat bila kartu hasil tidak mencantumkan harga. */
export function estimateFishPrice(fishName: string | null | undefined, fishClass: string | null | undefined,
  fishWeight: string | null | undefined): number {
  let gram = 0;
  if (fishWeight) {
    const gMatch = fishWeight.match(/([\d,\.]+)\s*g/i);
    const kgMatch = fishWeight.match(/([\d,\.]+)\s*kg/i);
    if (gMatch?.[1]) gram = parseFloat(gMatch[1].replace(",", "."));
    else if (kgMatch?.[1]) gram = parseFloat(kgMatch[1].replace(",", ".")) * 1000;
  }

  const nameLower = (fishName || "").toLowerCase();
  const classLower = (fishClass || "").toLowerCase();

  if (nameLower.includes("sandal") || classLower.includes("sampah")) return 0;

  // Ikan laut lepas spesifik
  const scaled = (minG: number, spanG: number, baseMilli: number, bonusMilli: number) => {
    const t = Math.min(1, Math.max(0, (gram - minG) / spanG));
    return (baseMilli + t * bonusMilli) / 1000;
  };
  if (nameLower.includes("tuna")) return scaled(15000, 45000, 2400, 1600);
  if (nameLower.includes("layaran")) return scaled(20000, 35000, 2700, 1800);
  if (nameLower.includes("marlin")) return scaled(40000, 80000, 3400, 2200);

  // Standar per kelas (+15% max scaling menurut berat di kelasnya)
  let baseMilli = 400; // kecil
  let minGram = 100;
  let maxGram = 300;
  const has = (...words: string[]) => words.some((w) => nameLower.includes(w));
  if (classLower.includes("raksasa") || has("barakuda", "kuwe")) {
    baseMilli = 2500; minGram = 5000; maxGram = 32000;
  } else if (classLower.includes("besar") || has("kerapu", "tongkol", "tenggiri", "cakalang", "lemadang")) {
    baseMilli = 1400; minGram = 1200; maxGram = 9000;
  } else if (classLower.includes("sedang") || has("kakap", "baronang", "bawal")) {
    baseMilli = 800; minGram = 300; maxGram = 2200;
  }

  let bonusRatio = 0;
  if (gram > minGram && maxGram > minGram) {
    bonusRatio = Math.min(1, Math.max(0, (gram - minGram) / (maxGram - minGram))) * 0.15;
  }
  return Math.round(baseMilli * (1 + bonusRatio)) / 1000;
}

/** Sampah laut menurut nama/kelas/teks kartu (tombol "Buang" di kartu dicek terpisah oleh pemanggil). */
export function isTrashLabel(fishName: string | null | undefined, fishClass: string | null | undefined, cardText: string): boolean {
  return (fishName || "").toLowerCase().includes("sandal") ||
    (fishClass || "").toLowerCase().includes("sampah") ||
    cardText.toLowerCase().includes("sampah laut");
}

export interface LootButtons {
  buang?: boolean;
  umpanIkan?: boolean;
  jual?: boolean;
  simpan?: boolean;
  makan?: boolean;
  lepas?: boolean;
}

export interface LootConfig {
  smartTas?: boolean;
  autoJualSampah?: boolean;
  autoUmpanIkan?: boolean;
  strategiUmpan?: string;
  ternakMode?: string;
  autoSimpan?: boolean;
  autoJualTasPenuh?: boolean;
  sellMethod?: string;
  sellMinPrice?: unknown;
}

export interface LootInput {
  isTrash: boolean;
  isSmallFish?: boolean;
  isBigClass?: boolean;
  sellPrice: number;
  baitCost: number;
  sisaJual: number;
  sisaTas: number;
  minTasFishPrice?: number | null;
  config: LootConfig;
  availableButtons: LootButtons;
}

export type LootAction =
  | "SIMPAN" | "JUAL" | "MAKAN" | "LEPAS" | "BUANG" | "JUAL_SAMPAH" | "JADIKAN_UMPAN" | "JUAL_TAS_PENUH" | "NONE";

export function decideSmartLootAction({
  isTrash, sellPrice, sisaJual, sisaTas, minTasFishPrice = null, config, availableButtons
}: LootInput): LootAction {
  const canKeepBySmartTas = !(
    config.smartTas &&
    sisaTas === 1 &&
    minTasFishPrice !== null &&
    roundCoin(sellPrice) <= roundCoin(minTasFishPrice)
  );
  // allowSell=false saat ikan di bawah harga minimum Metode Jual: Smart Tas tidak boleh menjualnya.
  const resolveSaveOrSkip = (allowSell: boolean): LootAction => {
    if (canKeepBySmartTas) return "SIMPAN";
    if (allowSell && sisaJual > 0 && availableButtons.jual) return "JUAL";
    if (availableButtons.makan) return "MAKAN";
    if (availableButtons.lepas) return "LEPAS";
    if (availableButtons.buang) return "BUANG";
    return "SIMPAN";
  };

  if (isTrash && config.autoJualSampah) {
    if (availableButtons.buang) return "BUANG";
    if (availableButtons.jual) return "JUAL_SAMPAH";
  }

  // Prioritaskan jadikan umpan-ikan (2.3x) bila opsi tersedia di kartu hasil; jika tidak tersedia, ikuti Metode Jual
  if (config.autoUmpanIkan !== false && !isTrash && availableButtons.umpanIkan) {
    return "JADIKAN_UMPAN";
  }

  // Semua strategi (termasuk Ternak Agresif) memakai aturan Metode Jual yang sama; tidak ada aturan jual khusus mode.
  const minPrice =
    typeof config.sellMinPrice === "number" && Number.isFinite(config.sellMinPrice) && config.sellMinPrice >= 0
      ? config.sellMinPrice
      : 1.0;

  // Prioritas Metode Jual "above-min": ikan >= minimum dijual selama kuota jual ada (cabang JUAL di bawah);
  // jika kuota jual penuh, ikan masuk Tas lewat Smart Tas. Ikan di bawah minimum tidak pernah lewat JUAL
  // biasa: disimpan (Smart Tas memilih yang termahal), dan saat Tas penuh Smart Tas yang mengatur, bukan
  // Jual Tas Penuh. Jual Tas Penuh hanya dipakai bila Smart Tas mati.
  if (config.sellMethod === "above-min" && roundCoin(sellPrice) < roundCoin(minPrice)) {
    if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) return resolveSaveOrSkip(false);
    if (!config.smartTas && config.autoJualTasPenuh && sisaJual > 0 && availableButtons.jual) return "JUAL_TAS_PENUH";
    if (availableButtons.makan) return "MAKAN";
    if (availableButtons.lepas) return "LEPAS";
    return "NONE";
  }

  if (sisaJual > 0 && availableButtons.jual) return "JUAL";
  if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) return resolveSaveOrSkip(true);
  if (config.autoJualTasPenuh && sisaJual > 0 && availableButtons.jual) return "JUAL_TAS_PENUH";
  if (availableButtons.makan) return "MAKAN";
  if (availableButtons.lepas) return "LEPAS";
  return "NONE";
}

export interface QuotaProfile {
  loaded?: boolean;
  jualMaks: number;
  jualHariIni: number;
  tasMaks: number;
  tasIkan: number;
}

/** Pesan berhenti bila aturan stop terpenuhi, atau null untuk lanjut. */
export function evaluateStopRule(stopRule: string, profile: QuotaProfile | null | undefined) {
  if (!profile || !profile.loaded) return null;
  const sisaJual = Math.max(0, profile.jualMaks - profile.jualHariIni);
  const sisaTas = Math.max(0, profile.tasMaks - profile.tasIkan);
  const totalSlot = profile.jualMaks + profile.tasMaks;

  if (stopRule === "sell-full" && sisaJual === 0) {
    return {
      title: `Sell quota used (${profile.jualMaks}/${profile.jualMaks})`,
      detail: `Daily sell target reached (Tas: ${profile.tasIkan}/${profile.tasMaks}). Change "Stop when" in Setup to keep filling Tas.`,
      tone: "ok" as const,
      state: "completed" as const
    };
  }
  if (stopRule === "all-full" && sisaJual === 0 && sisaTas === 0) {
    return {
      title: `Target reached (${totalSlot}/${totalSlot})`,
      detail: `Sold ${profile.jualMaks}/${profile.jualMaks} and Tas is full (${profile.tasMaks}/${profile.tasMaks}). Stopped to save Umpan.`,
      tone: "ok" as const,
      state: "completed" as const
    };
  }
  return null;
}
