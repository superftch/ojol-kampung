// HUD yang bisa digeser (posisi disimpan) dan diubah ukurannya. Dipakai HUD diving, mancing, & futsal
// (sebelumnya disalin identik di masing-masing content script).
//
// Perhitungan posisi/ukuran murni (clamp*, parse*) dipisah dari pemasangan listener DOM agar bisa
// diuji langsung.
import { dockHud, isDocked, type DockOptions } from "./hud-dock.ts";

export interface Point { left: number; top: number }
export interface Viewport { width: number; height: number }

/** Elemen interaktif di dalam handle yang tidak memulai drag. */
export const NO_DRAG_SELECTOR = "button, input, select, textarea, a, [data-no-drag]";
/** Jarak minimum (px) sebelum pointerdown dianggap drag, bukan klik. */
const DRAG_THRESHOLD_PX = 3;

/** Gerakan pointer sejauh ini sudah dihitung sebagai drag (klik sesudahnya diredam). */
export const exceedsDragThreshold = (dx: number, dy: number): boolean => Math.hypot(dx, dy) > DRAG_THRESHOLD_PX;

/** Jepit posisi kiri-atas agar elemen berukuran w×h tetap di dalam viewport (sisakan `margin` px). */
export function clampPosition(left: number, top: number, w: number, h: number, view: Viewport, margin = 0): Point {
  const maxLeft = Math.max(margin, view.width - w - margin);
  const maxTop = Math.max(margin, view.height - h - margin);
  return { left: Math.max(margin, Math.min(left, maxLeft)), top: Math.max(margin, Math.min(top, maxTop)) };
}

/** Posisi tersimpan (JSON) yang valid, atau null. */
export function parseSavedPosition(raw: string | null): Point | null {
  if (!raw) return null;
  try {
    const pos: unknown = JSON.parse(raw);
    if (!pos || typeof pos !== "object") return null;
    const { left, top } = pos as Record<string, unknown>;
    return typeof left === "number" && typeof top === "number" ? { left, top } : null;
  } catch {
    return null;
  }
}

/** Ukuran tersimpan yang valid ({width?, height?}), atau null. */
export function parseSavedSize(raw: string | null): { width?: number; height?: number } | null {
  if (!raw) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return null;
    const { width, height } = saved as Record<string, unknown>;
    const out: { width?: number; height?: number } = {};
    if (typeof width === "number") out.width = width;
    if (typeof height === "number") out.height = height;
    return out;
  } catch {
    return null;
  }
}

/** Jepit satu dimensi ke [min, viewport - 16] (minimal min). */
export function clampDimension(value: number, min: number, viewportSize: number): number {
  const max = Math.max(min, viewportSize - 16);
  return Math.max(min, Math.min(max, Math.round(value)));
}

function viewport(): Viewport {
  return {
    width: window.innerWidth || document.documentElement.clientWidth || 1024,
    height: window.innerHeight || document.documentElement.clientHeight || 768
  };
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage penuh/diblokir */ }
}

function placeAt(element: HTMLElement, pos: Point): void {
  element.style.left = `${pos.left}px`;
  element.style.top = `${pos.top}px`;
  element.style.right = "auto";
  element.style.bottom = "auto";
  element.style.transform = "none";
}

/** Fungsi reset posisi HUD yang sedang terpasang, per kunci posisi (lihat resetHudPositions). */
const positionResetters = new Map<string, Set<() => boolean>>();

/**
 * Kembalikan HUD ke posisi bawaan/dock, sama dengan dobel-klik header: kunci posisi dihapus (HUD yang
 * belum terpasang ikut kembali ke bawaan saat muncul berikutnya) dan HUD yang terpasang dipindahkan
 * sekarang. Ukuran dan status lipat tidak diubah. Mengembalikan jumlah HUD terpasang yang dipindahkan.
 */
