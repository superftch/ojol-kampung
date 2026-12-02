// Penelusuran React fiber (cadangan bila hook prototipe belum menangkap instance): dari elemen DOM
// game naik lewat fiber.return dan baca ref hook (useRef -> memoizedState.current). Modul murni:
// elemen & fiber diperlakukan sebagai objek tidak tepercaya.
import { isObj, type Obj } from "./guards.ts";

/** Elemen DOM game yang dicoba berurutan (peta desa, mancing, diving, TPU, canvas apa pun). */
export const FIBER_CANDIDATE_SELECTORS: readonly string[] = [
  '[data-testid="walk-kemudi"]',
  '[data-testid="kemudi-go"]',
  '[data-testid="kemudi-putar"]',
  '[data-testid="walk-nav"]',
  'div[aria-label*="Peta kampung"]',
  '[data-testid="walk-card"]',
  '[data-testid="pancing-canvas"]',
  '[data-testid="pancing"]',
  '[data-testid="pancing-sonar"]',
  '[data-testid="pancing-gulung"]',
  '[data-testid="pancing-celup"]',
  '[data-testid="pancing-lempar"]',
  '[data-testid="diving-dalam"]',
  '[data-testid="diving-kerang-dekat"]',
  '[data-testid="diving-oksigen"]',
  '[data-testid="jelajah-tpu"]',
  '[data-testid="tpu-canvas"]',
  "canvas"
];

/** Fiber React yang ditempel di elemen (`__reactFiber$…` / `__reactInternalInstance$…`). */
export function fiberOf(el: object): unknown {
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
  return key ? Reflect.get(el, key) as unknown : undefined;
}

const MAX_HOOKS_PER_FIBER = 200;

/**
 * Nilai `.current` dari semua ref hook pada fiber dan leluhurnya (maks `maxDepth` fiber), urut dari
 * fiber terdekat. Daftar hook dibatasi agar daftar berputar tidak membuat loop tanpa akhir.
 */
export function collectFiberRefs(fiber: unknown, maxDepth = 40): Obj[] {
  const out: Obj[] = [];
  let node: unknown = fiber;
  let depth = 0;
  while (isObj(node) && depth++ < maxDepth) {
    let hook: unknown = node.memoizedState;
    let n = 0;
    while (isObj(hook) && n++ < MAX_HOOKS_PER_FIBER) {
      const s = hook.memoizedState;
      if (isObj(s) && isObj(s.current)) out.push(s.current);
      hook = hook.next;
    }
    node = node.return;
  }
  return out;
}

/** Instance renderer peta desa 3D (auto-ojol mode kendarai). */
export function isVillageFiberInstance(inst: Obj): boolean {
  return typeof inst.setKemudi === "function" ||
    (inst.kind === "three" && Boolean(inst.walk)) ||
    (typeof inst.walkPose === "function" && Boolean(inst.scene));
}
