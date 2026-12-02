// Setelan Auto-Mancing yang disimpan di localStorage (`ks_mancing_settings_v1`): nilai yang valid,
// pemulihan dari data tersimpan (bisa versi lama, rusak, atau diubah halaman), dan serialisasi.
// Murni: pembacaan/penulisan localStorage tetap di content script.
import { normalizePinnedCrew, type PinnedCrew } from "./crew.ts";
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
