// KampungSebelah - Diving Shell Opener (v1.0.0)
// Mesin status murni (tanpa DOM) untuk membuka kerang dengan benar dan memastikan hasilnya.
//
// Bukti dari bundle game (1j_v3n6k6p7js.js dan konfigurasi diving, 24-25 Nov 2026):
//   - Tombol "Buka kerang" hanya ada bila kerangDekat() != null, yaitu jarak game ke kerang
//     < jangkau_m (3.2) dengan titik kerang = (x, kerang.y + 0.3, z).
//   - Klik tombol: animasi buka_detik (3 s) lalu POST /api/diving {aksi:"kerang"}. Animasi
//     batal bila pemain menjauh lebih dari jangkau_m + 1.6.
//   - Server menolak buka bila terlalu cepat setelah kerang sebelumnya; game lalu menandai
//     hasil "gagal" dan kerang tetap belum dibuka.
//   - bukaKerang() dipanggil langsung hanya memutar animasi, tanpa POST. Itu bukan membuka.
// Karena itu "tiba" harus diukur dengan rumus jarak game, dan "terbuka" hanya sah bila
// kerang.dibuka benar-benar menjadi true.

export interface OpenerConfig {
  jangkau: number;
  arriveDist: number;
  inRangeDist: number;
  buttonWaitMs: number;
  openTimeoutMs: number;
  failGraceMs: number;
  noBusyMs: number;
  maxAttempts: number;
  maxReapproach: number;
  retryDelay: [number, number];
  settle: [number, number];
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Kondisi tiap tick dari game-bridge (dibaca dari engine dan tombol buka). */
export interface OpenerEnv {
  opened?: boolean;
  busy?: boolean;
  dist: number;
  targetInRange?: boolean;
  buttonReady?: boolean;
}

export type OpenerAction =
  | { type: "wait"; reason: string }
  | { type: "click"; attempt: number }
  | { type: "reapproach"; reason: string }
  | { type: "success"; attempts: number }
  | { type: "fail"; reason: string; detail: string };

interface OpenerState {
  index: number;
  state: "settle" | "backoff" | "ready" | "opening";
  enteredAt: number;
  settleUntil: number;
  attempts: number;
  reapproach: number;
  clickedAt: number;
  sawBusy: boolean;
  notBusySince: number;
  done: boolean;
}

const api = (function () {
  const CFG: OpenerConfig = {
    jangkau: 3.2,            // jangkau_m game
    arriveDist: 2.7,         // jarak game yang dianggap tiba (margin 0.5 m dari jangkau)
    inRangeDist: 3.05,       // masih boleh klik bila jarak game di bawah ini
    buttonWaitMs: 2500,      // tunggu tombol muncul setelah tiba
    openTimeoutMs: 12000,    // dari klik sampai kerang.dibuka (3 s animasi + POST)
    failGraceMs: 800,        // tombol tidak sibuk lagi tapi belum terbuka: gagal setelah ini
    noBusyMs: 2000,          // klik tidak membuat tombol sibuk: dianggap diabaikan
    maxAttempts: 3,
    maxReapproach: 6,
    retryDelay: [3500, 6500], // tunggu sebelum klik ulang (server menolak bila terlalu cepat)
    settle: [400, 2200]       // jeda setelah tiba sebelum klik (ms)
  };

  function range(rng: () => number, [a, b]: [number, number]): number { return a + (b - a) * Math.pow(rng(), 1.6); }

  /** Jarak 3D persis seperti kerangDekat() di game. */
  function gameDistance(p: Point3, k: { x: number; z: number }, item: { y: number }): number {
    return Math.hypot(k.x - p.x, item.y + 0.3 - p.y, k.z - p.z);
  }

  /**
   * Target untuk navigator agar jarak 3D-nya sama dengan jarak game.
   * Navigator memakai titik y = -(d + 0.35); game memakai item.y + 0.3.
   */
  function toNavTarget<T extends object>(target: T, item: { y?: unknown } | null | undefined): T | (T & { d: number }) {
    if (!item || typeof item.y !== "number") return target;
    return { ...target, d: -item.y - 0.65 };
  }

  function createApproachWatchdog() {
    let best = Infinity;
    let elapsed = 0;
    let lastTick: number | null = null;

    function pause() {
      lastTick = null;
    }

    function step(now: number, distance: number): boolean {
      if (distance > 8) {
        pause();
        return false;
      }
      if (distance <= best - 0.5) {
        best = distance;
        elapsed = 0;
      } else if (lastTick !== null && now - lastTick <= 500) {
        elapsed += now - lastTick;
      }
      lastTick = now;
      return elapsed >= 18000;
    }

    return { step, pause };
  }

  function createOpener(opts?: { rng?: () => number; cfg?: Partial<OpenerConfig> }) {
    const o = opts || {};
    const rng = typeof o.rng === "function" ? o.rng : Math.random;
    const cfg: OpenerConfig = { ...CFG, ...(o.cfg || {}) };
    let s: OpenerState | null = null;

    function begin(now: number, index: number, minReadyAt?: number): void {
      const baseSettle = now + range(rng, cfg.settle);
      s = {
        index, state: "settle", enteredAt: now,
        settleUntil: typeof minReadyAt === "number" ? Math.max(baseSettle, minReadyAt) : baseSettle,
        attempts: 0, reapproach: 0,
        clickedAt: 0, sawBusy: false, notBusySince: 0,
        done: false
      };
    }

    function reapproach(st: OpenerState, now: number, reason: string): OpenerAction {
      s = st;
      st.reapproach++;
      if (st.reapproach > cfg.maxReapproach) return fail(st, "unreachable", reason);
      st.state = "settle";
      st.enteredAt = now;
      st.settleUntil = now + range(rng, cfg.settle);
      return { type: "reapproach", reason };
    }

    function fail(st: OpenerState, reason: string, detail: string): OpenerAction {
      st.done = true;
      return { type: "fail", reason, detail };
    }

    function attemptFailed(st: OpenerState, now: number, why: string): OpenerAction {
      if (st.attempts >= cfg.maxAttempts) return fail(st, "open_failed", why);
      st.state = "backoff";
      st.enteredAt = now;
      st.settleUntil = now + range(rng, cfg.retryDelay) * st.attempts;
      return { type: "wait", reason: "backoff:" + why };
    }

    /**
     * Dipanggil tiap tick (~50 ms) selama fase buka.
     * targetInRange berarti game sendiri memilih kerang target untuk tombol buka.
     * Hasil: { type: "wait" | "click" | "reapproach" | "success" | "fail", reason? }
     */
    function tick(now: number, env: OpenerEnv): OpenerAction {
      if (!s) throw new Error("begin() belum dipanggil");
      const st = s;
      if (st.done) return { type: "wait", reason: "done" };

      // Sah hanya bila game sendiri menandai kerang terbuka.
      if (env.opened) {
        st.done = true;
        return { type: "success", attempts: st.attempts };
      }

      if (st.state === "opening") {
        if (env.busy) { st.sawBusy = true; st.notBusySince = 0; }
        else if (!st.notBusySince) st.notBusySince = now;
        if (now - st.clickedAt > cfg.openTimeoutMs) return attemptFailed(st, now, "timeout");
        if (!st.sawBusy && now - st.clickedAt > cfg.noBusyMs) return attemptFailed(st, now, "click_ignored");
        if (st.sawBusy && st.notBusySince && now - st.notBusySince > cfg.failGraceMs) {
          return attemptFailed(st, now, "rejected");
        }
        return { type: "wait", reason: "opening" };
      }

      if (env.dist > cfg.inRangeDist && !env.targetInRange) return reapproach(st, now, "out_of_range");

      if (st.state === "settle" || st.state === "backoff") {
        if (now < st.settleUntil) return { type: "wait", reason: st.state };
        st.state = "ready";
        st.enteredAt = now;
      }

      if (st.state === "ready") {
        if (!env.buttonReady) {
          if (now - st.enteredAt > cfg.buttonWaitMs) return reapproach(st, now, "no_button");
          return { type: "wait", reason: "button" };
        }
        st.state = "opening";
        st.attempts++;
        st.clickedAt = now;
        st.sawBusy = false;
        st.notBusySince = 0;
        return { type: "click", attempt: st.attempts };
      }

      return { type: "wait", reason: st.state };
    }

    // Dipanggil saat pemain tiba lagi setelah aksi "reapproach". Hitungan percobaan dan
    // pendekatan ulang dipertahankan, supaya kerang yang tidak bisa dibuka tetap berakhir.
    function resume(now: number): void {
      if (!s || s.done) return;
      s.state = "settle";
      s.enteredAt = now;
      s.settleUntil = now + range(rng, cfg.settle);
    }

    return {
      begin, tick, resume,
      get state() { return s; }
    };
  }

  return { CFG, createApproachWatchdog, createOpener, gameDistance, toNavTarget };
})();

export default api;
