// Setelan Auto-Mancing yang disimpan di localStorage (`ks_mancing_settings_v1`): nilai yang valid,
// pemulihan dari data tersimpan (bisa versi lama, rusak, atau diubah halaman), dan serialisasi.
// Murni: pembacaan/penulisan localStorage tetap di content script.
import { normalizePinnedCrew, type PinnedCrew } from "./crew.ts";
import { MANCING_TEXT } from "./hud.ts";
import { roundCoin } from "./loot.ts";

export const SETTINGS_KEY = "ks_mancing_settings_v1";
export const VALID_STRATEGIES = new Set(["", "just-go", "cumi", "ternak-ikan", "laut-lepas", "numpang"]);
export const VALID_JUSTGO_UMPAN = new Set(["umpan-cacing", "umpan-udang", "umpan-cumi", "umpan-ikan"]);
export const VALID_CAST_MODES = new Set(["celup", "lempar"]);
export const VALID_TERNAK_MODES = new Set(["normal", "agresif"]);
export const VALID_STOP_RULES = new Set(["all-full", "sell-full", "bait-empty"]);
export const VALID_ROD_MODES = new Set(["auto", "1", "2", "3"]);
export const VALID_SELL_METHODS = new Set(["all", "above-min"]);
export const VALID_TABS = new Set(["main", "lobby", "ikan", "history", "settings"]);
export const VALID_CREW_MODES = new Set(["pilot", "numpang"]);

const BOOL_KEYS = [
  "modeNatural", "autoCelup", "autoSentak", "autoGulung",
  "autoSimpan", "autoJualTasPenuh", "autoJualSampah",
  "autoJaring", "autoLampu", "autoNavigasi", "autoUmpan", "autoUpgrade", "autoPindahKulkas", "smartTas",
  "templateCustom", "settingsCollapsed"
] as const;

type BoolKey = (typeof BOOL_KEYS)[number];

/** Bagian konfigurasi runtime yang dipulihkan/disimpan. Objek konfigurasi asli punya field lain. */
export type MancingSettings = { [K in BoolKey]?: boolean } & {
  strategiUmpan?: string;
  preferredUmpan?: string;
  justGoUmpan?: string;
  justGoCastMode?: string;
  ternakMode?: string;
  ternakTarget?: number;
  stopRule?: string;
  rodCountMode?: string;
  sellMethod?: string;
  sellMinPrice?: number;
  activeTab?: string;
  crewMode?: string;
  pinnedCrew?: PinnedCrew[];
  pilotTemplate?: string;
  autoUmpanIkan?: boolean;
  lootMode?: string;
  zeroLossGuard?: boolean;
  selectiveRelease?: boolean;
};

export const usesIkanCumiBait = (strategi: unknown): boolean => strategi === "laut-lepas" || strategi === "numpang";

export const isTernakAgresifMode = (cfg: MancingSettings | null | undefined): boolean =>
  cfg?.strategiUmpan === "ternak-ikan" && cfg?.ternakMode === "agresif";

const pick = (value: unknown, allowed: ReadonlySet<string>): string | undefined =>
  typeof value === "string" && allowed.has(value) ? value : undefined;
const nonNegative = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/**
 * Terapkan setelan tersimpan ke `config` (dimutasi dan dikembalikan). Field tak valid diabaikan.
 * Beberapa nilai selalu dipaksa (Jual Semua, Zero-Loss, mode Pilot) apa pun isi data lama.
 */
