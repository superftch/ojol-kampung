// Kebijakan grafik (modul murni): mode pilihan popup, gerbang FPS adaptif, dan pemantau beban
// untuk resolusi dinamis. Tanpa DOM/chrome; dipakai popup (kunci & label), content script (baca
// setelan), dan dunia halaman (penerapan ke renderer Three.js game).

/**
 * - `asli`: extension tidak menyentuh renderer game sama sekali.
 * - `optimal`: tampilan tetap seperti game; FPS adaptif di adegan santai + resolusi turun hanya
 *   saat frame tersendat.
 * - `ringan`: seperti optimal, ditambah mode ringan bawaan game (`ks-pasar-ringan`), pixel
 *   ratio maksimal 1, bayangan & antialias mati.
 * Optimal & ringan juga menahan bangun ulang peta desa selama kamera zoom/geser.
 */
export const GRAFIK_MODES = ["asli", "optimal", "ringan"] as const;
export type GrafikMode = (typeof GRAFIK_MODES)[number];

export interface GrafikConfig {
  mode: GrafikMode;
  afk: boolean;
}

export const DEFAULT_GRAFIK_CONFIG: GrafikConfig = { mode: "asli", afk: false };

/** Kunci chrome.storage.local (dibaca content script, ditulis popup). */
export const GRAFIK_MODE_KEY = "ks_grafik_mode";
export const GRAFIK_AFK_KEY = "ks_grafik_afk";
/** Semua kunci setelan grafik di chrome.storage.local. */
export const GRAFIK_STORAGE_KEYS = [GRAFIK_MODE_KEY, GRAFIK_AFK_KEY] as const;

/** Kunci localStorage milik game: "1" = mode ringan bawaan (dibaca saat scene dibuka). */
export const GAME_RINGAN_KEY = "ks-pasar-ringan";
/** Penanda bahwa `GAME_RINGAN_KEY` dipasang extension (hanya itu yang boleh dicabut lagi). */
export const GAME_RINGAN_MARK_KEY = "ks_grafik_ringan_v1";
/** Salinan mode terakhir di localStorage halaman: dibaca sinkron saat konteks WebGL dibuat. */
export const MODE_CACHE_KEY = "ks_grafik_mode_cache";

export const GRAFIK_TUNING = {
  /** Interval pemindaian kanvas baru (ms). */
  scanMs: 1000,
  /** Kanvas tanpa renderer game dicoba sebanyak ini lalu diabaikan (overlay 2D, dsb.). */
  scanAttempts: 30,
  /** Input pemain dalam selang ini membuat adegan tetap 60 fps. */
  activeHoldMs: 1500,
  /** Tanpa input selama ini = AFK (bila opsi Hemat saat AFK aktif). */
  afkAfterMs: 60_000,
  fpsActive: 60,
  fpsIdle: 30,
  /** Lantai: game membatasi langkah fisika 0,05 dtk per frame, di bawah 20 fps gerak melambat. */
  fpsAfk: 20,
  /** Kamera bergeser mendatar lebih cepat dari ini (unit/dtk) dianggap aktif (perahu jalan, dsb.). */
  camMovePerSec: 0.4,
  prMin: 1,
  prStep: 0.25,
  ringanCap: 1,
  /** Jendela sampel pemantau beban (ms). */
  loadWindowMs: 2000,
  loadMinSamples: 20,
  /** Interval frame > faktor × vsync dihitung frame jatuh. */
  dropFactor: 1.7,
  dropHigh: 0.2,
  dropLow: 0.04,
  downAfterMs: 2000,
  upAfterMs: 8000,
  /** Peta desa: kamera dianggap berhenti setelah tidak bergeser/zoom selama ini (ms). */
  worldSettleMs: 400,
  /** Bangun ulang peta yang ditunda tetap dijalankan paling lambat setelah ini (ms). */
  worldMaxDeferMs: 10_000,
  /** Hiasan RT/RW (bangun ulang ~0,75 dtk) baru dibangun setelah kamera diam selama ini (ms). */
  rtrwSettleMs: 1500,
  rtrwMaxDeferMs: 20_000,
  /** Peta bayangan desa digambar ulang setelah kamera diam selama ini (ms). */
  shadowSettleMs: 200,
  /** Jeda sebelum shader peta dikompilasi di muka setelah dibangun ulang (ms). */
  warmDelayMs: 600,
  /** Jeda pemeriksaan bangun ulang yang ditunda (ms). */
  worldPollMs: 120
} as const;

export type GrafikTuning = typeof GRAFIK_TUNING;

export const isGrafikMode = (v: unknown): v is GrafikMode =>
  typeof v === "string" && (GRAFIK_MODES as readonly string[]).includes(v);

/** Setelan dari chrome.storage.local (nilai rusak = bawaan). */
export function readStoredGrafikConfig(res: unknown): GrafikConfig {
  const r = res && typeof res === "object" ? (res as Record<string, unknown>) : {};
  return {
    mode: isGrafikMode(r[GRAFIK_MODE_KEY]) ? r[GRAFIK_MODE_KEY] : DEFAULT_GRAFIK_CONFIG.mode,
    afk: r[GRAFIK_AFK_KEY] === true
  };
}

/** Detail event ks_grafik_config (tidak tepercaya); null bila bentuknya salah. */
export function parseGrafikConfig(detail: unknown): GrafikConfig | null {
  if (!detail || typeof detail !== "object") return null;
  const d = detail as Record<string, unknown>;
  if (!isGrafikMode(d.mode) || typeof d.afk !== "boolean") return null;
  return { mode: d.mode, afk: d.afk };
}

