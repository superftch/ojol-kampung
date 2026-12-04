// Daftar panel HUD yang ditampilkan di tab HUD popup (docs/UX-GUIDELINES.md §3.2–3.4). Data murni:
// dipakai popup (render baris) dan content script (validasi kunci reset posisi). Kunci posisi
// harus sama dengan `storageKey` makeDraggable di fitur masing-masing (diuji di tests).
import type { IconName } from "./icons/icon-map.ts";
import type { RunFeature } from "./run-state.ts";
import { UI_TEXT } from "./ui-text.ts";
import { WORKSPACE_DOCK_POS_KEY } from "./workspace/flags.ts";

/**
 * persistent = panel bisa disembunyikan lewat popup (punya kunci visibilitas). contextual = ikut
 * halaman/area aktivitasnya; tidak punya toggle visibilitas karena bisa menghilangkan satu-satunya
 * kontrol Stop (§3.4). workspace (R6.1) = Unified Workspace: selalu ada di tab game (bisa dilipat), tanpa toggle
 * visibilitas karena memuat kontrol Stop aktivitas yang sudah dipindahkan (TPU); posisinya bisa di-reset.
 */
export type HudPanelKind = "persistent" | "contextual" | "workspace";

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
  /** Fitur yang melaporkan status eksekusi dari mesinnya (lihat shared/run-state). Tanpa ini: tidak ada status. */
  runFeature?: RunFeature;
  /** Di mana panel kontekstual muncul (teks bantu). */
  where?: string;
  /**
   * R7A.2: tempat aktivitas bisa dipakai di game (daftar Activities, grup "Other areas"). Tidak ditimpa `movable`,
   * jadi tetap benar saat aktivitas pindah ke workspace.
   */
  area?: string;
  /**
   * R7B: path rute game yang terbukti untuk aktivitas ini (dipakai konten kontekstual "Go to …" sebagai tautan
   * navigasi biasa di tab yang sama). Hanya rute halaman nyata; area di dalam peta (TPU) dan laga (Futsal) tidak.
   */
  route?: string;
  /**
   * R6.1/R6.2A/R6.2B: aktivitas tampil di dalam Unified Workspace (semua aktivitas sejak R6.2D).
   * Tanpa kunci visibilitas (workspace yang dilipat) dan tanpa reset posisi sendiri; `posKeys` tetap kunci
   * panel lama (kompatibilitas storage).
   */
  inWorkspace?: boolean;
  /**
   * R6.2C: overlay fungsional yang tetap di layar game saat kontrolnya pindah ke workspace (kompas Diving).
   * Popup tetap menawarkan reset posisi untuk kunci ini saja.
   */
  overlayPosKeys?: readonly string[];
  /** Nama overlay itu untuk label reset posisi (mis. "Diving compass"). */
  overlayLabel?: string;
  /** R6.3C: tempat overlay itu muncul (baris Positions di Monitor popup), mis. "Diving page". */
  overlayWhere?: string;
}

/** Lokasi aktivitas yang dipindahkan ke workspace (teks bantu popup). */
const IN_WORKSPACE = "Inside the workspace";

/**
 * Panel lama (tes mesin) atau aktivitas di workspace (R6.2A–C): tepat satu presentasi kontrol. `overlay` = overlay
 * fungsional yang tetap di layar game (posisinya tetap bisa di-reset).
 */
function movable(panel: HudPanel, overlay?: { posKeys: readonly string[]; where: string; label: string; shownOn: string }): HudPanel {
  const { visibilityKey: _v, defaultVisible: _d, ...rest } = panel;
  return overlay
    ? { ...rest, where: `${IN_WORKSPACE} · ${overlay.where}`, inWorkspace: true, overlayPosKeys: overlay.posKeys, overlayLabel: overlay.label, overlayWhere: overlay.shownOn }
    : { ...rest, where: IN_WORKSPACE, inWorkspace: true };
}

const WORKSPACE_PANEL: HudPanel = { id: "workspace", icon: "hud", label: "Workspace", kind: "workspace", posKeys: [WORKSPACE_DOCK_POS_KEY], where: "Every game page" };