export function applySavedSettings<T extends MancingSettings>(config: T, saved: unknown): T {
  if (!saved || typeof saved !== "object") return config;
  const s = saved as Record<string, unknown>;

  config.justGoUmpan = pick(s.justGoUmpan, VALID_JUSTGO_UMPAN) ?? config.justGoUmpan;
  config.justGoCastMode = pick(s.justGoCastMode, VALID_CAST_MODES) ?? config.justGoCastMode;
  config.ternakMode = pick(s.ternakMode, VALID_TERNAK_MODES) ?? config.ternakMode;
  const ternakTarget = nonNegative(s.ternakTarget);
  if (ternakTarget !== undefined) config.ternakTarget = Math.min(999, Math.round(ternakTarget));

  const strategi = pick(s.strategiUmpan, VALID_STRATEGIES);
  if (strategi !== undefined) {
    config.strategiUmpan = strategi;
    if (strategi === "ternak-ikan") config.preferredUmpan = "umpan-cacing";
    else if (strategi === "cumi") config.preferredUmpan = "umpan-cumi";
    else if (usesIkanCumiBait(strategi)) config.preferredUmpan = "umpan-ikan";
    else if (strategi === "just-go") config.preferredUmpan = config.justGoUmpan;
  }
  // Selalu prioritaskan jadikan umpan bila opsi tersedia, selain itu Jual Semua + Zero-Loss aktif permanen
  config.autoUmpanIkan = true;
  config.lootMode = "jual-semua";
  config.zeroLossGuard = true;
  config.selectiveRelease = false;

  config.stopRule = pick(s.stopRule, VALID_STOP_RULES) ?? config.stopRule;
  config.rodCountMode = pick(s.rodCountMode, VALID_ROD_MODES) ?? config.rodCountMode;
  config.sellMethod = pick(s.sellMethod, VALID_SELL_METHODS) ?? config.sellMethod;
  const sellMinPrice = nonNegative(s.sellMinPrice);
  if (sellMinPrice !== undefined) config.sellMinPrice = roundCoin(sellMinPrice);
  config.activeTab = pick(s.activeTab, VALID_TABS) ?? config.activeTab;

  // Mode kapal selalu default ke "pilot" saat halaman dibuka agar Template selalu tampil;
  // user tetap bisa klik tombol "Numpang" secara manual kapan saja untuk sesi tersebut.
  config.crewMode = "pilot";
  if (Array.isArray(s.pinnedCrew)) config.pinnedCrew = normalizePinnedCrew(s.pinnedCrew);
  const pilotTemplate = pick(s.pilotTemplate, VALID_STRATEGIES);
  if (pilotTemplate !== undefined && pilotTemplate !== "numpang") config.pilotTemplate = pilotTemplate;
  // Pilot tidak boleh memakai profil numpang.
  if (config.strategiUmpan === "numpang") config.strategiUmpan = config.pilotTemplate || "";

  for (const key of BOOL_KEYS) {
    const value = s[key];
    if (typeof value === "boolean") config[key] = value;
  }
  if (isTernakAgresifMode(config)) config.autoUmpan = true;
  return config;
}

/** Bentuk yang ditulis ke localStorage (kunci sama dengan v2 agar setelan lama tetap terbaca). */
export function serializeSettings(config: MancingSettings) {
  return {
    strategiUmpan: config.strategiUmpan,
    crewMode: config.crewMode,
    pilotTemplate: config.pilotTemplate,
    pinnedCrew: config.pinnedCrew,
    justGoUmpan: config.justGoUmpan,
    justGoCastMode: config.justGoCastMode,
    ternakMode: config.ternakMode,
    ternakTarget: Math.max(0, Math.min(999, Math.round(Number(config.ternakTarget) || 0))),
    lootMode: "jual-semua",
    sellMethod: config.sellMethod,
    sellMinPrice: roundCoin(config.sellMinPrice),
    stopRule: config.stopRule,
    rodCountMode: config.rodCountMode,
    templateCustom: config.templateCustom,
    settingsCollapsed: config.settingsCollapsed,
    activeTab: config.activeTab,
    modeNatural: config.modeNatural,
    zeroLossGuard: true,
    autoCelup: config.autoCelup,
    autoSentak: config.autoSentak,
    autoGulung: config.autoGulung,
    autoSimpan: config.autoSimpan,
    autoJualTasPenuh: config.autoJualTasPenuh,
    autoJualSampah: config.autoJualSampah,
    autoJaring: config.autoJaring,
    autoLampu: config.autoLampu,
    autoNavigasi: config.autoNavigasi,
    autoUmpan: config.autoUmpan,
    autoUpgrade: config.autoUpgrade,
    autoPindahKulkas: config.autoPindahKulkas,
    smartTas: config.smartTas
  };
}