/** Atribut konteks WebGL: antialias dimatikan di mode ringan (konteks baru saja). */
export function webglAttributes(type: unknown, attrs: unknown, ringan: boolean): unknown {
  if (!ringan || (type !== "webgl" && type !== "webgl2")) return attrs;
  const base = attrs && typeof attrs === "object" ? (attrs as Record<string, unknown>) : {};
  return { ...base, antialias: false };
}

/** Rute adegan aksi: FPS tidak pernah dibatasi (bidikan/input harus responsif). */
export function isActionPath(path: string): boolean {
  return path.startsWith("/berburu") || path.startsWith("/airsoft");
}

export interface ActivityInput {
  now: number;
  lastInputAt: number;
  /** `irama.cepatSampai` game: momen penting (tarik ikan, dsb.) minta frame penuh. */
  urgentUntil: number;
  /** Kecepatan geser kamera mendatar (unit/dtk). */
  camSpeed: number;
}

/** Target FPS adegan santai. */
export function targetFps(cfg: GrafikConfig, a: ActivityInput, t: GrafikTuning = GRAFIK_TUNING): number {
  const sinceInput = a.now - a.lastInputAt;
  if (sinceInput < t.activeHoldMs || a.now < a.urgentUntil || a.camSpeed > t.camMovePerSec) return t.fpsActive;
  if (cfg.afk && sinceInput >= t.afkAfterMs) return t.fpsAfk;
  return t.fpsIdle;
}

/**
 * Gerbang frame tambahan di atas gerbang game. Toleransi setengah vsync agar 30 fps di layar
 * 60 Hz = tiap 2 frame, bukan tiap 3.
 */
export function createFrameGate() {
  let last = -Infinity;
  return {
    allow(now: number, fps: number, vsyncMs: number): boolean {
      const need = 1000 / Math.max(1, fps) - vsyncMs / 2;
      if (now - last < need) return false;
      last = now;
      return true;
    },
    reset(): void { last = -Infinity; }
  };
}

/** -1 = turunkan resolusi, 1 = naikkan, 0 = tetap. */
export type LoadStep = -1 | 0 | 1;

/**
 * Pemantau beban dari interval requestAnimationFrame. vsync diperkirakan dari kuartil bawah
 * interval; frame "jatuh" = interval jauh di atas vsync. Turun cepat, naik pelan (histeresis).
 */
export function createLoadMonitor(t: GrafikTuning = GRAFIK_TUNING) {
  let samples: Array<{ at: number; dt: number }> = [];
  let badSince: number | null = null;
  let goodSince: number | null = null;

  function reset(): void {
    samples = [];
    badSince = null;
    goodSince = null;
  }

  function vsync(): number {
    if (!samples.length) return 1000 / 60;
    const sorted = samples.map((s) => s.dt).sort((a, b) => a - b);
    return sorted[Math.floor((sorted.length - 1) / 4)] ?? 1000 / 60;
  }

  function dropRatio(): number {
    if (!samples.length) return 0;
    const limit = vsync() * t.dropFactor;
    return samples.filter((s) => s.dt > limit).length / samples.length;
  }

  return {
    /** Interval antar-rAF. Jeda panjang (tab tersembunyi, debugger) mengulang pengukuran. */
    sample(at: number, dt: number): void {
      if (!(dt > 0) || dt > 1000) {
        reset();
        return;
      }
      samples.push({ at, dt });
      const from = at - t.loadWindowMs;
      while ((samples[0]?.at ?? Infinity) < from) samples.shift();
    },
    decide(now: number): LoadStep {
      if (samples.length < t.loadMinSamples) return 0;
      const r = dropRatio();
      if (r >= t.dropHigh) {
        goodSince = null;
        badSince ??= now;
        if (now - badSince >= t.downAfterMs) {
          badSince = now;
          return -1;
        }
      } else if (r <= t.dropLow) {
        badSince = null;
        goodSince ??= now;
        if (now - goodSince >= t.upAfterMs) {
          goodSince = now;
          return 1;
        }
      } else {
        badSince = null;
        goodSince = null;
      }
      return 0;
    },
    vsync,
    dropRatio,
    reset
  };
}

/**
 * Batas beban global (pixel ratio) setelah satu langkah. `Infinity` = tanpa batas (ikut game).
 * `current` = pixel ratio tertinggi yang sedang dipakai, `maxWanted` = tertinggi yang diminta game.
 */
export function nextLoadCap(cap: number, step: LoadStep, current: number, maxWanted: number, t: GrafikTuning = GRAFIK_TUNING): number {
  if (step === -1) return Math.max(t.prMin, Math.min(cap, current) - t.prStep);
  if (step === 1 && Number.isFinite(cap)) {
    const up = cap + t.prStep;
    return up >= maxWanted ? Infinity : up;
  }
  return cap;
}

/**
 * Pekerjaan berat peta desa (bangun ulang saat data wilayah / model bangunan baru tiba) yang ditahan
 * selama kamera bergerak. Jalankan bila sudah ditahan `maxMs`, atau bila tidak ada jari/tombol yang
 * menahan peta dan kamera sudah diam `settleMs`.
 */
export function deferredWorkDue(
  now: number, lastMoveAt: number, since: number, pointerHeld: boolean, settleMs: number, maxMs: number
): boolean {
  if (now - since >= maxMs) return true;
  return !pointerHeld && now - lastMoveAt >= settleMs;
}

/** Pixel ratio efektif untuk satu renderer. Tidak pernah di bawah min(wanted, prMin). */
export function effectivePixelRatio(cfg: GrafikConfig, wanted: number, loadCap: number, t: GrafikTuning = GRAFIK_TUNING): number {
  if (cfg.mode === "asli") return wanted;
  let cap = Math.min(wanted, loadCap);
  if (cfg.mode === "ringan") cap = Math.min(cap, t.ringanCap);
  return Math.max(Math.min(wanted, t.prMin), cap);
}
