// Titik temu jemput lobby mancing ("bertemu di tengah"): Host dan tamu sama-sama berlayar ke satu
// titik di garis lurus di antara keduanya, dibagi sesuai kecepatan jelajah masing-masing, sehingga
// keduanya tiba bersamaan dan waktu tempuhnya minimum (d / (vHost + vTamu)).
// Logika murni tanpa DOM/chrome: dipakai content.ts (Host menghitung, tamu mengikuti `meet` dari lobby).

export interface Point {
  x: number;
  z: number;
}

/** Mode titik temu aktif sejak tamu pertama (tamu yang memakai kursi lobby: ACC / di kapal / penumpang). */
export const MEET_MIN_GUESTS = 1;
/** Titik temu baru hanya dipakai bila bergeser lebih dari ini (cegah target goyang tiap tick). */
export const MEET_HYSTERESIS_M = 25;
/** Sudah sedekat ini: Host langsung menuju posisi tamu saja. */
export const MEET_DIRECT_M = 60;

/**
 * Pelacak kecepatan jelajah kapal sendiri dari `laju` realtime: puncak |laju| yang meluruh pelan
 * hanya selama kapal bergerak (saat diam nilai lama tetap diingat). null = belum pernah melaju.
 */
export function createSpeedTracker(opts: { minMoving?: number; decayPerSec?: number } = {}) {
  const minMoving = opts.minMoving ?? 0.3;
  const decayPerSec = opts.decayPerSec ?? 0.02;
  let peak = 0;
  let lastMs = 0;
  return {
    sample(laju: unknown, nowMs: number): void {
      const v = typeof laju === "number" && Number.isFinite(laju) ? Math.abs(laju) : 0;
      const dt = lastMs ? Math.max(0, (nowMs - lastMs) / 1000) : 0;
      lastMs = nowMs;
      if (v < minMoving) return;
      peak = v >= peak ? v : Math.max(v, peak * Math.exp(-decayPerSec * dt));
    },
    value(): number | null {
      return peak >= minMoving ? peak : null;
    }
  };
}

const validSpeed = (v: number | null | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

/**
 * Pecahan jarak (dari Host) tempat keduanya bertemu bila berangkat bersamaan: vH / (vH + vG).
 * Kecepatan yang tidak diketahui dianggap sama dengan pihak lain (0.5 bila keduanya tidak diketahui).
 */
export function meetFraction(hostSpeed: number | null | undefined, guestSpeed: number | null | undefined): number {
  const vh = validSpeed(hostSpeed);
  const vg = validSpeed(guestSpeed);
  if (vh === null && vg === null) return 0.5;
  const h = vh ?? (vg as number);
  const g = vg ?? (vh as number);
  return h / (h + g);
}

export interface MeetGuest {
  name: string;
  pos: Point | null;
  speed: number | null;
}

export interface MeetPlan extends Point {
  name: string;
  /** Perkiraan detik sampai bertemu (null bila kecepatan belum diketahui). */
  etaSec: number | null;
  /** true: titik di tengah; false: tamu sudah dekat, Host langsung ke posisinya. */
  midway: boolean;
}

/**
 * Pilih tamu tertunda yang paling cepat bisa ditemui dan hitung titik temunya.
 * null bila mode titik temu belum berlaku (< MEET_MIN_GUESTS tamu) atau tidak ada posisi tamu.
 */
export function planRendezvous(input: {
  host: Point;
  hostSpeed: number | null;
  pending: MeetGuest[];
  seatedGuests: number;
  clamp?: (p: Point) => Point;
  minGuests?: number;
}): MeetPlan | null {
  if (input.seatedGuests < (input.minGuests ?? MEET_MIN_GUESTS)) return null;
  const vh = validSpeed(input.hostSpeed);
  let best: { cost: number; plan: MeetPlan } | null = null;
  for (const g of input.pending) {
    if (!g.pos || !Number.isFinite(g.pos.x) || !Number.isFinite(g.pos.z)) continue;
    const dx = g.pos.x - input.host.x;
    const dz = g.pos.z - input.host.z;
    const d = Math.hypot(dx, dz);
    const vg = validSpeed(g.speed);
    const sum = (vh ?? vg ?? 0) + (vg ?? vh ?? 0);
    const etaSec = sum > 0 ? d / sum : null;
    // Tanpa kecepatan sama sekali, urutkan berdasarkan jarak (setara waktu dengan kecepatan sama)
    const cost = etaSec ?? d;
    if (best && cost >= best.cost) continue;
    const midway = d > MEET_DIRECT_M;
    const f = midway ? meetFraction(vh, vg) : 1;
    const raw = { x: input.host.x + dx * f, z: input.host.z + dz * f };
    const p = input.clamp ? input.clamp(raw) : raw;
    best = { cost, plan: { x: Math.round(p.x), z: Math.round(p.z), name: g.name, etaSec: etaSec === null ? null : Math.round(etaSec), midway } };
  }
  return best ? best.plan : null;
}

/** Pertahankan titik temu lama bila tamunya sama dan pergeseran titik baru kecil. */
export function stabilizeMeet<T extends Point & { name: string }>(prev: T | null, next: T | null, thresholdM = MEET_HYSTERESIS_M): T | null {
  if (!prev || !next) return next;
  if (prev.name.trim().toLowerCase() !== next.name.trim().toLowerCase()) return next;
  return Math.hypot(prev.x - next.x, prev.z - next.z) <= thresholdM ? prev : next;
}
