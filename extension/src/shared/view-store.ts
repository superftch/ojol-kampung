// Penyimpan view model kecil (R6.1): mesin menulis state presentasinya, tampilan berlangganan. Dengan ini
// mesin tidak perlu tahu presentasi mana yang aktif (HUD lama atau workspace), dan tampilan bisa dipasang/
// dilepas tanpa menyentuh mesin.
export interface ViewStore<T> {
  get(): T;
  set(next: T): void;
  /** Pendengar dipanggil pada setiap set(). Mengembalikan pelepas. */
  subscribe(fn: (value: T) => void): () => void;
  /** Jumlah pelanggan aktif (diagnostik & tes kebocoran tampilan). */
  readonly size: number;
}

export function createViewStore<T>(initial: T): ViewStore<T> {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const fn of [...listeners]) {
        if (!listeners.has(fn)) continue; // dilepas di tengah notifikasi (tampilan dibongkar)
        try { fn(value); } catch { /* tampilan yang rusak tidak menghentikan mesin */ }
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    get size() { return listeners.size; }
  };
}
