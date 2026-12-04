// Kunci storage workspace. Saklar build `WORKSPACE_ENABLED` dihapus di R8 (v4.0.0): workspace adalah satu-satunya
// presentasi produksi; snapshot pemulihan = tag `backup/20261205-r8-pre-cleanup`.

/** Kunci status lipat workspace (`${key}__min`, lihat hud-shell); nilai lama pengguna tetap dibaca. */
export const WORKSPACE_POS_KEY = "ks_hud_pos_workspace";

/**
 * Kunci posisi Floating Dock (R6.2A.1), terpisah dari posisi panel lama di atas: hanya ditulis saat pengguna
 * menyeret dock; tanpa nilai = penempatan otomatis di bawah toolbar kanan bawaan. Reset posisi menghapus kunci
 * ini saja; `ks_hud_pos_workspace` tidak pernah ditimpa (kompatibilitas preferensi lama).
 */
export const WORKSPACE_DOCK_POS_KEY = "ks_hud_pos_workspace_dock";
