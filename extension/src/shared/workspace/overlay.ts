// Overlay gameplay ringkas (R6.3B, keputusan pemilik R-OV1–5): radar Berburu dan radar lapangan Futsal tampil di
// layar game, terpisah dari workspace. Kontrol tetap di workspace; satu-satunya kontrol di overlay adalah Hide.
//
// - Satu renderer: kanvas overlay dipakai renderer fitur yang sudah ada (tidak ada salinan).
// - Visibilitas sendiri (preferensi pengguna, kunci localStorage per overlay) terpisah dari workspace yang dilipat
//   dan dari Start/Stop. Overlay hanya tampil bila konteksnya berlaku (rute/laga) DAN preferensinya Visible.
// - Posisi sendiri (makeDraggable + kunci posisi terdaftar di hud-registry); tanpa posisi tersimpan, penempatan
//   otomatis menghindari kontrol bawaan, dock, dan kolom lembar workspace. Dihitung hanya saat event
//   (tampil, resize, reset, akhir seret), tanpa polling.
// - Semua listener dan elemen dilepas lewat lifecycle pemiliknya.
import { makeDraggable } from "../draggable.ts";
import { escapeHtml } from "../html.ts";
import { icon, type IconName } from "../icons/icon.ts";
import type { Lifecycle } from "../lifecycle.ts";
import { DOCK_LAYOUT_EVENT, WORKSPACE_DOCK_ID, PANEL_WIDTH } from "./dock.ts";
import { measureNativeLayout } from "./native.ts";
import { placeOverlay, snapOverlay, type OverlayCorner, type Rect, type Size } from "./placement.ts";

/** Teks overlay (English, docs/CONTENT-GUIDELINES.md). */
export const OVERLAY_TEXT = {
  dragToMove: "Drag to move",
  hideRadar: "Hide radar",
  groupTitle: "Radar overlay",
  showOnScreen: "Show on game screen",
  resetPosition: "Reset radar position",
  resetPositionShort: "Reset position"
} as const;

export interface GameOverlayOptions {
  /** id DOM akar overlay. */
  id: string;
  /** Aksen aktivitas (data-activity). */
  activity: string;
  title: string;
  icon: IconName;
  /** Nama region untuk pembaca layar, mis. "Berburu radar". */
  label: string;
  /** Kunci localStorage posisi (harus terdaftar di hud-registry agar bisa di-reset dari popup). */
  posKey: string;
  /** Kunci localStorage preferensi visibilitas ("1"/"0"); bawaan Visible. */
  visibleKey: string;
  canvas: { id: string; width: number; height: number; round?: boolean; label: string };
  /** Pojok penempatan otomatis. */
  corner: OverlayCorner;
  /** Tambahkan baris readout teks (radar Berburu). */
  readout?: boolean;
}

export interface GameOverlay {
  readonly root: HTMLElement;
  /** Kanvas untuk renderer fitur (id dari opsi). */
  readonly canvas: HTMLElement;
  /** Wadah tambahan di bawah kanvas (mis. meter stamina Futsal). */
  readonly extra: HTMLElement;
  /** Konteks berlaku (rute/laga). Tidak mengubah preferensi pengguna. */
  setEligible(eligible: boolean): void;
  /** Preferensi pengguna (dipersist). */
  isPreferred(): boolean;
  setPreferred(visible: boolean): void;
  /** Benar bila overlay benar-benar tampil (konteks berlaku dan preferensi Visible). */
  isShown(): boolean;
  /** Dipanggil setiap preferensi atau tampilan berubah; mengembalikan pelepas. */
  subscribe(fn: () => void): () => void;
  resetPosition(): void;
  setMeta(html: string): void;
  setReadout(main: string, detail?: string, tone?: "fail"): void;
}

function readPref(key: string): boolean {
  try { return localStorage.getItem(key) !== "0"; } catch { return true; }
}

function writePref(key: string, visible: boolean): void {
  try { localStorage.setItem(key, visible ? "1" : "0"); } catch { /* storage diblokir: tetap berlaku untuk sesi ini */ }
}

function viewportSize(): Size {
  return {
    width: window.innerWidth || document.documentElement?.clientWidth || 1024,
    height: window.innerHeight || document.documentElement?.clientHeight || 768
  };
}

/**
 * Penghalang overlay: kontrol bawaan game (hanya diukur), dock workspace, dan kolom lembar workspace di sisi dock
 * (dicadangkan walau workspace sedang dilipat, agar membuka workspace tidak menimpa overlay).
 */
