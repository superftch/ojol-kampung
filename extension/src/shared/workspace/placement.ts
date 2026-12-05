// Penempatan Floating Dock workspace (R6.2A.1), murni dan diuji langsung. Dock adalah tombol ikon kecil yang
// duduk tepat di bawah toolbar kanan bawaan game; panel workspace dibuka menempel pada dock, ke arah dalam
// layar. Semua masukan (batas kontrol bawaan, viewport, posisi tersimpan) diukur oleh pemanggil saat ada event;
// modul ini hanya menghitung.

export interface Rect { left: number; top: number; width: number; height: number }
export interface Size { width: number; height: number }
export type DockSide = "left" | "right";

/** Ukuran dock mengikuti tombol toolbar kanan bawaan, dijepit ke rentang ini (px CSS). */
export const DOCK_SIZE = { min: 40, max: 48, fallback: 44 } as const;
/** Jarak bawaan antar-tombol toolbar bila tidak terukur; jarak tepi viewport; tinggi panel minimum. */
export const DOCK_GAP = { fallback: 10, min: 4, max: 16 } as const;
export const DOCK_MARGIN = 12;
export const PANEL_MIN_HEIGHT = 240;
export const PANEL_MIN_WIDTH = 280;

const right = (r: Rect): number => r.left + r.width;
const bottom = (r: Rect): number => r.top + r.height;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Ukuran dock dari tombol toolbar bawaan yang terukur (null = tidak ada toolbar). */
export function dockSize(nativeButton: number | null | undefined): number {
  if (typeof nativeButton !== "number" || !Number.isFinite(nativeButton) || nativeButton <= 0) return DOCK_SIZE.fallback;
  return clamp(Math.round(nativeButton), DOCK_SIZE.min, DOCK_SIZE.max);
}

/** Jarak antar-tombol toolbar bawaan yang terukur, dijepit; bawaan bila tidak terukur. */
export function dockGap(nativeGap: number | null | undefined): number {
  if (typeof nativeGap !== "number" || !Number.isFinite(nativeGap) || nativeGap < 0) return DOCK_GAP.fallback;
  return clamp(Math.round(nativeGap), DOCK_GAP.min, DOCK_GAP.max);
}

export interface NativeLayout {
  /** Toolbar kanan bawaan (gabungan tombolnya); null = tidak ada/tersembunyi. */
  rail: Rect | null;
  /** Kontrol bawaan yang tidak boleh ditutup dock: bar atas, pengumuman, navigasi kiri, minimap, navigasi bawah, toolbar. */
  obstacles: readonly Rect[];
  /** Batas atas area aman (di bawah bar atas game); 0 bila tidak ada. */
  safeTop: number;
}

export interface DockEnv extends NativeLayout {
  view: Size;
  /** Ukuran dock (px), mengikuti tombol toolbar bawaan. */
  size: number;
  /** Lebar dock bila tidak persegi; bawaan = `size`. */
  width?: number;
  gap: number;
}

/** Posisi tersimpan dock (hanya ditulis saat dock dilepas dari seret). Tanpa `side`, sisi ditebak dari `left`. */
export interface SavedDock { left: number; top: number; side?: DockSide }

export function parseSavedDock(raw: string | null): SavedDock | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const { left, top, side } = v as Record<string, unknown>;
    if (typeof left !== "number" || typeof top !== "number" || !Number.isFinite(left) || !Number.isFinite(top)) return null;
    return side === "left" || side === "right" ? { left, top, side } : { left, top };
  } catch {
    return null;
  }
}

export interface DockPlacement { left: number; top: number; side: DockSide; /** false = tidak ada tempat bebas; dock terpaksa menimpa. */ clear: boolean }

/** Lebar dock: hasil ukur (pill) atau tinggi (persegi). */
export const dockWidth = (env: Pick<DockEnv, "size" | "width">): number =>
  typeof env.width === "number" && env.width > 0 ? env.width : env.size;

