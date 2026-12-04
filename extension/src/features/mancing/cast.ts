// Kontrol lempar kail (Celup / Lempar) dan klik pointer natural pada tombol game.
//
// createCastScheduler() memiliki state lemparan: lemparan yang sedang antre (`pending`) dan waktu
// lemparan terakhir. Content script tidak lagi menyimpan castPending/lastCelupTime sendiri; ia
// membaca lewat isPending()/lastCastAt() dan membatalkan lewat cancel().

import { GAME_SEL, isMancingUiElement } from "./game-dom.ts";

export type Jitter = (min: number, max: number) => number;
type Schedule = (fn: () => void, ms: number) => unknown;

/** Bilangan bulat acak natural dalam rentang [min, max]. */
export function humanJitter(min: number, max: number, rng: () => number = Math.random): number {
  return Math.floor(min + rng() * (max - min + 1));
}

interface ClickableElement {
  disabled?: boolean;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  dispatchEvent(event: Event): boolean;
}

export interface NaturalClickOptions {
  jitter?: Jitter;
  schedule?: Schedule;
  rng?: () => number;
}

/**
 * Klik seperti manusia: pointerover/enter/down di titik acak di dalam tombol, lalu pointerup dan
 * click setelah 65–135 ms. `canClick` diperiksa ulang tepat sebelum click; bila false, hanya
 * pointerup yang dikirim. callback(clicked) selalu dipanggil.
 */
export function naturalClick(
  element: ClickableElement | null | undefined,
  callback?: ((clicked: boolean) => void) | null,
  canClick?: (() => boolean) | null,
  { jitter = humanJitter, schedule = setTimeout, rng = Math.random }: NaturalClickOptions = {}
): void {
  if (!element || element.disabled) {
    callback?.(false);
    return;
  }
  const rect = element.getBoundingClientRect();
  const padX = Math.max(3, rect.width * 0.15);
  const padY = Math.max(3, rect.height * 0.15);
  const eventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: Math.round(rect.left + padX + rng() * (rect.width - 2 * padX)),
    clientY: Math.round(rect.top + padY + rng() * (rect.height - 2 * padY)),
    pointerType: "mouse"
  };

  element.dispatchEvent(new PointerEvent("pointerover", eventInit));
  element.dispatchEvent(new PointerEvent("pointerenter", eventInit));
  element.dispatchEvent(new PointerEvent("pointerdown", { ...eventInit, buttons: 1, pressure: 0.5 }));

  schedule(() => {
    element.dispatchEvent(new PointerEvent("pointerup", { ...eventInit, buttons: 0, pressure: 0 }));
    const clicked = !canClick || canClick();
    if (clicked) element.dispatchEvent(new MouseEvent("click", eventInit));
    callback?.(clicked);
  }, jitter(65, 135));
}

export type CastKind = "celup" | "lempar";

interface QueryRoot {
  querySelector(selector: string): Element | null;
}

/** Tombol Celup/Lempar: testid resmi dulu, lalu teks tombol di area pancing (bukan HUD kita). */
export function findCastButton(kind: CastKind, root: QueryRoot = document): HTMLButtonElement | null {
  const byTestId = root.querySelector(GAME_SEL.cast(kind));
  if (byTestId) return byTestId as HTMLButtonElement;
  const scope = root.querySelector(GAME_SEL.root) ?? root;
  const pattern = kind === "celup" ? /\bcelup\b/i : /\blempar\b/i;
  const buttons = Array.from((scope as ParentNode).querySelectorAll?.("button") ?? []);
  return buttons.find((b) => !isMancingUiElement(b) && pattern.test((b.textContent || "").trim())) ?? null;
}

interface ReadyCheckable {
  disabled?: boolean;
  getAttribute(name: string): string | null;
}

export function isCastButtonReady(btn: ReadyCheckable | null | undefined): boolean {
  return !!(btn && !btn.disabled && !btn.getAttribute("aria-busy"));
}

export interface CastSchedulerDeps {
  /** Auto-lempar boleh jalan sekarang (fitur aktif, di halaman mancing, tab terlihat). */
  canAutoCast(): boolean;
  modeNatural(): boolean;
  findButton(kind: CastKind): (ClickableElement & ReadyCheckable) | null;
  /** Jeda pasca-kartu-ikan masih berlaku pada waktu `now` (lemparan ditahan). */
  inLootCooldown(now: number): boolean;
  now(): number;
  click?: typeof naturalClick;
  jitter?: Jitter;
  schedule?: Schedule;
}

export function createCastScheduler(deps: CastSchedulerDeps) {
  const jitter = deps.jitter ?? humanJitter;
  const schedule = deps.schedule ?? setTimeout;
  const click = deps.click ?? naturalClick;
  let pending: symbol | null = null;
  let lastCastAt = 0;

  /** Antre satu lemparan dengan jeda natural; tidak melakukan apa pun bila belum waktunya. */
  function scheduleCast(useLempar = false): void {
    if (pending || !deps.canAutoCast()) return;
    const now = deps.now();
    const cooldown = deps.modeNatural() ? jitter(2200, 3800) : 1200;
    if (now - lastCastAt < cooldown) return;
    if (deps.inLootCooldown(now)) return;

    const kind: CastKind = useLempar ? "lempar" : "celup";
    if (!isCastButtonReady(deps.findButton(kind))) return;

    const cast = Symbol("cast");
    pending = cast;
    lastCastAt = now;
    const finish = (): void => {
      if (pending === cast) pending = null;
    };

    schedule(() => {
      const btn = deps.findButton(kind);
      const canClick = (): boolean => pending === cast && deps.canAutoCast() && isCastButtonReady(btn);
      if (!canClick()) {
        finish();
        return;
      }
      click(btn, (clicked) => {
        if (clicked) {
          lastCastAt = deps.now();
          schedule(finish, 800);
        } else {
          finish();
        }
      }, canClick, { jitter, schedule });
    }, deps.modeNatural() ? jitter(160, 360) : 30);
  }

  return {
    schedule: scheduleCast,
    isPending: (): boolean => pending !== null,
    /** Lupakan lemparan yang sedang antre (klik yang sudah terjadwal tidak akan dikirim). */
    cancel(): void { pending = null; },
    lastCastAt: (): number => lastCastAt
  };
}
