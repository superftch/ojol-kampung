// Jembatan navigasi peta usaha di dunia halaman (MAIN): memindahkan kamera peta 3D ke lokasi
// usaha (onSelect / centerOn) atau memicu pemilihan kavling usaha kosong (onPickBusiness).
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { FIBER_CANDIDATE_SELECTORS, fiberOf } from "./fiber.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isNum, isObj } from "./guards.ts";

export type UsahaNavRequest =
  | { id: string; kind: "location"; plotId: string | null; x: number; y: number }
  | { id: string; kind: "pick_business"; catalogId: string };

const EXTRA_SELECTORS: readonly string[] = [
  'div[aria-label*="Peta kampung"]',
  '[data-testid="walk-card"]',
  "canvas",
  "main"
];

export function findFiberPropCallback<T extends (...args: never[]) => unknown>(
  el: object | null,
  propName: string,
  maxDepth = 80
): T | null {
  if (!el) return null;
  let node: unknown = fiberOf(el);
  let depth = 0;
  while (isObj(node) && depth++ < maxDepth) {
    for (const key of ["memoizedProps", "pendingProps"] as const) {
      const props = node[key];
      if (isObj(props) && typeof props[propName] === "function") {
        return props[propName] as T;
      }
    }
    node = node.return;
  }
  return null;
}

function findCallbackAcrossPage<T extends (...args: never[]) => unknown>(propName: string): T | null {
  const seen = new Set<Element>();
  const selectors = [...EXTRA_SELECTORS, ...FIBER_CANDIDATE_SELECTORS];
  for (const sel of selectors) {
    let el: Element | null = null;
    try {
      el = document.querySelector(sel);
    } catch {
      el = null;
    }
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const cb = findFiberPropCallback<T>(el, propName);
    if (cb) return cb;
  }
  return null;
}

function parseNavRequest(raw: unknown): UsahaNavRequest | null {
  if (!isObj(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id : "";
  if (raw.kind === "location" && isNum(raw.x) && isNum(raw.y)) {
    return {
      id,
      kind: "location",
      plotId: typeof raw.plotId === "string" && raw.plotId.trim() ? raw.plotId.trim() : null,
      x: raw.x,
      y: raw.y
    };
  }
  if (raw.kind === "pick_business" && typeof raw.catalogId === "string" && raw.catalogId.trim()) {
    return { id, kind: "pick_business", catalogId: raw.catalogId.trim() };
  }
  return null;
}

function emitNavResult(detail: { id: string; ok: boolean; mode: "select" | "center" | "pick" | "none"; message?: string }): void {
  window.dispatchEvent(new CustomEvent("ks_usaha_nav_result", { detail }));
}

export function installUsahaNavigation(life: Lifecycle): void {
  life.listen<CustomEvent<unknown>>(window, "ks_usaha_nav_request", (ev) => {
    const req = parseNavRequest(ev.detail);
    if (!req) return;

    if (req.kind === "location") {
      const onSelect = req.plotId
        ? findCallbackAcrossPage<(plotId: string, coords?: { x: number; y: number }) => unknown>("onSelect")
        : null;
      if (onSelect && req.plotId) {
        try {
          onSelect(req.plotId, { x: req.x, y: req.y });
          emitNavResult({ id: req.id, ok: true, mode: "select" });
          return;
        } catch { /* fallback ke centerOn */ }
      }
      const village = getInstance("village");
      if (isObj(village) && typeof village.centerOn === "function") {
        try {
          callMethod(village, "centerOn", req.x, req.y);
          emitNavResult({ id: req.id, ok: true, mode: "center" });
          return;
        } catch { /* scene berubah */ }
      }
      emitNavResult({ id: req.id, ok: false, mode: "none", message: "Map camera is not ready yet. Move the map slightly and try again." });
      return;
    }

    const onPick = findCallbackAcrossPage<(catalogId: string) => unknown>("onPickBusiness");
    if (onPick) {
      try {
        onPick(req.catalogId);
        emitNavResult({ id: req.id, ok: true, mode: "pick" });
        return;
      } catch { /* fallback error */ }
    }
    emitNavResult({
      id: req.id,
      ok: false,
      mode: "none",
      message: "Could not highlight an empty plot automatically on this view."
    });
  });
}
