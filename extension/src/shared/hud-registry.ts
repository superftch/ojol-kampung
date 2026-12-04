// Daftar panel HUD yang ditampilkan di tab HUD popup (docs/UX-GUIDELINES.md §3.2–3.4). Data murni:
// dipakai popup (render baris) dan content script (validasi kunci reset posisi). Kunci posisi
// harus sama dengan `storageKey` makeDraggable di fitur masing-masing (diuji di tests).
import type { IconName } from "./icons/icon-map.ts";
import type { RunFeature } from "./run-state.ts";

/**
 * persistent = panel bisa disembunyikan lewat popup (punya kunci visibilitas). contextual = ikut
 * halaman/area aktivitasnya; tidak punya toggle visibilitas karena bisa menghilangkan satu-satunya
 * kontrol Stop (§3.4).
 */
export type HudPanelKind = "persistent" | "contextual";

export interface HudPanel {
  id: string;
  label: string;
  /** ID ikon semantik (placeholder fungsional R3; aset final R4). Dekoratif: label tetap teks. */
  icon: IconName;
  kind: HudPanelKind;
  /** Kunci localStorage posisi (satu per permukaan; Diving punya radar & kompas). */
  posKeys: readonly string[];
  /** Kunci chrome.storage.local visibilitas (hanya persistent). */
  visibilityKey?: string;
  /** Visibilitas bawaan bila kunci belum pernah disimpan. */
  defaultVisible?: boolean;
  /** Fitur yang melaporkan status eksekusi (lihat shared/run-state). Tanpa ini: tidak ada status. */
  runFeature?: RunFeature;
  /** Di mana panel kontekstual muncul (teks bantu). */
  where?: string;
}

export const HUD_PANELS: readonly HudPanel[] = [
  { id: "ojol", icon: "ojol", label: "Ojol", kind: "persistent", posKeys: ["ks_hud_pos_ojol"], visibilityKey: "ks_ojol_hud_visible", runFeature: "ojol" },
  { id: "kerja", icon: "kerja", label: "Kerja", kind: "persistent", posKeys: ["ks_auto_kerja_hud_pos"], visibilityKey: "ks_kerja_hud_visible", runFeature: "kerja" },
  { id: "kebutuhan", icon: "kebutuhan", label: "Kebutuhan", kind: "persistent", posKeys: ["ks_hud_pos_kebutuhan"], visibilityKey: "ks_kebutuhan_hud_visible", runFeature: "kebutuhan" },
  { id: "minigame", icon: "minigame", label: "Minigame", kind: "persistent", posKeys: ["ks_hud_pos_minigame"], visibilityKey: "ks_minigame_hud_visible", runFeature: "minigame" },
  { id: "airsoft", icon: "airsoft", label: "Airsoft", kind: "persistent", posKeys: ["ks_hud_pos_airsoft"], visibilityKey: "ks_airsoft_hud_visible", defaultVisible: true },
  { id: "mancing", icon: "mancing", label: "Mancing", kind: "contextual", posKeys: ["ks_hud_pos_mancing"], where: "Mancing page" },
  { id: "diving", icon: "diving", label: "Diving", kind: "contextual", posKeys: ["ks_hud_pos_diving_radar", "ks_hud_pos_compass"], where: "Diving page · radar and compass" },
  { id: "berburu", icon: "berburu", label: "Berburu", kind: "contextual", posKeys: ["ks_berburu_hud_pos"], where: "Berburu page" },
  { id: "tpu", icon: "tpu", label: "TPU", kind: "contextual", posKeys: ["ks_tpu_hud_pos"], where: "TPU area" },
  { id: "futsal", icon: "futsal", label: "Futsal", kind: "contextual", posKeys: ["ks_futsal_hud_pos"], where: "During a match" }
];

export const HUD_POSITION_KEYS: readonly string[] = HUD_PANELS.flatMap((p) => p.posKeys);

export const RESET_HUD_POSITIONS = "KS_RESET_HUD_POSITIONS";

export interface ResetHudPositionsMessage { type: typeof RESET_HUD_POSITIONS; keys: string[] }

/**
 * Pesan reset dari popup. Hanya kunci posisi yang terdaftar yang diterima, sehingga pesan tidak
 * bisa dipakai menghapus kunci localStorage lain. Mengembalikan kunci tervalidasi, atau null.
 */
export function parseResetHudPositions(msg: unknown): string[] | null {
  if (typeof msg !== "object" || msg === null) return null;
  const { type, keys } = msg as { type?: unknown; keys?: unknown };
  if (type !== RESET_HUD_POSITIONS || !Array.isArray(keys)) return null;
  const valid = keys.filter((k): k is string => typeof k === "string" && HUD_POSITION_KEYS.includes(k));
  return [...new Set(valid)];
}
