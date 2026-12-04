// Ukur kontrol bawaan game untuk penempatan dock (R6.2A.1). Hanya MEMBACA DOM game, tidak pernah mengubahnya,
// dan hanya saat dipanggil oleh event (resize, perubahan toolbar, rute, buka/lipat). Selektor berasal dari
// markup `/kampung` (SSR + bundle client, 3 Desember 2026): atribut data-tour/data-testid yang stabil, bukan nama
// kelas CSS-module yang berubah tiap build.
import { isObstacleRect, unionRect, type NativeLayout, type Rect, type Size } from "./placement.ts";

/** Toolbar kanan bawaan: zoom, suara, indikator, putar, jalan-jalan, cari saya, toa, chat. */
export const NATIVE_RAIL_SELECTOR = '[data-tour="zoom"]';

/** Kontrol tunggal yang tidak boleh ditutup dock. */
const SINGLE_SELECTORS = [
  "header",
  '[data-testid="kompas"]',
  '[data-testid="toa-banner"]',
  '[class*="newsChip"]',
  '[data-testid="online-now"]',
  '[data-testid="today-btn"]'
] as const;

/** Elemen jangkar; seluruh saudara langsungnya (kolom tombol kiri) menjadi penghalang. */
const SIBLING_ANCHORS = ['[data-testid="tujuan-btn"]'] as const;
/** Elemen jangkar; induknya (kartu minimap) menjadi penghalang. */
const PARENT_ANCHORS = ['[data-testid="mini-besar"]'] as const;
/** Elemen jangkar; `nav` terdekat (navigasi bawah) menjadi penghalang. */
const NAV_ANCHORS = ['[data-tour="nav-rumah"]'] as const;

const toRect = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

export interface NativeMeasure extends NativeLayout {
  /** Lebar tombol toolbar bawaan (median); null bila toolbar tidak ada. */
  button: number | null;
  /** Jarak vertikal antar-tombol toolbar; null bila tidak terukur. */
  gap: number | null;
  /** Elemen toolbar (untuk diamati ukurannya); null bila tidak ada. */
  railElement: Element | null;
}

export function measureNativeLayout(doc: Document, view: Size): NativeMeasure {
  const obstacles: Rect[] = [];
  const push = (el: Element | null | undefined): void => {
    if (!el) return;
    const r = toRect(el);
    if (isObstacleRect(r, view)) obstacles.push(r);
  };
  for (const sel of SINGLE_SELECTORS) for (const el of doc.querySelectorAll(sel)) push(el);
  for (const sel of SIBLING_ANCHORS) for (const el of doc.querySelectorAll(sel)) for (const sib of Array.from(el.parentElement?.children ?? [el])) push(sib);
  for (const sel of PARENT_ANCHORS) for (const el of doc.querySelectorAll(sel)) push(el.parentElement ?? el);
  for (const sel of NAV_ANCHORS) for (const el of doc.querySelectorAll(sel)) push(el.closest("nav") ?? el);

  const railElement = doc.querySelector(NATIVE_RAIL_SELECTOR);
  const buttons = railElement
    ? Array.from(railElement.querySelectorAll("button")).map(toRect).filter((r) => isObstacleRect(r, view))
    : [];
  obstacles.push(...buttons);
  const rail = unionRect(buttons);
  let button: number | null = null;
  let gap: number | null = null;
  if (buttons.length) {
    const widths = buttons.map((r) => r.width).sort((a, b) => a - b);
    button = widths[Math.floor(widths.length / 2)] ?? null;
    const sorted = [...buttons].sort((a, b) => a.top - b.top);
    const gaps = sorted.slice(1).map((r, i) => r.top - (sorted[i]!.top + sorted[i]!.height)).filter((g) => g >= 0);
    gap = gaps.length ? Math.min(...gaps) : null;
  }

  // Bar atas game: header lebar di bagian atas layar.
  let safeTop = 0;
  for (const el of doc.querySelectorAll("header")) {
    // R7B: header UI extension sendiri (mis. header lembar workspace, 380 px) bukan bilah atas game. Di viewport
    // sempit (< ~950 px) lebarnya melewati ambang 40% dan dulu mendorong lembar ke bawah header-nya sendiri.
    if (el.closest(".ks-hud")) continue;
    const r = toRect(el);
    if (isObstacleRect(r, view) && r.top < view.height * 0.25 && r.width > view.width * 0.4) safeTop = Math.max(safeTop, r.top + r.height);
  }
  return { rail, obstacles, safeTop, button, gap, railElement: rail ? railElement : null };
}
