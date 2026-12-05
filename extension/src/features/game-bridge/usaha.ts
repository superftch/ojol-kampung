// Jembatan navigasi peta usaha di dunia halaman (MAIN): memindahkan kamera peta 3D ke lokasi
// usaha (onSelect / centerOn) atau memicu pemilihan kavling usaha kosong (onPickBusiness / world.plots).
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { FIBER_CANDIDATE_SELECTORS, fiberOf } from "./fiber.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isNum, isObj } from "./guards.ts";

export type UsahaNavRequest =
  | { id: string; kind: "location"; plotId: string | null; x: number; y: number }
  | {
      id: string;
      kind: "pick_business";
      catalogId: string;
      footprint?: { w: number; h: number };
      zone?: "dermaga" | "tepi-air";
    };

const EXTRA_SELECTORS: readonly string[] = [
  '[role="dialog"]',
  'div[aria-label*="Peta kampung"]',
  '[data-testid="walk-card"]',
  "canvas",
  "main",
  "#__next"
];

function findInFiberTree<T>(
  match: (props: Record<string, unknown>) => T | null,
  maxUp = 80,
  maxDown = 350
): T | null {
  const seenEl = new Set<Element>();
  const roots: object[] = [];
  const selectors = [...EXTRA_SELECTORS, ...FIBER_CANDIDATE_SELECTORS];
  for (const sel of selectors) {
    let el: Element | null = null;
    try { el = document.querySelector(sel); } catch { el = null; }
    if (!el || seenEl.has(el)) continue;
    seenEl.add(el);
    let node: unknown = fiberOf(el);
    let depth = 0;
    let top: object | null = null;
    while (isObj(node) && depth++ < maxUp) {
      top = node;
      for (const key of ["memoizedProps", "pendingProps"] as const) {
        const props = node[key];
        if (isObj(props)) {
          const hit = match(props);
          if (hit !== null) return hit;
        }
      }
      node = node.return;
    }
    if (top) roots.push(top);
  }
  const visited = new Set<object>();
  for (const root of roots) {
    const queue: object[] = [root];
    let steps = 0;
    while (queue.length > 0 && steps++ < maxDown) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const rec = cur as Record<string, unknown>;
      for (const key of ["memoizedProps", "pendingProps"] as const) {
        const props = rec[key];
        if (isObj(props)) {
          const hit = match(props);
          if (hit !== null) return hit;
        }
      }
      if (isObj(rec.child)) queue.push(rec.child);
      if (isObj(rec.sibling)) queue.push(rec.sibling);
    }
  }
  return null;
}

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
  return findInFiberTree<T>((props) => (typeof props[propName] === "function" ? (props[propName] as T) : null));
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
    const fp = isObj(raw.footprint) && isNum(raw.footprint.w) && isNum(raw.footprint.h)
      ? { w: raw.footprint.w, h: raw.footprint.h }
      : undefined;
    const zone = raw.zone === "dermaga" || raw.zone === "tepi-air" ? raw.zone : undefined;
    return { id, kind: "pick_business", catalogId: raw.catalogId.trim(), footprint: fp, zone };
  }
  return null;
}

interface WorldPlot {
  id: string;
  k: string;
  s: string;
  x: number;
  y: number;
  e?: unknown;
  g?: string | null;
}

const isDermagaPlot = (id: string): boolean => /-D\d+$/i.test(id) || /^D\d/i.test(id);
const isTepiAirPlot = (id: string): boolean => !isDermagaPlot(id) && /^P\d+-/i.test(id);

