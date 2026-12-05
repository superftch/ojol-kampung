// Floating Dock workspace (R6.2A.1): tombol ikon kecil tepat di bawah toolbar kanan bawaan game, dengan ukuran,
// sudut, dan jarak yang sama sehingga tampak menyatu dengan toolbar itu. Saat workspace dilipat hanya dock yang terlihat; saat dibuka, panel menempel pada dock dan terbuka ke arah dalam layar. Dock bisa
// digeser (makeDraggable bersama) dan menempel ke tepi terdekat; posisinya disimpan di kunci posisi workspace.
//
// Tata letak hanya dihitung ulang saat ada event: resize/zoom browser, ukuran toolbar bawaan berubah (dilipat),
// toolbar dipasang/dilepas, rute berubah, panel dibuka/dilipat, atau tampilan berganti. Tanpa polling, tanpa
// pemeriksaan per frame. Bila toolbar belum ada saat dipasang (game masih memuat), dicari ulang beberapa kali
// dengan jeda tetap lalu berhenti.
import { makeDraggable } from "../draggable.ts";
import { icon } from "../icons/icon.ts";
import type { Lifecycle } from "../lifecycle.ts";
import { measureNativeLayout, NATIVE_RAIL_SELECTOR } from "./native.ts";
import {
  anchorPanel, dockGap, dockSize, parseSavedDock, placeDock, snapDock,
  type DockEnv, type DockSide, type Size
} from "./placement.ts";
import { WORKSPACE_TEXT as T } from "./text.ts";

export const WORKSPACE_DOCK_ID = "ks-ws-dock";
/** Jeda pencarian ulang toolbar bawaan saat belum ada (berhenti setelah yang terakhir). */
export const RAIL_DISCOVERY_DELAYS_MS = [600, 1500, 4000, 10000] as const;
/** Lebar workspace yang dibuka (px), seukuran panel Profil bawaan game. */
export const PANEL_WIDTH = 380;
/** Lebar workspace saat mode lebar aktif (mis. tabel Usaha), tetap di-clamp ke viewport. */
export const PANEL_WIDE_WIDTH = 560;

export function clampPanelWidth(wide: boolean, viewWidth: number): number {
  if (!wide) return PANEL_WIDTH;
  const maxFit = Number.isFinite(viewWidth) && viewWidth > 0 ? Math.floor(viewWidth) - 88 : PANEL_WIDE_WIDTH;
  return Math.max(PANEL_WIDTH, Math.min(PANEL_WIDE_WIDTH, maxFit));
}
/**
 * R6.3D: dikirim di `window` setiap kali dock berpindah sisi/posisi. Overlay gameplay tanpa posisi tersimpan
 * menempatkan ulang dirinya (kolom lembar workspace ikut sisi dock). Tanpa event ini overlay yang dipasang sebelum
 * dock (urutan DOMContentLoaded) memakai penghalang lama, mis. radar Berburu menimpa lembar pada lebar ≤ 900 px.
 */
export const DOCK_LAYOUT_EVENT = "ks-ws-dock-layout";

export interface DockOptions {
  panel: HTMLElement;
  storageKey: string;
  isExpanded(): boolean;
  setExpanded(expanded: boolean): void;
  panelWidth?(): number;
}

export interface WorkspaceDock {
  element: HTMLElement;
  /** Jadwalkan hitung ulang tata letak (digabung ke satu frame). */
  relayout(): void;
  /** Perbarui jumlah tugas aktif di badge & label. */
  setRunning(count: number): void;
  /** Sinkronkan aria-expanded & label setelah panel dibuka/dilipat. */
  syncExpanded(): void;
  /** Cari toolbar bawaan lagi (mis. setelah rute berubah). */
  rediscover(): void;
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage diblokir */ }
}

const viewport = (): Size => ({
  width: window.innerWidth || document.documentElement.clientWidth || 1024,
  height: window.innerHeight || document.documentElement.clientHeight || 768
});