export function overlayObstacles(doc: Document, view: Size): { obstacles: Rect[]; safeTop: number } {
  const native = measureNativeLayout(doc, view);
  const obstacles: Rect[] = [...native.obstacles];
  const dock = doc.getElementById(WORKSPACE_DOCK_ID);
  const r = dock?.getBoundingClientRect?.();
  if (r && r.width > 0 && r.height > 0) {
    obstacles.push({ left: r.left, top: r.top, width: r.width, height: r.height });
    const wsRect = doc.getElementById("ks-workspace")?.getBoundingClientRect?.();
    const sheetWidth = Math.max(PANEL_WIDTH, Math.round(wsRect?.width ?? 0));
    const onRight = r.left + r.width / 2 >= view.width / 2;
    const sheetLeft = onRight ? r.left - sheetWidth - 12 : r.left + r.width + 12;
    obstacles.push({ left: sheetLeft, top: 0, width: sheetWidth, height: view.height });
  }
  return { obstacles, safeTop: native.safeTop };
}

export function createGameOverlay(life: Lifecycle, opts: GameOverlayOptions): GameOverlay {
  const root = document.createElement("div");
  root.id = opts.id;
  // Di atas overlay game (canvas & dialog bawaan memakai z-index tinggi), sama dengan panel lama.
  root.className = "ks-hud ks-hud--top kp-overlay";
  root.dataset.activity = opts.activity;
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", opts.label);
  root.style.position = "fixed";
  root.hidden = true;
  const hideLabel = `Hide ${opts.label}`;
  root.innerHTML = `
      <div id="${opts.id}-bar" class="kp-overlay__bar">
        <span class="kp-overlay__grip" title="${OVERLAY_TEXT.dragToMove}" aria-hidden="true">${icon("drag", { size: "sm" })}</span>
        <span class="kp-overlay__title">${icon(opts.icon, { size: "sm" })}${escapeHtml(opts.title)}</span>
        <span id="${opts.id}-meta" class="kp-overlay__meta" aria-live="polite"></span>
        <button type="button" id="${opts.id}-hide" class="kp-btn kp-btn--icon" aria-label="${escapeHtml(hideLabel)}" title="${OVERLAY_TEXT.hideRadar}">${icon("hidden")}</button>
      </div>
      <canvas id="${opts.canvas.id}" class="kp-overlay__canvas${opts.canvas.round ? " kp-overlay__canvas--round" : ""}" width="${opts.canvas.width}" height="${opts.canvas.height}" role="img" aria-label="${escapeHtml(opts.canvas.label)}"></canvas>${opts.readout ? `
      <div id="${opts.id}-readout" class="kp-overlay__readout" aria-live="polite"></div>` : ""}
      <div id="${opts.id}-extra" class="kp-overlay__extra"></div>`;
  const q = (suffix: string): HTMLElement | null => root.querySelector<HTMLElement>(`#${opts.id}-${suffix}`);
  const bar = q("bar");
  const meta = q("meta");
  const hideBtn = q("hide");
  const readout = opts.readout ? q("readout") : null;
  const extra = q("extra") ?? root;
  const canvas = root.querySelector<HTMLElement>(`#${opts.canvas.id}`) ?? root;
  life.add(() => root.remove());

  let eligible = false;
  let preferred = readPref(opts.visibleKey);
  let placedOnce = false;
  const subscribers = new Set<() => void>();
  const notify = (): void => { for (const fn of [...subscribers]) fn(); };
  const shown = (): boolean => eligible && preferred;

  const hasSavedPos = (): boolean => {
    try { return Boolean(localStorage.getItem(opts.posKey)); } catch { return false; }
  };
  const sizeOf = (): Size => {
    const r = root.getBoundingClientRect?.();
    return { width: Math.max(r?.width || root.offsetWidth || 0, 160), height: Math.max(r?.height || root.offsetHeight || 0, 120) };
  };
  const autoPlace = (): void => {
    // Belum terpasang (fitur mulai di document_start): diukur lagi saat dipasang.
    if (!shown() || hasSavedPos() || !root.isConnected) return;
    const view = viewportSize();
    const env = overlayObstacles(document, view);
    const pos = placeOverlay(sizeOf(), view, env.obstacles, env.safeTop, opts.corner);
    root.style.left = `${pos.left}px`;
    root.style.top = `${pos.top}px`;
    root.style.right = "auto";
    root.style.bottom = "auto";
    placedOnce = true;
  };

  const apply = (): void => {
    const next = !shown();
    if (root.hidden !== next) root.hidden = next;
    if (!next && (!placedOnce || !hasSavedPos())) autoPlace();
  };

  if (bar) {
    life.add(makeDraggable(root, {
      handle: bar,
      storageKey: opts.posKey,
      margin: 8,
      onDragEnd(drop) {
        // Dilepas di atas kontrol bawaan / workspace: geser ke tempat bebas terdekat, lalu simpan.
        const view = viewportSize();
        const env = overlayObstacles(document, view);
        const snapped = snapOverlay(drop, sizeOf(), view, env.obstacles);
        if (snapped.left !== drop.left || snapped.top !== drop.top) {
          root.style.left = `${snapped.left}px`;
          root.style.top = `${snapped.top}px`;
          try { localStorage.setItem(opts.posKey, JSON.stringify(snapped)); } catch { /* storage diblokir */ }
        }
      },
      onReset() {
        placedOnce = false;
        autoPlace();
      }
    }));
  }
  // Tanpa posisi tersimpan, penempatan otomatis mengikuti ukuran viewport (event resize, bukan polling).
  life.listen(window, "resize", () => { if (shown() && !hasSavedPos()) autoPlace(); });
  // R6.3D: dock berpindah (dipasang setelah overlay, atau pindah sisi pada layar sempit) → kolom lembar berubah.
  life.listen(window, DOCK_LAYOUT_EVENT, () => { if (shown() && !hasSavedPos()) autoPlace(); });

  if (hideBtn) life.listen(hideBtn, "click", () => setPreferred(false));

  // Beberapa fitur (Futsal, Berburu) mulai di document_start, sebelum <body> ada: pasang setelah DOM siap, lalu tempatkan.
  const mount = (): void => {
    if (life.disposed || root.isConnected || !document.body) return;
    document.body.appendChild(root);
    placedOnce = false;
    apply();
  };
  if (document.body) mount();
  else life.listen(document, "DOMContentLoaded", mount);

  function setPreferred(visible: boolean): void {
    if (preferred === visible) return;
    preferred = visible;
    writePref(opts.visibleKey, visible);
    apply();
    notify();
  }

  return {
    root,
    canvas,
    extra,
    setEligible(next) {
      if (eligible === next) return;
      eligible = next;
      apply();
      notify();
    },
    isPreferred: () => preferred,
    setPreferred,
    isShown: shown,
    subscribe(fn) {
      subscribers.add(fn);
      return () => { subscribers.delete(fn); };
    },
    resetPosition() {
      try { localStorage.removeItem(opts.posKey); } catch { /* storage diblokir */ }
      placedOnce = false;
      autoPlace();
    },
    setMeta(html) {
      if (meta && meta.innerHTML !== html) meta.innerHTML = html;
    },
    setReadout(main, detail, tone) {
      if (!readout) return;
      if (readout.hidden !== !main) readout.hidden = !main;
      const html = `<b>${escapeHtml(main)}</b>${detail ? `<span>${escapeHtml(detail)}</span>` : ""}`;
      if (readout.innerHTML !== html) readout.innerHTML = html;
      const t = tone ?? "";
      if ((readout.dataset.tone ?? "") !== t) {
        if (t) readout.dataset.tone = t;
        else delete readout.dataset.tone;
      }
    }
  };
}

