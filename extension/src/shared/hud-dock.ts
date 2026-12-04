// Dock HUD: HUD yang belum pernah digeser user disusun bertumpuk di satu sisi layar, jadi beberapa
// HUD yang aktif bersamaan (ojol, kerja, kebutuhan, minigame, ...) tidak saling menimpa.
// HUD yang sudah digeser keluar dari dock dan memakai posisi tersimpannya sendiri.
//
// Perhitungan tata letak (layoutDock) murni agar bisa diuji langsung; manajer DOM di bawahnya
// hanya mengukur elemen dan menuliskan hasilnya.

export type DockSide = "left" | "right";

export interface DockItem { width: number; height: number }
/** Posisi satu HUD di dock: `top` dari atas viewport, `offset` dari tepi sisi dock. */
export interface DockSlot { top: number; offset: number }

export interface DockLayoutOptions {
  /** Jarak atas kolom pertama (px). */
  top: number;
  /** Jarak antar-HUD (px). */
  gap: number;
  /** Jarak minimum dari tepi viewport (px). */
  edge: number;
  /** Sisa tinggi minimum agar HUD masih ditaruh di kolom yang sama (px). */
  minRoom: number;
}

export const DOCK_LAYOUT: DockLayoutOptions = { top: 76, gap: 10, edge: 16, minRoom: 160 };

/**
 * Susun HUD (urut prioritas) dari atas ke bawah. HUD tersembunyi (tinggi 0) tidak mendapat slot.
 * Bila sisa tinggi kolom kurang dari `minRoom`, HUD berikutnya pindah ke kolom baru yang bergeser
 * menjauhi tepi selebar kolom sebelumnya.
 */
export function layoutDock(items: readonly DockItem[], viewHeight: number, opts: DockLayoutOptions = DOCK_LAYOUT): (DockSlot | null)[] {
  const top = Math.max(opts.edge, Math.min(opts.top, Math.round(viewHeight * 0.18)));
  let y = top;
  let offset = 0;
  let columnWidth = 0;
  let columnCount = 0;
  return items.map((item) => {
    if (!(item.height > 0)) return null;
    const room = viewHeight - opts.edge - y;
    if (columnCount > 0 && room < Math.min(item.height, opts.minRoom)) {
      offset += columnWidth + opts.gap;
      y = top;
      columnWidth = 0;
      columnCount = 0;
    }
    const slot = { top: y, offset };
    y += item.height + opts.gap;
    columnWidth = Math.max(columnWidth, item.width);
    columnCount++;
    return slot;
  });
}

// --- Manajer DOM -------------------------------------------------------------------------------

interface Entry { element: HTMLElement; side: DockSide; order: number; seq: number }

const entries = new Set<Entry>();
let seq = 0;
let frame: number | null = null;
let observer: ResizeObserver | null = null;
let listening = false;

const viewHeight = (): number => window.innerHeight || document.documentElement?.clientHeight || 768;

function isShown(el: HTMLElement): boolean {
  return el.style.display !== "none" && !el.hidden;
}

function measure(el: HTMLElement): DockItem {
  if (!isShown(el)) return { width: 0, height: 0 };
  const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
  return { width: rect?.width || el.offsetWidth || 0, height: rect?.height || el.offsetHeight || 0 };
}

function setVar(el: HTMLElement, name: string, value: string): void {
  if (typeof el.style.setProperty === "function") el.style.setProperty(name, value);
}

function relayout(): void {
  frame = null;
  for (const side of ["right", "left"] as const) {
    const list = [...entries].filter((e) => e.side === side).sort((a, b) => a.order - b.order || a.seq - b.seq);
    const slots = layoutDock(list.map((e) => measure(e.element)), viewHeight());
    list.forEach((entry, i) => {
      const slot = slots[i];
      if (!slot) return;
      const el = entry.element;
      const offset = `${DOCK_LAYOUT.edge + slot.offset}px`;
      el.style.top = `${slot.top}px`;
      el.style.bottom = "auto";
      el.style.transform = "";
      if (side === "right") {
        el.style.right = offset;
        el.style.left = "auto";
      } else {
        el.style.left = offset;
        el.style.right = "auto";
      }
      // max-height .ks-hud mengikuti --hud-top, jadi HUD bawah menyusut alih-alih keluar layar.
      setVar(el, "--hud-top", `${slot.top}px`);
    });
  }
}

/** Jadwalkan susun ulang dock (sekali per frame); tanpa requestAnimationFrame langsung dijalankan. */
export function refreshDock(): void {
  if (entries.size === 0) return;
  if (typeof requestAnimationFrame !== "function") {
    relayout();
    return;
  }
  if (frame !== null) return;
  frame = requestAnimationFrame(relayout);
}

function startListening(): void {
  if (listening) return;
  listening = true;
  window.addEventListener("resize", refreshDock);
  // Tinggi HUD berubah saat dilipat, isi bertambah, atau disembunyikan (display:none -> 0).
  if (typeof ResizeObserver === "function") observer = new ResizeObserver(() => refreshDock());
}

function stopListening(): void {
  if (!listening) return;
  listening = false;
  window.removeEventListener("resize", refreshDock);
  observer?.disconnect();
  observer = null;
  if (frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
  frame = null;
}

export interface DockOptions {
  side?: DockSide;
  /** Urutan di dock (kecil = lebih atas). */
  order?: number;
}

/** Masukkan HUD ke dock. Fungsi yang dikembalikan mengeluarkannya (posisi saat itu dipertahankan). */
export function dockHud(element: HTMLElement, options: DockOptions = {}): () => void {
  const entry: Entry = { element, side: options.side ?? "right", order: options.order ?? 50, seq: seq++ };
  entries.add(entry);
  element.dataset.ksDocked = entry.side;
  startListening();
  observer?.observe(element);
  refreshDock();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entries.delete(entry);
    delete element.dataset.ksDocked;
    observer?.unobserve(element);
    if (entries.size === 0) stopListening();
    else refreshDock();
  };
}

export const isDocked = (element: HTMLElement): boolean => Boolean(element.dataset?.ksDocked);