/** Kolom horizontal dock untuk satu sisi. Sisi kanan: sejajar tengah toolbar bawaan bila ada. */
export function dockColumn(side: DockSide, env: DockEnv): number {
  const { view, rail } = env;
  const w = dockWidth(env);
  if (side === "left") return DOCK_MARGIN;
  const x = rail ? rail.left + (rail.width - w) / 2 : view.width - DOCK_MARGIN - w;
  return Math.round(clamp(x, DOCK_MARGIN, Math.max(DOCK_MARGIN, view.width - w - 4)));
}

/**
 * Posisi `top` terdekat dari `desired` di kolom `x` yang tidak menimpa penghalang mana pun (dengan jarak `gap`),
 * di dalam [safeTop, tinggi viewport]. null bila kolom penuh.
 */
export function freeTopInColumn(x: number, desired: number, env: DockEnv): number | null {
  const { view, size, gap, obstacles } = env;
  const lo = Math.max(DOCK_MARGIN, env.safeTop);
  const hi = view.height - DOCK_MARGIN - size;
  if (hi < lo) return null;
  // Interval `top` yang terlarang: penghalang yang bertumpang horizontal dengan kolom.
  const blocked = obstacles
    .filter((o) => o.width > 0 && o.height > 0 && o.left < x + dockWidth(env) + gap && right(o) > x - gap)
    .map((o) => [o.top - gap - size, bottom(o) + gap] as const)
    .sort((a, b) => a[0] - b[0]);
  // Ruas bebas = [lo, hi] dikurangi interval terlarang.
  const free: Array<[number, number]> = [];
  let start = lo;
  for (const [a, b] of blocked) {
    if (b <= start) continue;
    if (a > start) free.push([start, Math.min(a, hi)]);
    start = Math.max(start, b);
    if (start > hi) break;
  }
  if (start <= hi) free.push([start, hi]);
  let best: number | null = null;
  for (const [a, b] of free) {
    if (b < a) continue;
    const y = clamp(desired, a, b);
    if (best === null || Math.abs(y - desired) < Math.abs(best - desired)) best = y;
  }
  return best === null ? null : Math.round(best);
}

function placeOnSide(side: DockSide, desiredTop: number, env: DockEnv): DockPlacement | null {
  const left = dockColumn(side, env);
  const top = freeTopInColumn(left, desiredTop, env);
  return top === null ? null : { left, top, side, clear: true };
}

/** Coba sisi pilihan lalu sisi lain; bila keduanya penuh, jepit ke viewport (terpaksa menimpa). */
function resolve(side: DockSide, desiredTop: number, env: DockEnv): DockPlacement {
  const other: DockSide = side === "right" ? "left" : "right";
  const found = placeOnSide(side, desiredTop, env) ?? placeOnSide(other, desiredTop, env);
  if (found) return found;
  const left = dockColumn(side, env);
  const top = Math.round(clamp(desiredTop, DOCK_MARGIN, Math.max(DOCK_MARGIN, env.view.height - DOCK_MARGIN - env.size)));
  return { left, top, side, clear: false };
}

/**
 * Posisi dock. Tanpa posisi tersimpan: tepat di bawah toolbar kanan bawaan (setelah tombol chat), sejajar
 * kolomnya; tanpa toolbar: sisi kanan di bawah bar atas. Dengan posisi tersimpan (hasil seret dock): sisi & tinggi
 * yang dipilih pengguna dipertahankan, hanya digeser seperlunya agar tidak menimpa kontrol bawaan dan tetap di
 * dalam viewport.
 */
export function placeDock(env: DockEnv, saved: SavedDock | null): DockPlacement {
  if (saved) {
    const side = saved.side ?? (saved.left + dockWidth(env) / 2 < env.view.width / 2 ? "left" : "right");
    return resolve(side, saved.top, env);
  }
  const desired = env.rail ? bottom(env.rail) + env.gap : Math.max(DOCK_MARGIN, env.safeTop);
  return resolve("right", desired, env);
}

/** Posisi setelah dilepas dari seret: menempel ke tepi terdekat (kiri/kanan) di tinggi tempat dilepas. */
export function snapDock(drop: { left: number; top: number }, env: DockEnv): DockPlacement {
  const side: DockSide = drop.left + dockWidth(env) / 2 < env.view.width / 2 ? "left" : "right";
  return resolve(side, drop.top, env);
}