/** Konfigurasi runtime default Auto-Mancing (objek baru tiap panggilan; dimutasi oleh HUD). */
export function createDefaultMancingConfig() {
  return {
    autoMancing: false,
    modeNatural: true,       // Gerakan natural manusiawi: refleks acak, micro-jitter, jeda observasi
    zeroLossGuard: true,     // Proteksi anti-putus & anti-lepas tali 100%
    autoCelup: true,         // Mode Celup: kail lurus ke bawah untuk ikan besar di laut dalam
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoJual: false,
    smartProfit: true,           // Dipertahankan untuk kompatibilitas internal
    lootMode: "jual-semua",      // Jadikan umpan bila tersedia, selain itu mengikuti Metode Jual
    sellMethod: "all",           // "all" (Jual semua) | "above-min" (Jual >= sellMinPrice, sisanya simpan)
    sellMinPrice: 1.0,           // Batas minimal harga jual (koin) saat sellMethod === "above-min" (mis. 1.0 -> > 0.99 dijual)
    stopRule: "all-full",        // "all-full" (50/50) | "sell-full" (30/30) | "bait-empty" (sampai umpan habis)
    rodCountMode: "1",           // "1" (paksa 1 joran di semua preset) | "auto" | "2" | "3"
    selectiveRelease: false,     // Selalu OFF (tidak buang/lepas ikan ke laut)
    templateCustom: false,       // True bila pengguna mengubah Settings setelah memilih Template
    settingsCollapsed: false,    // Dipertahankan untuk kompatibilitas backward
    activeTab: "main",           // Tab HUD aktif: "main" | "history" | "settings"
    justGoUmpan: "umpan-cumi",   // Pilihan umpan untuk template Just Go: cacing | udang | cumi | ikan
    justGoCastMode: "celup",     // Pilihan gaya lempar untuk template Just Go: "celup" | "lempar"
    ternakMode: "normal",        // Mode Ternak: "normal" (kumpul target -> >=25m jual) | "agresif" (fokus umpan-ikan terus, selain itu buang)
    ternakTarget: 5,             // Target jumlah umpan-ikan (Normal: batch ke >=25m; Agresif: stop otomatis saat tercapai, 0 = tanpa batas)
    autoJaring: true,            // Otomatis tebar jaring untuk dapat umpan gratis harian
    autoLampu: true,             // Otomatis nyalakan lampu kapal saat malam (18.30 - 04.30) agar ikan lebih ramai
    singleRodProfit: true,       // Selalu ON: jaga jumlah joran sesuai profil (1 joran; Laut Lepas = joran maks kapal, hingga 3)
    autoJualTasPenuh: true,      // Jika tas ikan penuh, otomatis jual agar tangkapan tidak sia-sia
    autoJualSampah: true,        // Otomatis buang/jual sampah laut (Sandal jepit, dll)
    autoUmpan: false,            // Opt-in (OFF default): otomatis beli umpan terpilih saat stok 0 (kecuali Ternak selalu Cacing)
    autoUmpanIkan: true,         // Selalu jadikan umpan-ikan (2.3x) bila tombol tersedia, selain itu jual
    autoUpgrade: false,          // Opt-in (OFF default): otomatis beli upgrade joran & pendingin bernilai tinggi
    autoPindahKulkas: false,     // Opt-in (OFF default): otomatis pindah ikan laut dari Tas ke Kulkas rumah
    smartTas: false,             // Sisakan 1 slot Tas & makan ikan termurah bila penuh agar isi Tas selalu ikan termahal
    autoNavigasi: true,          // Otomatis arahkan & kemudikan kapal ke kedalaman paling worth it sesuai umpan & joran
    preferredUmpan: "umpan-cumi", // "umpan-cumi" / "umpan-udang" / "umpan-cacing" / "umpan-ikan"
    strategiUmpan: "",           // Template aktif: "just-go" | "cumi" | "ternak-ikan" | "laut-lepas" | "numpang"
    crewMode: "pilot",           // Mode kapal: "pilot" (kemudi sendiri + ajak teman) | "numpang" (ikut kapal teman, auto terima ajakan)
    pilotTemplate: "",           // Template Pilot terakhir, dipulihkan saat kembali dari mode Numpang
    pinnedCrew: [] as PinnedCrew[],            // Kru di-pin (mode Pilot): [{id, nama}] -> otomatis diajak ulang bila turun/ter-kick
    baseMaxTension: 80,          // % batas atas default saat mode Natural mati (saat Natural ON acak 70-85%)
    baseMinTension: 35,          // % batas bawah default saat mode Natural mati (saat Natural ON acak 29-45%)
    reelMinRange: [29, 45],      // Rentang acak mulai gulung (mode Natural)
    reelMaxRange: [70, 85]       // Rentang acak lepas gulung (mode Natural, tetap dilindungi anti-putus)
  };
}

