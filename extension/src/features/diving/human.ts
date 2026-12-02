// Pilihan target untuk rantai kerang dan pengaturan gerak Auto-Pilot Diving.

export interface HumanConfig {
  topWeights: number[];
  shallowMin: number;
  shallowMax: number;
  shallowAfterMin: number;
  shallowAfterMax: number;
  sessionIdleMs: number;
  arrivalDelay: [number, number];
  chainGap: [number, number];
  pauseEvery: [number, number];
  pauseLen: [number, number];
  pauseLook: number;
  lookRate: number;
  wanderAmp: number;
  turnRate: number;
}

/** Posisi pemain/kerang: x,z horizontal, d kedalaman. */
export interface DivePoint {
  x: number;
  z: number;
  d: number;
}

interface PickerSession {
  startedAt: number;
  lastAt: number;
  shallowLeft: number;
  nextShallowAfter: number;
  mainSince: number;
}

export interface MotionInput {
  now: number;
  desiredYaw: number;
  currentYaw?: number;
  calm: boolean;
  canPause: boolean;
  nearTarget: boolean;
  humanize?: boolean;
}

interface MotionState {
  yaw: number | null;
  last: number | null;
  humanize: boolean;
  nextPauseAt: number;
  pauseUntil: number;
  look: number;
  p1: number;
  p2: number;
  f1: number;
  f2: number;
}

type Rng = () => number;
type Opts = { rng?: Rng; cfg?: Partial<HumanConfig> };