export function resetHudPositions(keys: readonly string[]): number {
  let moved = 0;
  for (const key of keys) {
    try { localStorage.removeItem(key); } catch { /* storage diblokir */ }
    for (const reset of positionResetters.get(key) ?? []) {
      if (reset()) moved++;
    }
  }
  return moved;
}

/** Target interaktif di dalam handle tidak memulai drag; handle yang sendirinya tombol (dock) tetap bisa digeser. */
const isNoDragTarget = (target: EventTarget | null, handle?: Element): boolean => {
  if (!(target instanceof Element)) return false;
  const hit = target.closest(NO_DRAG_SELECTOR);
  return hit !== null && hit !== handle;
};

export interface DraggableOptions {
  handle?: HTMLElement;
  /** Kunci localStorage untuk posisi; null = tidak disimpan. */
  storageKey?: string | null;
  /** Jarak minimum (px) dari tepi viewport; bawaan 0. */
  margin?: number;
  /**
   * Tinggi (px) yang wajib tetap terlihat saat dijepit ke viewport; bawaan seluruh tinggi elemen.
   * Mis. 60 = cukup header yang terlihat, badan panel boleh melewati tepi bawah.
   */
  keepVisible?: number;
  /**
   * Masukkan ke dock bersama selama belum ada posisi tersimpan (lihat shared/hud-dock). Menggeser
   * mengeluarkannya dari dock; dobel-klik header mengembalikannya.
   */
  dock?: DockOptions;
  /** Dobel-klik handle mengembalikan posisi bawaan (bawaan true). false untuk handle yang berupa tombol. */
  resetOnDoubleClick?: boolean;
  /** Dipanggil setiap kali elemen berpindah selama drag (event pointer, bukan per frame). */
  onMove?(pos: Point): void;
  /** Dipanggil setelah drag selesai dan posisi disimpan; pemilik boleh menyesuaikan & menyimpan ulang. */
  onDragEnd?(pos: Point): void;
  /** Dipanggil setelah posisi dikembalikan ke bawaan (dobel-klik atau reset dari popup). */
  onReset?(): void;
}

/**
 * Jadikan elemen bisa digeser lewat handle. Posisi tersimpan dipulihkan (dijepit ke viewport),
 * dobel-klik handle mengembalikan posisi inline semula (atau ke dock). Listener resize window dilepas sendiri saat
 * elemen sudah tidak terpasang di dokumen (HUD dibuat ulang setelah navigasi SPA); fungsi yang
 * dikembalikan melepas semua listener (window & handle) dan mengeluarkan HUD dari dock (dipakai
 * pemilik lifecycle saat stop()).
 */