export function mountWorkspaceDock(life: Lifecycle, options: DockOptions): WorkspaceDock {
  const { panel, storageKey } = options;
  document.getElementById(WORKSPACE_DOCK_ID)?.remove();
  const dock = document.createElement("button");
  dock.type = "button";
  dock.id = WORKSPACE_DOCK_ID;
  dock.className = "ks-hud ks-ws-dock";
  dock.setAttribute("aria-controls", panel.id);
  // Hanya ikon + badge jumlah yang berjalan; nama & status ada di aria-label/title.
  dock.innerHTML = `${icon("hud", { size: "xl" })}<span class="ks-ws-dock__badge" aria-hidden="true" hidden></span>`;
  Object.assign(dock.style, { position: "fixed", left: "auto", top: "auto" });
  document.body.appendChild(dock);
  life.add(() => dock.remove());
  const badge = dock.querySelector<HTMLElement>(".ks-ws-dock__badge");

  let running = 0;
  let side: DockSide = "right";
  let env: DockEnv | null = null;
  let dragging = false;
  let frame: number | null = null;
  let railObserved: Element | null = null;
  let railParentObserved: Element | null = null;
  let discovery: Array<() => void> = [];

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => schedule()) : null;
  // Induk toolbar: hanya mutasi yang memasang/melepas toolbar itu sendiri yang memicu hitung ulang.
  const touchesRail = (nodes: NodeList): boolean =>
    Array.from(nodes).some((n) => n instanceof Element && (n.matches(NATIVE_RAIL_SELECTOR) || n.querySelector(NATIVE_RAIL_SELECTOR) !== null));
  const mo = typeof MutationObserver === "function"
    ? new MutationObserver((records) => { if (records.some((r) => touchesRail(r.addedNodes) || touchesRail(r.removedNodes))) schedule(); })
    : null;
  life.add(() => { ro?.disconnect(); mo?.disconnect(); });

  function syncLabel(): void {
    const expanded = options.isExpanded();
    dock.setAttribute("aria-expanded", String(expanded));
    const label = T.dockLabel(expanded ? T.dockHide : T.dockShow, running);
    dock.setAttribute("aria-label", label);
    dock.title = label;
    if (badge) {
      badge.hidden = running === 0;
      badge.textContent = running ? String(running) : "";
    }
  }

  /** Amati toolbar bawaan yang sekarang (ukuran) dan induknya (dipasang/dilepas). */
  function observeRail(rail: Element | null): void {
    if (rail === railObserved) return;
    const lost = railObserved !== null && rail === null;
    if (railObserved) ro?.unobserve(railObserved);
    railObserved = rail;
    if (rail) ro?.observe(rail);
    // Induk terakhir tetap diamati setelah toolbar dilepas, agar pemasangan ulangnya terlihat.
    const parent = rail?.parentElement ?? null;
    if (parent && parent !== railParentObserved) {
      mo?.disconnect();
      railParentObserved = parent;
      mo?.observe(parent, { childList: true });
    }
    // Toolbar hilang (mis. dirender ulang di tempat lain): cari lagi dengan jeda tetap yang terbatas.
    if (lost) rediscover();
  }

  function applyPanel(): void {
    if (!env || !options.isExpanded()) return;
    const r = dock.getBoundingClientRect();
    const targetWidth = options.panelWidth?.() ?? PANEL_WIDTH;
    const place = anchorPanel({ left: r.left, top: r.top, width: r.width, height: r.height }, side, targetWidth, env.view, env.safeTop + env.gap, env.gap, env.rail, env.obstacles);
    const s = panel.style;
    const set = (prop: "left" | "right" | "width" | "top" | "bottom" | "height" | "maxHeight", value: string): void => {
      if (s[prop] !== value) s[prop] = value;
    };
    set("left", `${place.left}px`);
    set("right", "auto");
    set("width", `${place.width}px`);
    set("top", `${place.top}px`);
    set("bottom", "auto");
    // Tinggi mengikuti isi sampai setinggi layar (R7B: atau sampai navigasi bawah bawaan); tepi atas tetap.
    set("height", "auto");
    set("maxHeight", `${place.height}px`);
    if (panel.dataset.ksDockSide !== side) panel.dataset.ksDockSide = side;
  }

  let lastPlaced = "";
  function layout(): void {
    frame = null;
    if (life.disposed || dragging) return;
    const view = viewport();
    const native = measureNativeLayout(document, view);
    observeRail(native.railElement);
    if (native.railElement) stopDiscovery();
    const size = dockSize(native.button);
    dock.style.setProperty("--ks-dock-size", `${size}px`);
    env = { view, size, gap: dockGap(native.gap), rail: native.rail, obstacles: native.obstacles, safeTop: native.safeTop };
    const place = placeDock(env, parseSavedDock(readStorage(storageKey)));
    side = place.side;
    dock.style.left = `${place.left}px`;
    dock.style.top = `${place.top}px`;
    dock.style.right = "auto";
    dock.style.bottom = "auto";
    dock.dataset.ksDockSide = side;
    dock.dataset.ksDockClear = String(place.clear);
    applyPanel();
    const key = `${place.left},${place.top},${side}`;
    if (key !== lastPlaced) {
      lastPlaced = key;
      // Nama literal (= DOCK_LAYOUT_EVENT): tes arsitektur mewajibkan nama CustomEvent literal.
      try { window.dispatchEvent(new CustomEvent("ks-ws-dock-layout")); } catch { /* CustomEvent tidak tersedia */ }
    }
  }

  function schedule(): void {
    if (life.disposed) return;
    // Tab tersembunyi tidak menjalankan rAF: hitung langsung (tidak ada yang digambar) agar posisi sudah benar
    // saat tab terlihat lagi.
    if (typeof requestAnimationFrame !== "function" || document.visibilityState === "hidden") return layout();
    if (frame !== null) return;
    frame = requestAnimationFrame(layout);
  }
  life.add(() => {
    if (frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
    frame = null;
  });

  function stopDiscovery(): void {
    for (const cancel of discovery) cancel();
    discovery = [];
  }
  function rediscover(): void {
    stopDiscovery();
    schedule();
    discovery = RAIL_DISCOVERY_DELAYS_MS.map((ms) => life.timeout(() => {
      if (!railObserved || !railObserved.isConnected) schedule();
    }, ms));
  }

  life.listen(window, "resize", schedule);

  life.add(makeDraggable(dock, {
    handle: dock,
    storageKey,
    margin: 4,
    resetOnDoubleClick: false,
    onMove: () => {
      dragging = true;
      dock.dataset.ksDragging = "true";
      if (env) {
        const r = dock.getBoundingClientRect();
        side = r.left + r.width / 2 < env.view.width / 2 ? "left" : "right";
        applyPanel();
      }
    },
    onDragEnd: (pos) => {
      dragging = false;
      delete dock.dataset.ksDragging;
      if (env) {
        const snapped = snapDock(pos, env);
        writeStorage(storageKey, { left: snapped.left, top: snapped.top, side: snapped.side });
      }
      schedule();
    },
    onReset: () => schedule()
  }));
  life.listen(dock, "click", () => options.setExpanded(!options.isExpanded()));
  // Escape di dalam panel melipat workspace dan mengembalikan fokus ke dock.
  life.listen<KeyboardEvent>(panel, "keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !options.isExpanded()) return;
    e.preventDefault();
    e.stopPropagation();
    options.setExpanded(false);
    dock.focus();
  });

  syncLabel();
  // Posisi awal dihitung langsung, di tugas yang sama dengan pemasangan: tidak ada frame di posisi bawaan.
  layout();
  rediscover();
  return {
    element: dock,
    relayout: schedule,
    setRunning(count) {
      if (count === running) return;
      running = count;
      syncLabel();
    },
    syncExpanded() {
      syncLabel();
      // Langsung (bukan frame berikutnya): panel sudah di posisinya pada frame pertama ia terlihat.
      if (frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      frame = null;
      layout();
    },
    rediscover
  };
}