export interface PanelPlacement {
  left: number;
  width: number;
  top: number;
  height: number;
}

/**
 * Workspace yang dibuka = lembar seperti panel Profil bawaan game: tepi atas tetap di bawah bar atas, tinggi
 * mengikuti isi sampai tepi bawah (`height` = batas maksimum), di samping toolbar kanan (dock kanan) atau di kanan dock (dock kiri). Posisinya hanya bergantung pada
 * viewport, bar atas, toolbar, dan sisi dock, bukan pada tinggi dock atau isi panel, sehingga tidak berpindah saat
 * dock bergeser naik/turun atau saat tampilan berganti.
 */
export function anchorPanel(dock: Rect, side: DockSide, panelWidth: number, view: Size, safeTop: number, gap: number, rail: Rect | null = null, obstacles: readonly Rect[] = []): PanelPlacement {
  const top = Math.min(Math.max(DOCK_MARGIN, safeTop), Math.max(DOCK_MARGIN, view.height - DOCK_MARGIN - PANEL_MIN_HEIGHT));
  let height = Math.max(0, view.height - DOCK_MARGIN - top);
  const maxWidth = Math.max(0, view.width - 2 * DOCK_MARGIN);
  let width = Math.min(panelWidth, maxWidth);
  let left: number;
  if (side === "right") {
    const edge = Math.min(dock.left, rail ? rail.left : dock.left) - gap;
    const room = edge - DOCK_MARGIN;
    if (room >= width) left = edge - width;
    else if (room >= PANEL_MIN_WIDTH) { width = room; left = DOCK_MARGIN; }
    else left = DOCK_MARGIN;
  } else {
    const start = right(dock) + gap;
    const room = view.width - DOCK_MARGIN - start;
    if (room >= width) left = start;
    else if (room >= PANEL_MIN_WIDTH) { width = room; left = start; }
    else left = Math.max(DOCK_MARGIN, view.width - DOCK_MARGIN - width);
  }
  // R7B: kontrol bawaan di bagian bawah kolom lembar (navigasi bawah game) membatasi tinggi lembar; isi di dalam
  // bergulir (L-01). Hanya penghalang yang bersinggungan horizontal dan mulai di bawah tinggi minimum lembar, jadi
  // toolbar kanan, bilah atas, dan banner atas tidak memendekkannya. Tidak pernah di bawah PANEL_MIN_HEIGHT.
  const floor = top + PANEL_MIN_HEIGHT;
  for (const o of obstacles) {
    if (o.top < floor || right(o) <= left || o.left >= left + width) continue;
    height = Math.min(height, Math.max(PANEL_MIN_HEIGHT, o.top - gap - top));
  }
  return { left: Math.round(left), width: Math.round(width), top: Math.round(top), height: Math.round(height) };
}

/** Rect yang menutupi sebagian besar viewport (kanvas peta, overlay layar penuh) bukan penghalang. */
export const isObstacleRect = (r: Rect, view: Size): boolean =>
  r.width > 0 && r.height > 0 && r.width * r.height < view.width * view.height * 0.5 &&
  right(r) > 0 && bottom(r) > 0 && r.left < view.width && r.top < view.height;

/** Gabungan beberapa rect (null bila kosong). */
export function unionRect(rects: readonly Rect[]): Rect | null {
  const list = rects.filter((r) => r.width > 0 && r.height > 0);
  if (!list.length) return null;
  const l = Math.min(...list.map((r) => r.left));
  const t = Math.min(...list.map((r) => r.top));
  return { left: l, top: t, width: Math.max(...list.map(right)) - l, height: Math.max(...list.map(bottom)) - t };
}

/** Jarak overlay gameplay dari tepi viewport dan dari penghalang (R6.3B). */
export const OVERLAY_MARGIN = 12;
export type OverlayCorner = "top-left" | "bottom-left";

const overlaps = (a: Rect, b: Rect, gap: number): boolean =>
  a.left < right(b) + gap && right(a) + gap > b.left && a.top < bottom(b) + gap && bottom(a) + gap > b.top;

