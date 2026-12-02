// Pemilik sumber daya berumur panjang sebuah runtime fitur: listener, interval, timeout, observer,
// dan penutup lain (Port, socket). Semua yang didaftarkan lewat sini dilepas sekaligus oleh
// dispose(), sehingga start() fitur bisa mengembalikan stop() yang benar-benar bersih.
// Target event & timer disuntikkan; modul ini tidak menyentuh global DOM.

interface EventTargetLike {
  addEventListener(type: string, fn: (ev: Event) => void, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, fn: (ev: Event) => void, options?: boolean | EventListenerOptions): void;
}

export interface LifecycleTimers {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultTimers: LifecycleTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
};

export type Disposer = () => void;

export function createLifecycle(timers: LifecycleTimers = defaultTimers) {
  const disposers = new Set<Disposer>();
  let disposed = false;

  /** Daftarkan penutup; dipanggil sekali saat dispose(). Mengembalikan pelepas lebih awal. */
  function add(dispose: Disposer): Disposer {
    if (disposed) {
      dispose();
      return () => {};
    }
    let done = false;
    const once: Disposer = () => {
      if (done) return;
      done = true;
      disposers.delete(once);
      dispose();
    };
    disposers.add(once);
    return once;
  }

  /**
   * Pasang listener; `E` adalah tipe event yang dijanjikan pengirim untuk `type` (seperti peta event
   * DOM). Detail CustomEvent tetap tidak tepercaya dan wajib divalidasi pemanggil.
   */
  function listen<E extends Event = Event>(target: EventTargetLike, type: string, fn: (ev: E) => void, options?: boolean | AddEventListenerOptions): Disposer {
    if (disposed) return () => {};
    const handler = fn as (ev: Event) => void;
    target.addEventListener(type, handler, options);
    return add(() => target.removeEventListener(type, handler, options));
  }

  function interval(fn: () => void, ms: number): Disposer {
    if (disposed) return () => {};
    const handle = timers.setInterval(fn, ms);
    return add(() => timers.clearInterval(handle));
  }

  function timeout(fn: () => void, ms: number): Disposer {
    if (disposed) return () => {};
    let handle: unknown = null;
    const release = add(() => timers.clearTimeout(handle));
    handle = timers.setTimeout(() => {
      release(); // sudah jalan: lepas dari daftar (clearTimeout pada timer selesai tidak berefek)
      fn();
    }, ms);
    return release;
  }

  /** Lepas semua sumber daya (urutan terbalik dari pendaftaran). Aman dipanggil berulang. */
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const d of Array.from(disposers).reverse()) {
      try { d(); } catch { /* satu penutup gagal tidak menghalangi yang lain */ }
    }
    disposers.clear();
  }

  return {
    add,
    listen,
    interval,
    timeout,
    dispose,
    get disposed(): boolean { return disposed; },
    /** Jumlah sumber daya yang masih dipegang (untuk pengujian/diagnostik). */
    get size(): number { return disposers.size; }
  };
}

export type Lifecycle = ReturnType<typeof createLifecycle>;

/**
 * Jalankan badan start() fitur dengan lifecycle miliknya. Bila badan melempar di tengah jalan,
 * sumber daya yang sudah didaftarkan dilepas dulu sebelum galat diteruskan, sehingga kegagalan
 * boot parsial tidak meninggalkan listener/interval yatim. Mengembalikan stop() fitur.
 */
export function startFeature(body: (life: Lifecycle) => void, timers?: LifecycleTimers): Disposer {
  const life = createLifecycle(timers);
  try {
    body(life);
  } catch (error) {
    life.dispose();
    throw error;
  }
  return () => life.dispose();
}

/** Hasil start() fitur: disposer, atau tidak ada (fitur hidup sepanjang umur halaman). */
export type FeatureStart = () => unknown;

/**
 * Jalankan start() setiap fitur berurutan. Kegagalan satu fitur dicatat dan tidak menghentikan
 * fitur berikutnya. Mengembalikan stop() gabungan yang memanggil disposer fitur (urutan terbalik).
 * Produksi tidak memanggil stop(): content script hidup selama halaman; stop() untuk tes & diagnosis.
 */
export function startAll(
  features: ReadonlyArray<readonly [name: string, start: FeatureStart]>,
  onError: (name: string, error: unknown) => void = (name, error) => console.error(`[KS] start ${name} gagal:`, error)
): Disposer {
  const life = createLifecycle();
  for (const [name, start] of features) {
    try {
      const stop = start();
      if (typeof stop === "function") life.add(() => (stop as () => void)());
    } catch (error) {
      onError(name, error);
    }
  }
  return () => life.dispose();
}
