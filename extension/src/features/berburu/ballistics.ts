// KampungSebelah - Berburu: balistik senapan (gravitasi, hambatan udara, angin). Modul murni:
// tanpa DOM, tanpa chrome, tanpa efek samping saat import. Dipakai berburu/page.ts.

export const SENAPAN = {
  laju: 270,
  redam_m: 135,
  nol_m: 25,
  gravitasi: 9.81,
  angin: 0.9,
  jangkau_m: 160
} as const;

export interface Vec3 { x: number; y: number; z: number }
export interface WindXZ { x?: number; z?: number }

export interface BulletState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  jarak: number;
}

export function stepBullet(p: BulletState, dt: number, wind: WindXZ): BulletState {
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const drag = Math.exp((-speed * dt) / SENAPAN.redam_m);
  const vx2 = p.vx * drag + (wind.x || 0) * SENAPAN.angin * dt;
  const vy2 = p.vy * drag - SENAPAN.gravitasi * dt;
  const vz2 = p.vz * drag + (wind.z || 0) * SENAPAN.angin * dt;
  const x2 = p.x + ((p.vx + vx2) * 0.5) * dt;
  const y2 = p.y + ((p.vy + vy2) * 0.5) * dt;
  const z2 = p.z + ((p.vz + vz2) * 0.5) * dt;
  return {
    x: x2,
    y: y2,
    z: z2,
    vx: vx2,
    vy: vy2,
    vz: vz2,
    t: p.t + dt,
    jarak: p.jarak + Math.hypot(x2 - p.x, y2 - p.y, z2 - p.z)
  };
}

let cachedZeroOffset: number | null = null;

/** Sudut koreksi agar peluru kena tepat di jarak nol (nol_m). Dihitung sekali lalu di-cache. */
export function getZeroOffset(): number {
  if (cachedZeroOffset !== null) return cachedZeroOffset;
  let p: BulletState = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: SENAPAN.laju, t: 0, jarak: 0 };
  const dt = 1 / 480;
  while (p.z < SENAPAN.nol_m && p.t < 3) {
    const next = stepBullet(p, dt, { x: 0, z: 0 });
    if (next.z >= SENAPAN.nol_m) {
      const frac = (SENAPAN.nol_m - p.z) / (next.z - p.z);
      const drop = -(p.y + (next.y - p.y) * frac);
      cachedZeroOffset = Math.atan2(drop, SENAPAN.nol_m);
      return cachedZeroOffset;
    }
    p = next;
  }
  cachedZeroOffset = Math.atan2(-p.y, SENAPAN.nol_m);
  return cachedZeroOffset;
}

export function simulateToHorizDist(camPos: Vec3, yaw: number, launchPitch: number, targetHorizDist: number, wind: WindXZ): Vec3 & { energy: number } {
  const cosP = Math.cos(launchPitch);
  let p: BulletState = {
    x: camPos.x,
    y: camPos.y,
    z: camPos.z,
    vx: Math.sin(yaw) * cosP * SENAPAN.laju,
    vy: Math.sin(launchPitch) * SENAPAN.laju,
    vz: Math.cos(yaw) * cosP * SENAPAN.laju,
    t: 0,
    jarak: 0
  };
  const dt = 1 / 300;
  while (p.t < 2.5 && p.jarak <= SENAPAN.jangkau_m) {
    const next = stepBullet(p, dt, wind);
    const hDistPrev = Math.hypot(p.x - camPos.x, p.z - camPos.z);
    const hDistNext = Math.hypot(next.x - camPos.x, next.z - camPos.z);
    if (hDistNext >= targetHorizDist) {
      const denom = Math.max(1e-6, hDistNext - hDistPrev);
      const frac = (targetHorizDist - hDistPrev) / denom;
      const ix = p.x + (next.x - p.x) * frac;
      const iy = p.y + (next.y - p.y) * frac;
      const iz = p.z + (next.z - p.z) * frac;
      const ivx = p.vx + (next.vx - p.vx) * frac;
      const ivy = p.vy + (next.vy - p.vy) * frac;
      const ivz = p.vz + (next.vz - p.vz) * frac;
      const energy = (ivx * ivx + ivy * ivy + ivz * ivz) / (SENAPAN.laju * SENAPAN.laju);
      return { x: ix, y: iy, z: iz, energy };
    }
    p = next;
  }
  return { x: p.x, y: p.y, z: p.z, energy: 0 };
}

export interface AimSolution { yaw: number; pitch: number; energy: number; horizDist: number }

export function solveBallisticAim(camPos: Vec3, targetPos: Vec3, wind: WindXZ): AimSolution {
  const dx = targetPos.x - camPos.x;
  const dy = targetPos.y - camPos.y;
  const dz = targetPos.z - camPos.z;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 0.2) {
    return { yaw: 0, pitch: 0, energy: 1, horizDist };
  }
  const zero = getZeroOffset();
  let yaw = Math.atan2(dx, dz);
  let pitch = Math.atan2(dy, horizDist) - zero;
  let energy = 1;

  for (let iter = 0; iter < 5; iter++) {
    const sim = simulateToHorizDist(camPos, yaw, pitch + zero, horizDist, wind);
    energy = sim.energy;
    const simYaw = Math.atan2(sim.x - camPos.x, sim.z - camPos.z);
    const yawErr = Math.atan2(Math.sin(yaw - simYaw), Math.cos(yaw - simYaw));
    const targetYaw = Math.atan2(dx, dz);
    yaw = targetYaw + yawErr;
    const yErr = targetPos.y - sim.y;
    pitch += Math.atan2(yErr, horizDist);
  }

  return { yaw, pitch, energy, horizDist };
}