export type MancingConfig = ReturnType<typeof createDefaultMancingConfig>;

/** Nilai setelan yang diterapkan tiap Template (profil) HUD. */
export const MANCING_TEMPLATES: Readonly<Record<string, Readonly<Partial<MancingConfig>>>> = {
  "just-go": {
    strategiUmpan: "just-go",
    lootMode: "jual-semua",
    sellMethod: "all",
    rodCountMode: "1",
    autoUmpanIkan: true,
    stopRule: "all-full",
    modeNatural: true,
    zeroLossGuard: true,
    autoCelup: true,
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoNavigasi: true,
    autoJaring: true,
    autoLampu: true,
    autoJualTasPenuh: true,
    autoJualSampah: true,
    autoUmpan: false,
    autoUpgrade: false
  },
  cumi: {
    strategiUmpan: "cumi",
    preferredUmpan: "umpan-cumi",
    lootMode: "jual-semua",
    sellMethod: "all",
    rodCountMode: "1",
    autoUmpanIkan: true,
    stopRule: "all-full",
    modeNatural: true,
    zeroLossGuard: true,
    autoCelup: true,
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoNavigasi: true,
    autoJaring: true,
    autoLampu: true,
    autoJualTasPenuh: true,
    autoJualSampah: true,
    autoUmpan: false,
    autoUpgrade: false
  },
  "ternak-ikan": {
    strategiUmpan: "ternak-ikan",
    preferredUmpan: "umpan-cacing",
    lootMode: "jual-semua",
    sellMethod: "all",
    rodCountMode: "1",
    autoUmpanIkan: true,
    stopRule: "all-full",
    modeNatural: true,
    zeroLossGuard: true,
    autoCelup: true,
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoNavigasi: true,
    autoJaring: true,
    autoLampu: true,
    autoJualTasPenuh: true,
    autoJualSampah: true,
    smartTas: true,
    autoUmpan: false,
    autoUpgrade: false
  },
  // Endgame: Kapal nelayan (lepas_m 450) atau Kapal besar (lepas_m 600), keduanya 3 joran + jaring besar + lampu; + Joran samudra (2x kuwe/tuna/layaran/marlin)
  "laut-lepas": {
    strategiUmpan: "laut-lepas",
    preferredUmpan: "umpan-ikan",
    lootMode: "jual-semua",
    sellMethod: "all",
    rodCountMode: "1",
    autoUmpanIkan: true,
    stopRule: "all-full",
    modeNatural: true,
    zeroLossGuard: true,
    autoCelup: true,
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoNavigasi: true,
    autoJaring: true,
    autoLampu: true,
    autoJualTasPenuh: true,
    autoJualSampah: true,
    autoUmpan: false,
    autoUpgrade: false
  },
  // Numpang: ikut kapal teman (fitur Naik bareng). Kapten yang mengemudi, penumpang 1 joran & umpan sendiri.
  numpang: {
    strategiUmpan: "numpang",
    preferredUmpan: "umpan-ikan",
    lootMode: "jual-semua",
    sellMethod: "all",
    rodCountMode: "1",
    autoUmpanIkan: true,
    stopRule: "all-full",
    modeNatural: true,
    zeroLossGuard: true,
    autoCelup: true,
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoNavigasi: false,
    autoJaring: true,
    autoLampu: true,
    autoJualTasPenuh: true,
    autoJualSampah: true,
    autoUmpan: false,
    autoUpgrade: false
  }
};