const api = (function () {
  const CFG: HumanConfig = {
    topWeights: [0.6, 0.25, 0.15], // peluang memilih kerang terdekat ke-1, ke-2, ke-3
    shallowMin: 1,                 // jumlah kerang dangkal per sesi
    shallowMax: 2,
    shallowAfterMin: 0,            // jumlah kerang utama sebelum tiap kerang dangkal
    shallowAfterMax: 6,
    sessionIdleMs: 35 * 60 * 1000, // diam selama ini = sesi baru
    arrivalDelay: [400, 2200],     // jeda setelah tiba sebelum membuka kerang (ms)
    chainGap: [2500, 7000],        // jeda setelah membuka sampai menuju kerang berikut (ms)
    pauseEvery: [8000, 25000],     // jarak antar jeda di jalan (ms)
    pauseLen: [600, 2200],         // lama jeda di jalan (ms)
    pauseLook: 0.6,                // simpangan menoleh saat jeda (rad)
    lookRate: 1.2,                 // laju menoleh saat jeda (rad/detik)
    wanderAmp: 0.1,                // simpangan arah renang (rad)
    turnRate: 3.0                  // batas laju belok saat jalur tenang (rad/detik)
  };

  function wrapAngle(a: number): number {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function range(rng: Rng, a: number, b: number): number { return a + rng() * (b - a); }
  function int(rng: Rng, a: number, b: number): number { return a + Math.floor(rng() * (b - a + 1)); }
  // Condong ke nilai kecil: lebih sering cepat, sesekali lama (seperti manusia).
  function skewed(rng: Rng, [a, b]: [number, number]): number { return a + (b - a) * Math.pow(rng(), 1.6); }

  function dist3(player: DivePoint, k: DivePoint): number {
    return Math.hypot(k.x - player.x, k.z - player.z, k.d - player.d);
  }

  function createTargetPicker(opts?: Opts) {
    const o = opts || {};
    const rng = typeof o.rng === "function" ? o.rng : Math.random;
    const cfg: HumanConfig = { ...CFG, ...(o.cfg || {}) };

    let session: PickerSession | null = null;

    function newSession(now: number): PickerSession {
      return (session = {
        startedAt: now,
        lastAt: now,
        shallowLeft: int(rng, cfg.shallowMin, cfg.shallowMax),
        nextShallowAfter: int(rng, cfg.shallowAfterMin, cfg.shallowAfterMax),
        mainSince: 0
      });
    }

    function nearest<T extends DivePoint>(list: T[], player: DivePoint): T | null {
      let best: T | null = null, bestD = Infinity;
      for (const k of list) {
        const d = dist3(player, k);
        if (d < bestD) { bestD = d; best = k; }
      }
      return best;
    }

    /**
     * primary: kandidat utama (sudah disaring mode); shallow: kerang dangkal yang belum dibuka.
     * @returns kerang terpilih atau null bila kandidat utama habis.
     */
    function pickNext<T extends DivePoint>(inp: { primary?: T[]; shallow?: T[]; player: DivePoint; now?: number }): T | null {
      const now = typeof inp.now === "number" ? inp.now : Date.now();
      const primary = Array.isArray(inp.primary) ? inp.primary : [];
      const shallow = Array.isArray(inp.shallow) ? inp.shallow : [];
      const player = inp.player;

      const cur = !session || now - session.lastAt > cfg.sessionIdleMs ? newSession(now) : session;
      cur.lastAt = now;

      if (primary.length === 0) return null;

      if (cur.shallowLeft > 0 && shallow.length > 0 && cur.mainSince >= cur.nextShallowAfter) {
        cur.shallowLeft--;
        cur.mainSince = 0;
        cur.nextShallowAfter = int(rng, cfg.shallowAfterMin, cfg.shallowAfterMax);
        return nearest(shallow, player);
      }

      const sorted = primary.slice().sort((a, b) => dist3(player, a) - dist3(player, b));
      const n = Math.min(sorted.length, cfg.topWeights.length);
      let total = 0;
      for (let i = 0; i < n; i++) total += cfg.topWeights[i] ?? 0;
      let r = rng() * total;
      let idx = n - 1;
      for (let i = 0; i < n; i++) {
        r -= cfg.topWeights[i] ?? 0;
        if (r <= 0) { idx = i; break; }
      }
      cur.mainSince++;
      return sorted[idx] ?? null;
    }

    return {
      pickNext,
      resetSession() { session = null; },
      get session() { return session; }
    };
  }

  function createHuman(opts?: Opts) {
    const o = opts || {};
    const rng = typeof o.rng === "function" ? o.rng : Math.random;
    const cfg: HumanConfig = { ...CFG, ...(o.cfg || {}) };

    function arrivalDelayMs(): number { return Math.round(skewed(rng, cfg.arrivalDelay)); }
    function chainGapMs(): number { return Math.round(skewed(rng, cfg.chainGap)); }

    /**
     * Gerak renang yang tidak mekanis. Dipanggil tiap tick auto-pilot (~50 ms).
     * Alur per tick: bila `paused(now)`, panggil `hold(now)` lalu diam; selain itu panggil
     * `step()` dengan arah yang diinginkan navigator.
     */
    function createMotion() {
      const st: MotionState = {
        yaw: null, last: null, humanize: false,
        nextPauseAt: 0, pauseUntil: 0, look: 0,
        p1: rng() * 6.28, p2: rng() * 6.28, f1: range(rng, 1400, 2200), f2: range(rng, 3600, 5200)
      };

      function paused(now: number): boolean { return now < st.pauseUntil; }

      function turnToward(heading: number, target: number, maxTurn: number): number {
        const diff = wrapAngle(target - heading);
        return wrapAngle(heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
      }

      function tickSeconds(gap: number): number {
        return gap > 500 ? 0.05 : Math.min(0.25, gap / 1000);
      }

      function hold(now: number): number {
        // Tanpa tick sebelumnya celahnya dianggap besar (dt 0,05 d), arah awal 0.
        const dt = tickSeconds(now - (st.last ?? 0));
        st.last = now;
        const yaw = turnToward(st.yaw ?? 0, st.look, cfg.lookRate * dt);
        st.yaw = yaw;
        return yaw;
      }
      function step(inp: MotionInput): { yaw: number; startPause: boolean } {
        const { now, desiredYaw, humanize = true } = inp;
        const gap = st.last === null ? 50 : now - st.last;
        const currentYaw = typeof inp.currentYaw === "number" && Number.isFinite(inp.currentYaw) ? inp.currentYaw : (st.yaw ?? desiredYaw);
        if (!humanize || !st.humanize || gap > 500) st.pauseUntil = 0;
        if (humanize && (!st.humanize || gap > 500)) {
          st.nextPauseAt = now + skewed(rng, cfg.pauseEvery);
        }
        st.humanize = humanize;
        const dt = tickSeconds(gap);
        st.last = now;

        // Menghindar, memulihkan, atau dekat batu: arah persis dari navigator, tanpa batas belok.
        if (!inp.calm) {
          st.yaw = desiredYaw;
          return { yaw: desiredYaw, startPause: false };
        }

        if (humanize && inp.canPause && !inp.nearTarget && now >= st.nextPauseAt) {
          st.pauseUntil = now + skewed(rng, cfg.pauseLen);
          st.yaw = currentYaw;
          st.look = wrapAngle(currentYaw + range(rng, -cfg.pauseLook, cfg.pauseLook));
          st.nextPauseAt = st.pauseUntil + skewed(rng, cfg.pauseEvery);
          return { yaw: currentYaw, startPause: true };
        }

        const wander = !humanize || inp.nearTarget ? 0 : cfg.wanderAmp * (
          0.6 * Math.sin(now / st.f1 + st.p1) + 0.4 * Math.sin(now / st.f2 + st.p2)
        );
        const yaw = turnToward(currentYaw, desiredYaw + wander, cfg.turnRate * dt);
        st.yaw = yaw;
        return { yaw, startPause: false };
      }

      return { step, hold, paused, get state() { return st; } };
    }

    return { arrivalDelayMs, chainGapMs, createMotion };
  }

  return { CFG, createTargetPicker, createHuman, wrapAngle };
})();

export default api;
