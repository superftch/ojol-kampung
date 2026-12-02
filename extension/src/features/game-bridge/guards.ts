// Pembaca aman untuk objek game (engine Three.js, instance scene, ref React fiber) dan detail
// CustomEvent. Semua masukan itu tidak tepercaya: bentuknya diperiksa sebelum dibaca/dipanggil.
// Modul murni: tanpa DOM, tanpa chrome, tanpa efek samping saat import.

export type Obj = Record<string, unknown>;

/** Objek (atau fungsi) non-null. Tidak memakai instanceof: objek bisa berasal dari realm lain. */
export const isObj = (v: unknown): v is Obj => (typeof v === "object" || typeof v === "function") && v !== null;

export const isNum = (v: unknown): v is number => typeof v === "number";
export const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const numOr = (v: unknown, fallback: number): number => (typeof v === "number" ? v : fallback);

/** Panggil metode `o[key](...args)` bila ada; hasil tidak tepercaya. */
export function callMethod(o: unknown, key: string, ...args: unknown[]): unknown {
  if (!isObj(o)) return undefined;
  const f = o[key];
  if (typeof f !== "function") return undefined;
  return Reflect.apply(f, o, args) as unknown;
}

export interface Vec3 { x: number; y: number; z: number }

/** Vektor dengan x/y/z angka (THREE.Vector3 atau objek biasa). */
export const isVec3 = (v: unknown): v is Obj & Vec3 =>
  isObj(v) && typeof v.x === "number" && typeof v.y === "number" && typeof v.z === "number";

/** Set/kumpulan tombol (Set dari realm mana pun) yang punya add/delete. */
export interface KeySet { add(key: string): unknown; delete(key: string): unknown }
export const isKeySet = (v: unknown): v is KeySet =>
  isObj(v) && typeof v.add === "function" && typeof v.delete === "function";

/** Peta Map-like (Map dari realm mana pun) untuk membaca nilai. */
export interface MapLike { values(): Iterable<unknown> }
export const isMapLike = (v: unknown): v is MapLike =>
  v instanceof Map || Object.prototype.toString.call(v) === "[object Map]";

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Bulatkan ke 0,1; selain angka hingga dikembalikan apa adanya (untuk log). */
export function r1(n: unknown): unknown {
  return typeof n === "number" && isFinite(n) ? Math.round(n * 10) / 10 : n;
}