/** Perubahan plan yang menunggu konfirmasi saat Auto-Mancing berjalan. */
export interface PlanChange {
  type: "template" | "bait" | "castMode" | "ternakMode";
  value: string;
}

/**
 * Teks konfirmasi ganti plan, termasuk peringatan bila stok umpan target 0 dan Auto Umpan tidak
 * akan membelinya (loop bisa berhenti sendiri).
 */
export function describePlanChange(pending: PlanChange | null | undefined, currentConfig: MancingSettings, ownedStock: number | null = null) {
  if (!pending) return null;
  const tplNames = MANCING_TEXT.templates;
  const baitNames: Record<string, string> = {
    "umpan-ikan": "Ikan Kecil Hidup", // ui-text-allow: game item names
    "umpan-cumi": "Potongan Cumi",
    "umpan-udang": "Udang Hidup",
    "umpan-cacing": "Cacing Laut"
  };
  let label = "";
  let targetBait = "";
  if (pending.type === "template") {
    label = `the ${tplNames[pending.value] || pending.value} template`;
    targetBait =
      pending.value === "ternak-ikan"
        ? "umpan-cacing"
        : pending.value === "cumi" || usesIkanCumiBait(pending.value)
        ? "umpan-cumi"
        : currentConfig.justGoUmpan || "umpan-cumi";
  } else if (pending.type === "bait") {
    label = baitNames[pending.value] || pending.value;
    targetBait = pending.value;
  } else if (pending.type === "castMode") {
    label = pending.value === "lempar" ? "Lempar" : "Celup";
    targetBait = currentConfig.justGoUmpan || "umpan-cumi";
  } else if (pending.type === "ternakMode") {
    label = `${tplNames["ternak-ikan"]} · ${MANCING_TEXT.ternakModes[pending.value === "agresif" ? "agresif" : "normal"]}`;
    targetBait = "umpan-cacing";
  }
  const willBecomeTernakAgresif =
    (pending.type === "ternakMode" && pending.value === "agresif") ||
    (pending.type === "template" && pending.value === "ternak-ikan" && currentConfig.ternakMode === "agresif");
  const willResetAutoUmpan = pending.type === "template" && Boolean(currentConfig.autoUmpan) && !willBecomeTernakAgresif;
  const stockNum = typeof ownedStock === "number" ? ownedStock : null;
  const baitEmptyRisk = !willBecomeTernakAgresif && stockNum !== null && stockNum <= 0 && (!currentConfig.autoUmpan || willResetAutoUmpan);
  const baitLabel = baitNames[targetBait] || targetBait;
  const detail = baitEmptyRisk
    ? `Mancing is running and you have 0 ${baitLabel}. Switching to ${label} may stop the run.`
    : `Mancing is running. Switch the plan to ${label}?`;
  return { label, targetBait, baitEmptyRisk, detail };
}
