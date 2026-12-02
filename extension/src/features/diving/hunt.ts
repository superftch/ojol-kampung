// KampungSebelah - Diving Fish Hunting Planner & State Machine (v1.0.0)
// Modul murni (tanpa DOM) untuk memilih target ikan/udang/kepiting dan mengatur aksi tangkap.
//
// Bukti dari bundle game (3ij3dydvbaopj.js & 3pwd8lt3k17oq.js, 2 Desember 2026):
//   - Batas harian: per_hari = 12, tas_maks = 12, jeda_detik = 5.
//   - Dua cara tangkap:
//     1. "tombak" (ikan air: selar, baronang, kakap, kerapu, barakuda):
//        jangkauan 7 m, isi ulang 2.5 dtk, tombol [data-testid="diving-tombak"] & [data-testid="diving-tembak"].
//     2. "tangan" (udang di batu, kepiting di pasir):
//        jangkauan 2.2 m, lama tangkap 1.2 dtk, tombol [data-testid="diving-tangkap-tangan"].
//   - Ikan kabur jika penyelam mendekat > 1.6 m/dtk dalam jarak 5 m (air) / 2.6 m (batu/pasir).

/** Titik dunia game; kedalaman dari `d`, `kedalaman`, atau `-y`. Field hilang dianggap 0. */
export interface HuntPoint {
  x?: number;
  y?: number;
  z?: number;
  d?: number;
  kedalaman?: number;
}

/** Ikan/udang/kepiting dari extractFishList atau entri mentah sc.tangkapan.ekor. */
export interface Fish extends HuntPoint {
  i?: unknown;
  jenis?: string;
  nama?: string;
  cara?: string;
  jualMilli?: number;
  jual_milli?: number;
  sudah?: boolean;
  diambil?: boolean;
  j?: { cara?: string; id?: string };
}

export interface HuntQuota {
  perHari?: number;
  hariIni?: number;
  tasMaks?: number;
  tasCount?: number;
}

export interface FishSpawnSummary {
  jenis: string;
  nama: string;
  cara: string;
  jualMilli: number;
  total: number;
  sisa: number;
}

export interface SkipList {
  readonly ids: Set<unknown>;
  add(id: unknown, now: number, ttlMs?: number): void;
  prune(now: number): void;
  clear(): void;
}

export interface HuntSettings<M extends string = string> { enabled: boolean; mode: M; force: boolean }

export interface PickFishOptions {
  mode?: string;
  fishes?: unknown;
  caughtSet?: Set<unknown>;
  skippedSet?: Set<unknown>;
  playerPos?: HuntPoint;
  quota?: HuntQuota;
  nextShell?: HuntPoint | null;
  remainingShells?: HuntPoint[] | null;
  radiusM?: number;
  currentTargetId?: unknown;
  /**
   * Jarak tempuh ke ikan (mis. panjang jalur A* yang memutari batu). Default: garis lurus 3D.
   * Nilai tak hingga/NaN berarti ikan tidak terjangkau dan dilewati.
   */
  distanceFn?: ((fish: Fish) => number) | null;
}

export interface FishActionEnv {
  cara?: string;
  dist3D?: number;
  now?: number;
  lastCatchAt?: number;
  tombakEquipped?: boolean;
  tombakSiap?: number;
  bidikanMatch?: boolean;
  shootReady?: boolean;
  tanganDekatMatch?: boolean;
  busy?: boolean;
  handReady?: boolean;
}

export type FishAction = { type: "swim" | "equip_tombak" | "aim_wait" | "shoot" | "wait" | "catch_hand" };

export interface HuntEstimateOptions {
  fishes?: unknown;
  skippedSet?: Set<unknown>;
  playerPos?: HuntPoint;
  quota?: HuntQuota;
  swimSpeedMult?: unknown;
}

export interface AntiRugiOptions extends HuntEstimateOptions {
  enabled?: boolean;
  hasPearlInSession?: boolean;
  remainingOxygenSec?: unknown;
  safetyBufferSec?: number;
  minExitReserveSec?: number;
}

interface HuntStop {
  fish: Fish;
  segSec: number;
  price: number;
}

interface Candidate {
  fish: Fish;
  dist: number;
  price: number;
}

const isFish = (f: unknown): f is Fish => !!f && typeof f === "object";
const fishList = (fishes: unknown): Fish[] => (Array.isArray(fishes) ? fishes.filter(isFish) : []);
const num = (v: unknown, fallback: number): number => (typeof v === "number" ? v : fallback);