function findBestEmptyPlot(
  plotsRaw: readonly unknown[],
  footprint: { w: number; h: number } = { w: 1, h: 1 },
  zone?: "dermaga" | "tepi-air",
  origin: { x: number; y: number } = { x: 0, y: 0 }
): { id: string; x: number; y: number } | null {
  const plots: WorldPlot[] = [];
  for (const item of plotsRaw) {
    if (!isObj(item)) continue;
    if (typeof item.id !== "string" || typeof item.k !== "string" || typeof item.s !== "string") continue;
    if (!isNum(item.x) || !isNum(item.y)) continue;
    plots.push({
      id: item.id,
      k: item.k,
      s: item.s,
      x: item.x,
      y: item.y,
      e: item.e,
      g: typeof item.g === "string" ? item.g : null
    });
  }

  const dist = (x: number, y: number): number => Math.hypot(x - origin.x, y - origin.y);
  const avail = plots.filter((p) => {
    if (p.k !== "U" || p.s !== "A" || p.e) return false;
    if (zone === "dermaga") return isDermagaPlot(p.id);
    if (isDermagaPlot(p.id)) return false;
    if (zone === "tepi-air") return isTepiAirPlot(p.id);
    return true;
  });

  if (zone === "dermaga" || footprint.w <= 1 && footprint.h <= 1) {
    const candidates = zone === "dermaga" ? avail : avail.filter((p) => !p.g);
    candidates.sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y));
    return candidates[0] ? { id: candidates[0].id, x: candidates[0].x, y: candidates[0].y } : null;
  }

  if (footprint.h > 1) {
    const groups = new Map<string, WorldPlot[]>();
    for (const p of plots) {
      if (p.k === "U" && p.g) groups.set(p.g, [...(groups.get(p.g) ?? []), p]);
    }
    const valid = [...groups.values()]
      .filter((grp) => {
        if (!grp.every((p) => p.s === "A" && !p.e)) return false;
        const xs = grp.map((p) => p.x);
        const ys = grp.map((p) => p.y);
        const spanW = Math.max(...xs) - Math.min(...xs) + 1;
        const spanH = Math.max(...ys) - Math.min(...ys) + 1;
        return (spanW >= footprint.w && spanH >= footprint.h) || (spanW >= footprint.h && spanH >= footprint.w);
      })
      .sort((a, b) => dist(a[0]!.x, a[0]!.y) - dist(b[0]!.x, b[0]!.y));
    const pick = valid[0]?.[0];
    return pick ? { id: pick.id, x: pick.x, y: pick.y } : null;
  }

  const singleAvail = avail.filter((p) => !p.g);
  const byCoord = new Map(singleAvail.map((p) => [`${p.x},${p.y}`, p]));
  const paired = singleAvail.filter((p) => {
    for (let dx = 1; dx < footprint.w; dx++) {
      if (!byCoord.has(`${p.x + dx},${p.y}`)) return false;
    }
    return true;
  });
  paired.sort((a, b) => dist(a.x, a.y) - dist(b.x, b.y));
  return paired[0] ? { id: paired[0].id, x: paired[0].x, y: paired[0].y } : null;
}

function emitNavResult(detail: {
  id: string;
  ok: boolean;
  mode: "select" | "center" | "pick" | "none";
  plotId?: string;
  message?: string;
}): void {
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
          emitNavResult({ id: req.id, ok: true, mode: "select", plotId: req.plotId });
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
      } catch { /* fallback ke world.plots */ }
    }

    const worldObj = findInFiberTree<{ plots: unknown[]; hub?: { x?: number; y?: number } }>((props) => {
      const w = props.world;
      return isObj(w) && Array.isArray(w.plots) ? (w as { plots: unknown[]; hub?: { x?: number; y?: number } }) : null;
    });
    const meObj = findInFiberTree<{ home?: { x?: number; y?: number } }>((props) => {
      const m = props.me;
      return isObj(m) && isObj(m.home) ? (m as { home?: { x?: number; y?: number } }) : null;
    });
    const origin = {
      x: isNum(meObj?.home?.x) ? meObj.home.x : isNum(worldObj?.hub?.x) ? worldObj.hub.x : 0,
      y: isNum(meObj?.home?.y) ? meObj.home.y : isNum(worldObj?.hub?.y) ? worldObj.hub.y : 0
    };

    const bestPlot = worldObj ? findBestEmptyPlot(worldObj.plots, req.footprint, req.zone, origin) : null;
    if (bestPlot) {
      const onSelect = findCallbackAcrossPage<(plotId: string, coords?: { x: number; y: number }) => unknown>("onSelect");
      if (onSelect) {
        try {
          onSelect(bestPlot.id, { x: bestPlot.x, y: bestPlot.y });
          emitNavResult({ id: req.id, ok: true, mode: "select", plotId: bestPlot.id });
          return;
        } catch { /* fallback ke centerOn */ }
      }
      const village = getInstance("village");
      if (isObj(village) && typeof village.centerOn === "function") {
        try {
          callMethod(village, "centerOn", bestPlot.x, bestPlot.y);
          emitNavResult({ id: req.id, ok: true, mode: "center", plotId: bestPlot.id });
          return;
        } catch { /* fallback */ }
      }
    }

    if (req.zone === "dermaga" || req.zone === "tepi-air") {
      const village = getInstance("village");
      if (isObj(village) && typeof village.centerOn === "function") {
        try {
          const [cx, cy] = req.zone === "dermaga" ? [113, -23] : [-52, -27];
          callMethod(village, "centerOn", cx, cy);
          emitNavResult({ id: req.id, ok: true, mode: "center" });
          return;
        } catch { /* fallback */ }
      }
    }

    emitNavResult({
      id: req.id,
      ok: false,
      mode: "none",
      message: worldObj ? "No matching empty Kavling found on this map." : "Could not highlight an empty plot automatically on this view."
    });
  });
}