/**
 * Posisi overlay gameplay (radar Berburu / Futsal, R6.3B, keputusan R-OV3). Kandidat dicoba berurutan dari pojok
 * pilihan: kolom kiri menurun/menaik, lalu ke kanan; yang pertama tidak menimpa penghalang (kontrol bawaan, lembar
 * workspace, dock) dipakai. Bila semua kandidat menimpa, pakai pojok pilihan (dijepit ke viewport). Murni: hanya
 * dipanggil oleh event (tampil, resize, reset, akhir seret).
 */
export function placeOverlay(size: Size, view: Size, obstacles: readonly Rect[], safeTop: number, corner: OverlayCorner): { left: number; top: number; clear: boolean } {
  const m = OVERLAY_MARGIN;
  const maxLeft = Math.max(m, view.width - m - size.width);
  const minTop = Math.max(m, Math.min(safeTop + m, view.height - m - size.height));
  const maxTop = Math.max(minTop, view.height - m - size.height);
  const step = 16;
  const tops: number[] = [];
  if (corner === "top-left") for (let y = minTop; y <= maxTop; y += step) tops.push(y);
  else for (let y = maxTop; y >= minTop; y -= step) tops.push(y);
  const lefts: number[] = [];
  for (let x = m; x <= maxLeft; x += step * 2) lefts.push(x);
  const blockers = obstacles.filter((o) => o.width > 0 && o.height > 0);
  for (const left of lefts) {
    for (const top of tops) {
      const r = { left, top, width: size.width, height: size.height };
      if (!blockers.some((o) => overlaps(r, o, 4))) return { left: Math.round(left), top: Math.round(top), clear: true };
    }
  }
  return { left: m, top: Math.round(corner === "top-left" ? minTop : maxTop), clear: false };
}

/**
 * Setelah seret dilepas: posisi pengguna dipertahankan bila bebas; bila menimpa penghalang, geser ke posisi bebas
 * terdekat (empat arah keluar dari penghalang yang ditimpa), selalu di dalam viewport.
 */
export function snapOverlay(drop: { left: number; top: number }, size: Size, view: Size, obstacles: readonly Rect[]): { left: number; top: number } {
  const m = OVERLAY_MARGIN;
  const clampPos = (p: { left: number; top: number }): { left: number; top: number } => ({
    left: Math.round(clamp(p.left, m, Math.max(m, view.width - m - size.width))),
    top: Math.round(clamp(p.top, m, Math.max(m, view.height - m - size.height)))
  });
  const blockers = obstacles.filter((o) => o.width > 0 && o.height > 0);
  const free = (p: { left: number; top: number }): boolean =>
    !blockers.some((o) => overlaps({ ...p, width: size.width, height: size.height }, o, 4));
  const start = clampPos(drop);
  if (free(start)) return start;
  const candidates: Array<{ left: number; top: number }> = [];
  for (const o of blockers) {
    if (!overlaps({ ...start, width: size.width, height: size.height }, o, 4)) continue;
    candidates.push(
      { left: o.left - size.width - 8, top: start.top },
      { left: right(o) + 8, top: start.top },
      { left: start.left, top: o.top - size.height - 8 },
      { left: start.left, top: bottom(o) + 8 }
    );
  }
  const options = candidates.map(clampPos).filter(free)
    .sort((a, b) => Math.hypot(a.left - start.left, a.top - start.top) - Math.hypot(b.left - start.left, b.top - start.top));
  return options[0] ?? start;
}

/**
 * Panel samping bawaan game (`section[data-testid="panel"]`, mis. Kerja › Ojol desa) sedang terbuka dan
 * bertumpuk dengan lembar workspace: workspace mengalah (dilipat ke dock) agar kontrol game tidak tertutup.
 * Tumpang tindih kecil (< 24 px, mis. bayangan/tepi) diabaikan.
 */
export function shouldYieldToNativePanel(native: Rect | null, sheet: Rect | null): boolean {
  if (!native || !sheet || native.width <= 0 || native.height <= 0 || sheet.width <= 0 || sheet.height <= 0) return false;
  const dx = Math.min(right(native), right(sheet)) - Math.max(native.left, sheet.left);
  const dy = Math.min(bottom(native), bottom(sheet)) - Math.max(native.top, sheet.top);
  return dx >= 24 && dy >= 24;
}
