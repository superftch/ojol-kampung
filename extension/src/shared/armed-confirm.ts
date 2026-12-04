// Konfirmasi "armed button": tekan pertama mempersenjatai tombol (teks menampilkan konsekuensi),
// tekan kedua dalam jendela waktu menjalankan aksi. Kedaluwarsa otomatis. Diangkat dari pola
// data-armed tombol "Last One" Mancing; dipakai untuk aksi massal yang tidak dapat dibatalkan
// (docs/UX-GUIDELINES.md §4.3). Murni: jam disuntikkan agar bisa diuji.

export const ARMED_CONFIRM_WINDOW_MS = 4000;
/**
 * Jeda minimum antara mempersenjatai dan mengonfirmasi. Klik ganda (dua klik < ~300 ms) tidak boleh
 * langsung menjalankan aksi massal; tekan kedua yang terlalu cepat diabaikan (tombol tetap armed).
 */
export const ARMED_CONFIRM_MIN_MS = 400;

export type ArmedPress = "armed" | "confirmed" | "ignored";

export interface ArmedConfirm {
  /**
   * Tekan tombol untuk `key`. "confirmed" hanya bila `key` yang sama sudah dipersenjatai, sudah
   * melewati jeda minimum, dan belum kedaluwarsa; tekan terlalu cepat = "ignored". `key` memuat
   * identitas item agar perubahan isi memaksa konfirmasi ulang.
   */
  press(key: string): ArmedPress;
  /** Kunci yang sedang dipersenjatai (null bila tidak ada atau sudah kedaluwarsa). */
  armedKey(): string | null;
  disarm(): void;
}

export function createArmedConfirm(
  now: () => number,
  windowMs = ARMED_CONFIRM_WINDOW_MS,
  minMs = ARMED_CONFIRM_MIN_MS
): ArmedConfirm {
  let key: string | null = null;
  let armedAt = 0;
  const current = (): string | null => (key !== null && now() - armedAt <= windowMs ? key : null);
  return {
    press(next) {
      if (current() === next) {
        if (now() - armedAt < minMs) return "ignored";
        key = null;
        return "confirmed";
      }
      key = next;
      armedAt = now();
      return "armed";
    },
    armedKey: current,
    disarm() { key = null; }
  };
}