/**
 * Baris "Radar overlay" di tampilan workspace (pemilik visibilitas): sakelar Show on game screen + reset posisi.
 * Tersinkron dua arah dengan tombol Hide di overlay. `hint(shown, preferred)` = teks keterangan.
 */
export function overlayControlMarkup(idPrefix: string): string {
  return `
        <section class="kp-group" aria-labelledby="${idPrefix}-ov-title">
          <h4 id="${idPrefix}-ov-title" class="kp-group__title kp-t-section">${OVERLAY_TEXT.groupTitle}</h4>
          <div class="kp-row">
            <label class="kp-row__text" for="${idPrefix}-ov-switch"><span class="kp-t-label">${OVERLAY_TEXT.showOnScreen}</span><span id="${idPrefix}-ov-hint" class="kp-t-desc"></span></label>
            <span class="kp-row__end">
              <button type="button" id="${idPrefix}-ov-reset" class="kp-btn kp-btn--icon" aria-label="${OVERLAY_TEXT.resetPosition}" title="${OVERLAY_TEXT.resetPositionShort}">${icon("reset")}</button>
              <input id="${idPrefix}-ov-switch" type="checkbox" role="switch" class="kp-switch">
            </span>
          </div>
        </section>`;
}

export function bindOverlayControl(scope: HTMLElement, idPrefix: string, overlay: GameOverlay, life: Lifecycle, hint: (shown: boolean, preferred: boolean) => string): void {
  const sw = scope.querySelector<HTMLInputElement>(`#${idPrefix}-ov-switch`);
  const reset = scope.querySelector<HTMLElement>(`#${idPrefix}-ov-reset`);
  const hintEl = scope.querySelector<HTMLElement>(`#${idPrefix}-ov-hint`);
  const sync = (): void => {
    const preferred = overlay.isPreferred();
    if (sw && sw.checked !== preferred) sw.checked = preferred;
    sw?.setAttribute("aria-checked", String(preferred));
    if (reset) reset.hidden = !overlay.isShown();
    const text = hint(overlay.isShown(), preferred);
    if (hintEl && hintEl.textContent !== text) hintEl.textContent = text;
  };
  if (sw) life.listen(sw, "change", () => overlay.setPreferred(sw.checked));
  if (reset) life.listen(reset, "click", () => overlay.resetPosition());
  life.add(overlay.subscribe(sync));
  sync();
}