export function makeDraggable(element: HTMLElement | null, options: DraggableOptions = {}): () => void {
  const handle = options.handle ?? element;
  const storageKey = options.storageKey ?? null;
  const margin = options.margin ?? 0;
  if (!element || !handle) return () => {};
  // Posisi bawaan (inline) sebelum dipulihkan/digeser; dobel-klik mengembalikan nilai ini.
  const initial = {
    left: element.style.left ?? "",
    top: element.style.top ?? "",
    right: element.style.right ?? "",
    bottom: element.style.bottom ?? "",
    transform: element.style.transform ?? ""
  };
  const visibleHeight = (h: number): number => (options.keepVisible ? Math.min(h, options.keepVisible) : h);

  let undock: (() => void) | null = null;
  const enterDock = (): void => {
    if (options.dock && !undock) undock = dockHud(element, options.dock);
  };
  const leaveDock = (): void => {
    undock?.();
    undock = null;
  };

  const saved = storageKey ? parseSavedPosition(readStorage(storageKey)) : null;
  if (saved) {
    placeAt(element, clampPosition(saved.left, saved.top, element.offsetWidth || 280, visibleHeight(element.offsetHeight || 50), viewport(), margin));
  } else {
    enterDock();
  }

  const onResize = (): void => {
    if (!element.isConnected) {
      window.removeEventListener("resize", onResize);
      return;
    }
    if (!element.style.left || isDocked(element)) return;
    const currentLeft = parseInt(element.style.left, 10);
    const currentTop = parseInt(element.style.top, 10);
    if (Number.isNaN(currentLeft) || Number.isNaN(currentTop)) return;
    const rect = element.getBoundingClientRect();
    const clamped = clampPosition(currentLeft, currentTop, rect.width, visibleHeight(rect.height), viewport(), margin);
    if (clamped.left !== currentLeft) element.style.left = `${clamped.left}px`;
    if (clamped.top !== currentTop) element.style.top = `${clamped.top}px`;
  };
  window.addEventListener("resize", onResize);
  const handleListeners: [string, EventListener][] = [];
  const onHandle = <E extends Event>(type: string, fn: (e: E) => void): void => {
    handle.addEventListener(type, fn as EventListener);
    handleListeners.push([type, fn as EventListener]);
  };
  const resetPosition = (): void => {
    if (storageKey) {
      try { localStorage.removeItem(storageKey); } catch { /* abaikan */ }
    }
    element.style.left = initial.left;
    element.style.top = initial.top;
    element.style.right = initial.right;
    element.style.bottom = initial.bottom;
    element.style.transform = initial.transform;
    enterDock();
    options.onReset?.();
  };
  // HUD yang dibuat ulang setelah navigasi SPA tanpa release(): elemen lama dilepas dari registri.
  const externalReset = (): boolean => {
    if (!element.isConnected) {
      if (storageKey) positionResetters.get(storageKey)?.delete(externalReset);
      return false;
    }
    resetPosition();
    return true;
  };
  if (storageKey) {
    const set = positionResetters.get(storageKey) ?? new Set<() => boolean>();
    set.add(externalReset);
    positionResetters.set(storageKey, set);
  }
  const release = (): void => {
    if (storageKey) positionResetters.get(storageKey)?.delete(externalReset);
    window.removeEventListener("resize", onResize);
    for (const [type, fn] of handleListeners) handle.removeEventListener(type, fn);
    handleListeners.length = 0;
    leaveDock();
  };

  let isDragging = false;
  let hasMoved = false;
  let startX = 0;
  let startY = 0;
  let initialElemX = 0;
  let initialElemY = 0;

  handle.style.cursor = "grab";
  handle.style.touchAction = "none";

  onHandle<MouseEvent>("dblclick", (e) => {
    if (options.resetOnDoubleClick === false || isNoDragTarget(e.target, handle)) return;
    resetPosition();
  });

  onHandle<PointerEvent>("pointerdown", (e) => {
    if (isNoDragTarget(e.target, handle) || e.button !== 0) return;
    isDragging = true;
    hasMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    const rect = element.getBoundingClientRect();
    initialElemX = rect.left;
    initialElemY = rect.top;
    try { handle.setPointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ }
    element.dataset.prevTransition = element.style.transition || "";
    element.style.transition = "none";
    handle.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
  });

  onHandle<PointerEvent>("pointermove", (e) => {
    if (!isDragging) return;
    const deltaX = e.clientX - startX;
    const deltaY = e.clientY - startY;
    if (!hasMoved && exceedsDragThreshold(deltaX, deltaY)) {
      hasMoved = true;
      leaveDock();
    }
    if (!hasMoved) return;
    const rect = element.getBoundingClientRect();
    const pos = clampPosition(initialElemX + deltaX, initialElemY + deltaY, rect.width, visibleHeight(rect.height), viewport(), margin);
    placeAt(element, pos);
    options.onMove?.(pos);
  });

  const endDrag = (e: PointerEvent): void => {
    if (!isDragging) return;
    isDragging = false;
    try { handle.releasePointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ }
    element.style.transition = element.dataset.prevTransition || "";
    delete element.dataset.prevTransition;
    handle.style.cursor = "grab";
    document.body.style.userSelect = "";
    if (!hasMoved) return;

    const rect = element.getBoundingClientRect();
    const dropped = { left: Math.round(rect.left), top: Math.round(rect.top) };
    if (storageKey) writeStorage(storageKey, dropped);
    options.onDragEnd?.(dropped);
    // Klik yang menyusul akhir drag tidak boleh memicu tombol di bawah pointer.
    const suppressClick = (ev: MouseEvent): void => {
      ev.stopPropagation();
      ev.preventDefault();
      window.removeEventListener("click", suppressClick, true);
    };
    window.addEventListener("click", suppressClick, true);
    setTimeout(() => window.removeEventListener("click", suppressClick, true), 80);
  };
  onHandle("pointerup", endDrag);
  onHandle("pointercancel", endDrag);
  return release;
}

