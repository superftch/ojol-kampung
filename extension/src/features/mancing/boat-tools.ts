// Alat kapal sebelum lempar: Auto-Jaring (umpan gratis harian), Auto-Lampu malam, dan guard
// jumlah joran. Keputusan murni (shouldDeployJaringNow, decideLampuAction, isNightFromJamText)
// terpisah dari pengendali yang memiliki state cooldown (createBoatToolsGuard).
import type { Tone } from "../../shared/hud-shell.ts";

/** Jam game dari chip "pancing-jam": "Malam" atau "HH.MM". Lampu efektif 18.30–04.30. */
export function isNightFromJamText(text: string | null | undefined): boolean {
  const lower = String(text || "").toLowerCase();
  if (lower.includes("malam")) return true;
  const m = lower.match(/(\d{1,2})\.(\d{2})/);
  if (!m) return false;
  const mins = parseInt(m[1]!, 10) * 60 + parseInt(m[2]!, 10);
  return mins >= 1110 || mins < 270;
}

/**
 * Jaring menghasilkan 45% Cumi di kedalaman >= 20 m (vs 5% di < 8 m). Saat autopilot menuju laut
 * dalam, tunggu sampai >= 20 m sebelum tebar.
 */
export function shouldDeployJaringNow({ autoNavigasi, targetMinDepth, currentDepth }: {
  autoNavigasi: boolean;
  targetMinDepth: unknown;
  currentDepth: unknown;
}): boolean {
  return !(autoNavigasi && Number(targetMinDepth) >= 20 && Number(currentDepth) > 0 && Number(currentDepth) < 20);
}

/**
 * Lampu menambah rame +0.25 tapi juga memicu 1.5x kembung/selar/layang/tongkol/cakalang. Malam:
 * nyala; kecuali saat membakar umpan besar (Laut Lepas, atau Ternak dengan umpan-ikan) dan sudah
 * 5/5 Ramai, lampu dimatikan agar ikan raksasa tidak terencerkan. Siang: mati.
 */
export function decideLampuAction({ isNight, isPressed, strategi, sonarBars, activeUmpan }: {
  isNight: boolean;
  isPressed: boolean;
  strategi: string;
  sonarBars?: number | null;
  activeUmpan?: string;
}): "on" | "off" | null {
  if (!isNight) return isPressed ? "off" : null;
  const isBurningBigBait = strategi === "laut-lepas" || (strategi === "ternak-ikan" && activeUmpan === "umpan-ikan");
  if (isBurningBigBait && typeof sonarBars === "number" && sonarBars >= 5) return isPressed ? "off" : null;
  return isPressed ? null : "on";
}

export interface ToolButton {
  disabled?: boolean;
  getAttribute(name: string): string | null;
}

export interface BoatToolsDeps<B extends ToolButton = ToolButton> {
  config(): { autoJaring: boolean; autoLampu: boolean; autoNavigasi: boolean; singleRodProfit: boolean; strategiUmpan: string };
  profile(): { hasJaring?: boolean; hasLampu?: boolean; joranMaks?: number };
  /** Tombol game berdasarkan data-testid (pancing-jaring, pancing-lampu, pancing-kail). */
  button(testId: "pancing-jaring" | "pancing-lampu" | "pancing-kail"): B | null;
  sonar(): { depth?: number; bars?: number | null } | null;
  targetMinDepth(): number;
  isNight(): boolean;
  equippedBait(): string;
  desiredRods(): number;
  readActiveRods(btn: B): number | null;
  readBoatMaxRods(btn: B, fallback: unknown): number;
  status(title: string, detail: string, tone?: Tone): void;
  click(btn: B): void;
  onJaringUsed(): void;
  now(): number;
}

const JARING_COOLDOWN_MS = 4000;
const LAMPU_CHECK_MS = 5000;
const KAIL_CLICK_GAP_MS = 450;
/** Tombol joran yang tidak berubah lebih lama dari ini tidak lagi memblokir lemparan. */
const KAIL_DEADLOCK_MS = 6000;

const isIdle = (btn: ToolButton): boolean => !btn.disabled && !btn.getAttribute("aria-busy");

/**
 * Pengendali alat kapal. check() menjalankan paling banyak satu aksi per tick dan mengembalikan
 * true bila lemparan harus ditahan pada tick ini.
 */
export function createBoatToolsGuard<B extends ToolButton>(deps: BoatToolsDeps<B>) {
  let lastJaringAt = 0;
  let lastLampuCheckAt = 0;
  let lastKailClickAt = 0;
  let kailAdjustStartedAt = 0;

  function check(): boolean {
    const now = deps.now();
    const config = deps.config();
    const profile = deps.profile();
    const sonar = config.autoJaring || config.autoLampu ? deps.sonar() : null;

    // 1. Auto-Jaring: umpan gratis bila kapal punya jaring & tidak cooldown.
    if (config.autoJaring && profile.hasJaring && now - lastJaringAt > JARING_COOLDOWN_MS) {
      const btn = deps.button("pancing-jaring");
      const targetMinDepth = config.autoNavigasi ? deps.targetMinDepth() : 0;
      if (btn && isIdle(btn) && shouldDeployJaringNow({ autoNavigasi: config.autoNavigasi, targetMinDepth, currentDepth: sonar?.depth || 0 })) {
        lastJaringAt = now;
        deps.onJaringUsed();
        deps.status("Casting Jaring", "Catching free daily Umpan…", "info");
        deps.click(btn);
        return true;
      }
    }

    // 2. Auto-Lampu malam.
    if (config.autoLampu && profile.hasLampu && now - lastLampuCheckAt > LAMPU_CHECK_MS) {
      lastLampuCheckAt = now;
      const btn = deps.button("pancing-lampu");
      if (btn) {
        const action = decideLampuAction({
          isNight: deps.isNight(),
          isPressed: btn.getAttribute("aria-pressed") === "true",
          strategi: config.strategiUmpan,
          sonarBars: sonar?.bars ?? null,
          activeUmpan: deps.equippedBait()
        });
        if (action) {
          deps.click(btn);
          return true;
        }
      }
    }

    // 3. Guard jumlah joran. Tombol game berputar 1 -> 2 -> 3 -> 1 ("Joran dipasang: X dari Y");
    // lemparan ditahan selama jumlahnya belum sesuai target, termasuk saat transisi 2 -> 3 -> 1.
    if (!config.singleRodProfit) return false;
    const btnKail = deps.button("pancing-kail");
    if (!btnKail) {
      kailAdjustStartedAt = 0;
      return false;
    }
    const activeRods = deps.readActiveRods(btnKail);
    const desiredRods = Math.min(deps.desiredRods(), deps.readBoatMaxRods(btnKail, profile.joranMaks));
    if (activeRods === null || activeRods === desiredRods) {
      kailAdjustStartedAt = 0;
      return false;
    }
    if (!isIdle(btnKail)) return false;
    if (kailAdjustStartedAt === 0) kailAdjustStartedAt = now;
    if (now - kailAdjustStartedAt > KAIL_DEADLOCK_MS) return false;
    if (now - lastKailClickAt > KAIL_CLICK_GAP_MS) {
      lastKailClickAt = now;
      deps.status("Setting rods…", `Changing rods ${activeRods} → ${desiredRods} before casting…`, "wait");
      deps.click(btnKail);
    }
    return true;
  }

  return {
    check,
    /** Lupakan penyesuaian joran yang sedang berjalan (mis. saat Auto-Mancing dimulai ulang). */
    resetRodAdjust(): void { kailAdjustStartedAt = 0; }
  };
}