export const HUD_PANELS: readonly HudPanel[] = [
  WORKSPACE_PANEL,
  movable({ id: "ojol", icon: "ojol", label: "Ojol", kind: "persistent", area: "Kampung pages", posKeys: ["ks_hud_pos_ojol"], visibilityKey: "ks_ojol_hud_visible", runFeature: "ojol" }),
  movable({ id: "kerja", icon: "kerja", label: "Kerja", kind: "persistent", area: "Kampung pages", posKeys: ["ks_auto_kerja_hud_pos"], visibilityKey: "ks_kerja_hud_visible", runFeature: "kerja" }),
  movable({ id: "kebutuhan", icon: "kebutuhan", label: "Kebutuhan", kind: "persistent", area: "Kampung pages", posKeys: ["ks_hud_pos_kebutuhan"], visibilityKey: "ks_kebutuhan_hud_visible", runFeature: "kebutuhan" }),
  movable({ id: "minigame", icon: "minigame", label: "Minigame", kind: "persistent", area: "Any game page", posKeys: ["ks_hud_pos_minigame"], visibilityKey: "ks_minigame_hud_visible", runFeature: "minigame" }),
  movable({ id: "airsoft", icon: "airsoft", label: "Airsoft", kind: "persistent", area: "Airsoft page", route: "/airsoft", posKeys: ["ks_hud_pos_airsoft"], visibilityKey: "ks_airsoft_hud_visible", defaultVisible: true, runFeature: "airsoft" }),
  movable({ id: "mancing", icon: "mancing", label: "Mancing", kind: "contextual", area: "Mancing page", route: "/mancing", posKeys: ["ks_hud_pos_mancing"], where: "Mancing page", runFeature: "mancing" }),
  movable(
    { id: "diving", icon: "diving", label: "Diving", kind: "contextual", area: "Diving page", route: "/diving", posKeys: ["ks_hud_pos_diving_radar", "ks_hud_pos_compass"], where: "Diving page · radar and compass", runFeature: "diving" },
    { posKeys: ["ks_hud_pos_compass"], where: "compass on the Diving page", label: "Diving compass", shownOn: "Diving page" }
  ),
  movable(
    { id: "berburu", icon: "berburu", label: "Berburu", kind: "contextual", area: "Berburu page", route: "/berburu", posKeys: ["ks_berburu_hud_pos", "ks_hud_pos_berburu_radar"], where: "Berburu page", runFeature: "berburu" },
    { posKeys: ["ks_hud_pos_berburu_radar"], where: "radar on the Berburu page", label: "Berburu radar", shownOn: "Berburu page" }
  ),
  movable({ id: "tpu", icon: "tpu", label: "TPU", kind: "contextual", area: "TPU area", posKeys: ["ks_tpu_hud_pos"], where: "TPU area", runFeature: "tpu" }),
  movable(
    { id: "futsal", icon: "futsal", label: "Futsal", kind: "contextual", area: "During a match", posKeys: ["ks_futsal_hud_pos", "ks_hud_pos_futsal_radar"], where: "During a match", runFeature: "futsal" },
    { posKeys: ["ks_hud_pos_futsal_radar"], where: "pitch radar during a match", label: "Futsal radar", shownOn: "During a match" }
  )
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

/**
 * Permukaan yang posisinya bisa di-reset saat workspace aktif: dock workspace dan overlay fungsional di layar game
 * (R6.3C; R7A.2: dipakai workspace Settings › Positions, dulu popup Monitor).
 */
export interface PositionEntry { id: string; label: string; icon: IconName; where: string; resetLabel: string; keys: readonly string[] }

export function positionEntries(panels: readonly HudPanel[] = HUD_PANELS): PositionEntry[] {
  const out: PositionEntry[] = [];
  for (const p of panels) {
    if (p.kind === "workspace") out.push({ id: p.id, label: p.label, icon: p.icon, where: p.where ?? "", resetLabel: UI_TEXT.resetPanelPosition(p.label), keys: p.posKeys });
    else if (p.inWorkspace && p.overlayPosKeys?.length) {
      const label = p.overlayLabel ?? p.label;
      out.push({ id: p.id, label, icon: p.icon, where: p.overlayWhere ?? "", resetLabel: UI_TEXT.resetOverlayPosition(label), keys: p.overlayPosKeys });
    }
  }
  return out;
}