export interface ResizableOptions {
  storageKey: string;
  /** Kunci posisi yang ikut diperbarui saat tepi kiri digeser. */
  posStorageKey?: string | null;
  minWidth?: number;
  minHeight?: number;
}

/** Ubah ukuran lewat handle `[data-ks-resize="e|w|s|se|sw"]` di dalam elemen; ukuran disimpan. */
export function makeResizable(element: HTMLElement | null, options: ResizableOptions): void {
  if (!element) return;
  const { storageKey, posStorageKey = null, minWidth = 320, minHeight = 280 } = options;

  const saved = parseSavedSize(readStorage(storageKey));
  if (saved?.width !== undefined) element.style.width = `${clampDimension(saved.width, minWidth, window.innerWidth)}px`;
  if (saved?.height !== undefined) {
    element.style.height = `${clampDimension(saved.height, minHeight, window.innerHeight)}px`;
    element.dataset.ksSavedHeight = element.style.height;
  }

  element.querySelectorAll<HTMLElement>("[data-ks-resize]").forEach((h) => {
    const dir = h.getAttribute("data-ks-resize") || "se";
    let active = false;
    let startX = 0;
    let startY = 0;
    let startW = 0;
    let startH = 0;
    let startLeft = 0;

    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = element.getBoundingClientRect();
      active = true;
      startX = e.clientX;
      startY = e.clientY;
      startW = rect.width;
      startH = rect.height;
      startLeft = rect.left;
      element.style.left = `${Math.round(rect.left)}px`;
      element.style.top = `${Math.round(rect.top)}px`;
      element.style.right = "auto";
      element.style.bottom = "auto";
      document.body.style.userSelect = "none";
      try { h.setPointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ }
    });

    h.addEventListener("pointermove", (e) => {
      if (!active) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (dir.includes("e")) {
        element.style.width = `${clampDimension(startW + dx, minWidth, window.innerWidth)}px`;
      }
      if (dir.includes("w")) {
        const nextW = clampDimension(startW - dx, minWidth, window.innerWidth);
        element.style.width = `${nextW}px`;
        element.style.left = `${Math.max(8, Math.round(startLeft + (startW - nextW)))}px`;
      }
      if (dir.includes("s")) {
        const nextH = clampDimension(startH + dy, minHeight, window.innerHeight);
        element.style.height = `${nextH}px`;
        element.dataset.ksSavedHeight = `${nextH}px`;
      }
    });

    const stopResize = (e: PointerEvent): void => {
      if (!active) return;
      active = false;
      document.body.style.userSelect = "";
      try { h.releasePointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ }
      const rect = element.getBoundingClientRect();
      const payload: { width: number; height?: number } = { width: Math.round(rect.width) };
      if (element.style.height && element.style.height !== "auto") payload.height = Math.round(rect.height);
      writeStorage(storageKey, payload);
      if (dir.includes("w") && posStorageKey) {
        writeStorage(posStorageKey, { left: Math.round(rect.left), top: Math.round(rect.top) });
      }
    };
    h.addEventListener("pointerup", stopResize);
    h.addEventListener("pointercancel", stopResize);
  });
}