const api = (function () {
  const CFG = {
    perHari: 12,
    tasMaks: 12,
    jedaMs: 5400,           // jeda minimal antar tangkapan (server 5 dtk + margin 0.4 dtk)
    tombakJangkauM: 7.0,
    tombakShootDist: 6.2,   // tembak dari ~6 m agar ada margin & tidak memicu kabur_m (5 m)
    tanganJangkauM: 2.2,
    tanganArriveDist: 1.85, // jarak aman mendekat untuk tangkap tangan
    routeNearRadiusM: 28.0, // radius kedekatan ikan terhadap rute kerang (mode "near_route")
    shellPriorityDist: 14.0,// jika kerang target dalam jarak ini (atau lebih dekat dari ikan), kerang didahulukan
    targetTimeoutMs: 25000, // batas waktu mengejar 1 ikan sebelum dilewati
    skipTtlMs: 60000,       // ikan yang dilewati (timeout/nyangkut) dicoba lagi setelah ini
    unreachableSkipTtlMs: 30000, // ikan tanpa jalur A*: coba lagi lebih cepat karena posisi berubah
    reselectEveryMs: 500    // jeda minimal evaluasi ulang target ikan yang lebih efisien
  };

  /**
   * Daftar ikan yang sedang dilewati, dengan waktu kedaluwarsa per ikan. `ids` adalah Set hidup
   * yang bisa langsung dipakai sebagai `skippedSet`; panggil `prune(now)` sebelum memakainya.
   */
  function createSkipList(): SkipList {
    const until = new Map<unknown, number>();
    const ids = new Set<unknown>();
    return {
      ids,
      add(id, now, ttlMs = CFG.skipTtlMs) {
        until.set(id, now + ttlMs);
        ids.add(id);
      },
      prune(now) {
        for (const [id, t] of until) {
          if (now >= t) {
            until.delete(id);
            ids.delete(id);
          }
        }
      },
      clear() {
        until.clear();
        ids.clear();
      }
    };
  }

  /**
   * Setelan berburu yang berlaku. Anti-rugi aktif memaksa buru semua ikan tanpa mengubah setelan
   * pengguna, jadi setelan asli kembali berlaku begitu anti-rugi selesai.
   */
  function effectiveHuntSettings<M extends string>(user: HuntSettings<M>, antiRugiActive: boolean): HuntSettings<M | "all"> {
    if (antiRugiActive) return { enabled: true, mode: "all", force: true };
    return { enabled: user.enabled, mode: user.mode, force: user.force };
  }

  // Harga jual resmi dari rules game (3pwd8lt3k17oq.js, 2 Des 2026)
  const FISH_PRICE_MILLI: Record<string, number> = {
    barakuda: 2500,
    kerapu: 1400,
    udang: 1400,
    kakap: 800,
    baronang: 800,
    kepiting: 800,
    selar: 400
  };

  function getFishPriceMilli(fish: Fish | null | undefined): number {
    if (!fish) return 0;
    if (typeof fish.jualMilli === "number") return fish.jualMilli;
    if (typeof fish.jual_milli === "number") return fish.jual_milli;
    return (fish.jenis && Object.hasOwn(FISH_PRICE_MILLI, fish.jenis) ? FISH_PRICE_MILLI[fish.jenis] : 0) || 0;
  }

  /**
   * Ringkasan total ikan spawn per jenis (diurutkan dari harga termahal).
   */
  function summarizeFishSpawns(fishes: unknown): FishSpawnSummary[] {
    const byId = new Map<string, FishSpawnSummary>();
    for (const f of fishList(fishes)) {
      if (!f.jenis) continue;
      let entry = byId.get(f.jenis);
      if (!entry) {
        entry = {
          jenis: f.jenis,
          nama: f.nama || f.jenis,
          cara: f.cara || "tombak",
          jualMilli: getFishPriceMilli(f),
          total: 0,
          sisa: 0
        };
        byId.set(f.jenis, entry);
      }
      entry.total++;
      if (!f.sudah) entry.sisa++;
    }
    return Array.from(byId.values()).sort((a, b) => (b.jualMilli - a.jualMilli) || (b.sisa - a.sisa));
  }

  /**
   * Jika kerang dekat (<= shellPriorityDist) atau kerang lebih dekat daripada ikan,
   * prioritaskan membuka kerang terlebih dahulu baru berburu ikan.
   */
  function shouldPrioritizeShellFirst(opts?: { distToShell?: unknown; distToFish?: unknown } | null): boolean {
    const o = opts || {};
    const distToShell = typeof o.distToShell === "number" ? o.distToShell : Infinity;
    const distToFish = typeof o.distToFish === "number" ? o.distToFish : Infinity;
    if (!isFinite(distToShell)) return false;
    if (distToShell <= CFG.shellPriorityDist) return true;
    if (isFinite(distToFish) && distToShell <= distToFish) return true;
    return false;
  }

  function getDepth(p: HuntPoint | null | undefined): number {
    if (!p) return 0;
    if (typeof p.d === "number") return p.d;
    if (typeof p.kedalaman === "number") return p.kedalaman;
    if (typeof p.y === "number") return Math.max(0, -p.y);
    return 0;
  }

  function dist3D(a: HuntPoint, b: HuntPoint): number {
    return Math.hypot(
      (a.x || 0) - (b.x || 0),
      getDepth(a) - getDepth(b),
      (a.z || 0) - (b.z || 0)
    );
  }

  /**
   * Jarak 3D terpendek dari titik p ke segmen garis a -> b.
   */
  function distPointToSegment3D(p: HuntPoint, a: HuntPoint, b: HuntPoint): number {
    const ax = a.x || 0, ay = getDepth(a), az = a.z || 0;
    const bx = b.x || 0, by = getDepth(b), bz = b.z || 0;
    const px = p.x || 0, py = getDepth(p), pz = p.z || 0;

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    if (lenSq <= 1e-6) return Math.hypot(px - ax, py - ay, pz - az);

    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq));
    const cx = ax + t * abx, cy = ay + t * aby, cz = az + t * abz;
    return Math.hypot(px - cx, py - cy, pz - cz);
  }

  /**
   * Cek apakah ikan berada di dekat rute pengambilan kerang saat ini.
   */
  function isFishNearRoute(fish: HuntPoint, playerPos: HuntPoint | null | undefined, nextShell: HuntPoint | null | undefined,
    remainingShells: HuntPoint[] | null | undefined, radiusM?: number): boolean {
    const r = typeof radiusM === "number" ? radiusM : CFG.routeNearRadiusM;
    if (playerPos && nextShell) {
      if (distPointToSegment3D(fish, playerPos, nextShell) <= r) return true;
    } else if (playerPos) {
      if (dist3D(fish, playerPos) <= r) return true;
    }

    if (Array.isArray(remainingShells) && remainingShells.length > 0) {
      for (let i = 0; i < remainingShells.length; i++) {
        const shell = remainingShells[i];
        if (!shell) continue;
        if (dist3D(fish, shell) <= r) return true;
        const next = remainingShells[i + 1];
        if (next && distPointToSegment3D(fish, shell, next) <= r) return true;
      }
    }
    return false;
  }

  /**
   * Pilih target ikan berikutnya sesuai mode ("near_route" | "all").
   * Keduanya selalu memilih kandidat terdekat dari posisi pemain (jarak dari `distanceFn` bila ada).
   */
  function pickNextFish(opts?: PickFishOptions | null): Fish | null {
    const o = opts || {};
    const mode = o.mode === "all" ? "all" : "near_route";
    const caughtSet = o.caughtSet || new Set();
    const skippedSet = o.skippedSet || new Set();
    const playerPos = o.playerPos || { x: 0, z: -26, d: 1 };
    const quota = o.quota || {};

    const perHari = num(quota.perHari, CFG.perHari);
    const hariIni = num(quota.hariIni, 0);
    const tasMaks = num(quota.tasMaks, CFG.tasMaks);
    const tasCount = num(quota.tasCount, 0);

    if (hariIni >= perHari || tasCount >= tasMaks) return null;

    const candidates: Candidate[] = [];
    for (const f of fishList(o.fishes)) {
      if (f.sudah || caughtSet.has(f.i) || skippedSet.has(f.i)) continue;
      if (mode === "near_route") {
        if (!isFishNearRoute(f, playerPos, o.nextShell, o.remainingShells, o.radiusM)) continue;
      }
      const dist = o.distanceFn ? o.distanceFn(f) : dist3D(playerPos, f);
      if (!Number.isFinite(dist)) continue;
      candidates.push({
        fish: f,
        dist,
        price: getFishPriceMilli(f)
      });
    }

    // Prioritaskan ikan/udang/kepiting termahal dulu untuk memaksimalkan nilai tas (12 slot),
    // lalu pilih yang paling dekat sebagai tie-breaker.
    candidates.sort((a, b) => (b.price - a.price) || (a.dist - b.dist));

    const best = candidates[0];
    if (!best) return null;
    if (o.currentTargetId != null) {
      const current = candidates.find((c) => c.fish.i === o.currentTargetId);
      if (current && best.fish.i !== current.fish.i) {
        const sameOrBetterMuchCloser =
          best.price >= current.price &&
          best.dist <= current.dist * 0.5 &&
          (current.dist - best.dist) >= 10;
        const higherValueCloser =
          best.price > current.price &&
          best.dist <= current.dist * 0.65 &&
          (current.dist - best.dist) >= 8;
        if (!sameOrBetterMuchCloser && !higherValueCloser) {
          return current.fish;
        }
      } else if (current) {
        return current.fish;
      }
    }
    return best.fish;
  }

  /**
   * Hitung sudut yaw & pitch kamera persis seperti bidikKe() di game.
   */
  function computeAimAngles(camPos: { x: number; y: number; z: number }, fishPos: { x: number; y: number; z: number }) {
    const dx = fishPos.x - camPos.x;
    const dy = fishPos.y - camPos.y;
    const dz = fishPos.z - camPos.z;
    const r = Math.hypot(dx, dy, dz);
    if (r < 1e-6) return { yaw: 0, pitch: 0 };
    return {
      yaw: Math.atan2(dx, dz),
      pitch: Math.asin(Math.max(-1, Math.min(1, dy / r)))
    };
  }

  /**
   * Tentukan aksi pada tick saat sedang mengejar/menangkap ikan.
   */
  function decideFishAction(env?: FishActionEnv | null): FishAction {
    const e = env || {};
    const cara = e.cara === "tangan" ? "tangan" : "tombak";
    const dist = typeof e.dist3D === "number" ? e.dist3D : Infinity;
    const now = typeof e.now === "number" ? e.now : 0;
    const lastCatchAt = typeof e.lastCatchAt === "number" ? e.lastCatchAt : 0;
    const cooldownOk = now - lastCatchAt >= CFG.jedaMs;

    if (cara === "tombak") {
      if (dist > CFG.tombakShootDist) {
        return { type: "swim" };
      }
      if (!e.tombakEquipped) {
        return { type: "equip_tombak" };
      }
      if (!cooldownOk || (typeof e.tombakSiap === "number" && e.tombakSiap < 1)) {
        return { type: "aim_wait" };
      }
      if (e.bidikanMatch && e.shootReady) {
        return { type: "shoot" };
      }
      return { type: "aim_wait" };
    }

    // cara === "tangan" (udang karang / kepiting rajungan)
    if (dist > CFG.tanganArriveDist && !e.tanganDekatMatch) {
      return { type: "swim" };
    }
    if (e.busy || !cooldownOk) {
      return { type: "wait" };
    }
    if (e.handReady) {
      return { type: "catch_hand" };
    }
    return { type: "wait" };
  }

  /**
   * Filter ikan/udang/kepiting untuk overlay ESP 2D dan Chams 3D.
   * Mendukung bentuk objek hasil extractFishList maupun entri mentah sc.tangkapan.ekor.
   */
  function matchesFishWallhackFilter(fish: Fish | null | undefined, filterMode?: string): boolean {
    if (!fish || fish.sudah || fish.diambil) return false;
    const mode = filterMode || "all";
    if (mode === "all") return true;
    const cara = fish.cara || (fish.j && fish.j.cara) || "";
    const jenis = fish.jenis || (fish.j && fish.j.id) || "";
    if (mode === "tombak") return cara === "tombak";
    if (mode === "tangan") return cara === "tangan";
    if (mode === "mahal") {
      return getFishPriceMilli({
        jenis,
        jualMilli: fish.jualMilli,
        jual_milli: fish.jual_milli
      }) >= 1400;
    }
    return true;
  }

  function parseOxygenSeconds(text: unknown): number | null {
    if (typeof text !== "string") return null;
    const m = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    if (m[3] != null) {
      return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    }
    return Number(m[1]) * 60 + Number(m[2]);
  }

  /**
   * Estimasi total waktu (detik) untuk memburu ikan-ikan termahal yang tersisa
   * sesuai kuota harian & slot tas, agar tidak overtime.
   */
  function estimateFishHuntTimeSeconds(opts?: HuntEstimateOptions | null) {
    const o = opts || {};
    const skippedSet = o.skippedSet || new Set();
    const playerPos = o.playerPos || { x: 0, z: -26, d: 1 };
    const quota = o.quota || {};
    const swimSpeedMult = Math.max(0.5, Number(o.swimSpeedMult) || 1);

    const perHari = num(quota.perHari, CFG.perHari);
    const hariIni = num(quota.hariIni, 0);
    const tasMaks = num(quota.tasMaks, CFG.tasMaks);
    const tasCount = num(quota.tasCount, 0);
    const slotsLeft = Math.max(0, Math.min(perHari - hariIni, tasMaks - tasCount));

    if (slotsLeft === 0) {
      return { neededSeconds: 0, targetCount: 0, estimatedValueMilli: 0, selectedFishes: [] as HuntStop[] };
    }

    const candidates: Candidate[] = [];
    for (const f of fishList(o.fishes)) {
      if (f.sudah || skippedSet.has(f.i)) continue;
      candidates.push({
        fish: f,
        price: getFishPriceMilli(f),
        dist: dist3D(playerPos, f)
      });
    }
    if (candidates.length === 0) {
      return { neededSeconds: 0, targetCount: 0, estimatedValueMilli: 0, selectedFishes: [] as HuntStop[] };
    }

    candidates.sort((a, b) => (b.price - a.price) || (a.dist - b.dist));
    const chosen = candidates.slice(0, slotsLeft);

    let cur: HuntPoint = { x: playerPos.x || 0, y: playerPos.y, z: playerPos.z || 0, d: playerPos.d || 1 };
    let totalSec = 0;
    let totalVal = 0;
    const selectedFishes: HuntStop[] = [];

    for (const { fish: f, price } of chosen) {
      const segDist = dist3D(cur, f);
      const avgD = ((typeof cur.d === "number" ? cur.d : Math.abs(cur.y || 1)) +
        (typeof f.d === "number" ? f.d : Math.abs(f.y || 1))) * 0.5;
      const depthFactor = 1 - (1 - 0.55) * Math.min(1, avgD / 60);
      const speed = 3.4 * depthFactor * swimSpeedMult;
      const segSec = (segDist / Math.max(0.5, speed)) + 5.8; // 5.1s jeda + ~0.7s bidik/tangkap
      totalSec += segSec;
      totalVal += price;
      selectedFishes.push({ fish: f, segSec, price });
      cur = f;
    }

    return {
      neededSeconds: Math.round(totalSec),
      targetCount: selectedFishes.length,
      estimatedValueMilli: totalVal,
      selectedFishes
    };
  }

  /**
   * Evaluasi Mode Anti Rugi: paksa berburu ikan mahal jika belum dapat mutiara
   * dan sisa waktu oksigen <= estimasi waktu buru + buffer aman, serta saring target
   * agar tidak overtime.
   */
  function evaluateAntiRugi(opts?: AntiRugiOptions | null) {
    const o = opts || {};
    if (!o.enabled) return { trigger: false, reason: "disabled" };
    if (o.hasPearlInSession) return { trigger: false, reason: "has_pearl" };
    const rem = Number(o.remainingOxygenSec);
    if (!Number.isFinite(rem) || rem <= 0) return { trigger: false, reason: "no_timer" };

    const safetyBufferSec = typeof o.safetyBufferSec === "number" ? o.safetyBufferSec : 25;
    const minExitReserveSec = typeof o.minExitReserveSec === "number" ? o.minExitReserveSec : 12;
    const est = estimateFishHuntTimeSeconds(o);
    if (est.targetCount === 0) return { trigger: false, reason: "no_fish_or_quota", neededSeconds: 0 };

    if (rem > est.neededSeconds + safetyBufferSec) {
      return {
        trigger: false,
        reason: "time_plenty",
        neededSeconds: est.neededSeconds,
        remainingOxygenSec: rem,
        targetCount: est.targetCount
      };
    }

    // Filter subset ikan yang masih sempat ditangkap sebelum oksigen habis (hindari overtime)
    const budget = Math.max(0, rem - minExitReserveSec);
    let used = 0;
    const affordableIds: unknown[] = [];
    for (const item of est.selectedFishes) {
      if (used + item.segSec <= budget) {
        used += item.segSec;
        affordableIds.push(item.fish.i);
      }
    }

    return {
      trigger: true,
      reason: "anti_rugi_active",
      neededSeconds: est.neededSeconds,
      remainingOxygenSec: rem,
      targetCount: est.targetCount,
      estimatedValueMilli: est.estimatedValueMilli,
      affordableIds
    };
  }

  return {
    CFG,
    FISH_PRICE_MILLI,
    getFishPriceMilli,
    summarizeFishSpawns,
    matchesFishWallhackFilter,
    shouldPrioritizeShellFirst,
    dist3D,
    distPointToSegment3D,
    isFishNearRoute,
    pickNextFish,
    computeAimAngles,
    decideFishAction,
    parseOxygenSeconds,
    estimateFishHuntTimeSeconds,
    evaluateAntiRugi,
    createSkipList,
    effectiveHuntSettings
  };
})();

export default api;
