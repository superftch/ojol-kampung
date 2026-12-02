// Profil mancing pemain dari GET /api/pancing dan telemetri kapal realtime (event
// `ks_mancing_data_update` dari game-bridge). Murni: penguraian data tak tepercaya menjadi state
// bertipe; content script yang melakukan fetch & menyimpan hasilnya.
import { arr, num, rec, str } from "./api.ts";
import type { BaitListing } from "./gear.ts";
import type { TasFish } from "./kulkas.ts";
import type { SeaSpot } from "./sea.ts";

/** Umpan milik pemain dari GET /api/pancing (`umpan[]`). */
export interface BaitStock extends BaitListing {
  nama?: string;
}

export interface JoranListing {
  id: string;
  nama: string;
  dipakai: boolean;
  punya: boolean;
  /** Harga beli (koin milli) bila disertakan server. */
  hargaMilli?: number;
}

export interface PancingProfile {
  /** Nickname pemain (dari /api/game/me). */
  nama: string;
  lempar: number;
  dapat: number;
  tasIkan: number;
  tasMaks: number;
  tasIsi: TasFish[];
  jualHariIni: number;
  jualMaks: number;
  saldoKoin: number;
  kapalNama: string;
  kapalId: string;
  lepasM: number;
  joranMaks: number;
  hasJaring: boolean;
  jaringSisa: number;
  jaringHarian: number;
  hasLampu: boolean;
  joranId: string;
  joranNama: string;
  joranList: JoranListing[];
  umpanList: BaitStock[];
  lastSync: number;
  loaded: boolean;
  loading: boolean;
  loadError: string | null;
}

export function createPancingProfile(): PancingProfile {
  return {
    nama: "",
    lempar: 0,
    dapat: 0,
    tasIkan: 0,
    tasMaks: 20,
    tasIsi: [],
    jualHariIni: 0,
    jualMaks: 30,
    saldoKoin: 0,
    kapalNama: "Perahu jukung",
    kapalId: "jukung",
    lepasM: 0,
    joranMaks: 1,
    hasJaring: false,
    jaringSisa: 0,
    jaringHarian: 0,
    hasLampu: false,
    joranId: "joran-bambu",
    joranNama: "Joran Bambu",
    joranList: [],
    umpanList: [],
    lastSync: 0,
    loaded: false,
    loading: false,
    loadError: null
  };
}

/** Titik ikan (spot) dari server/engine: hanya entri dengan koordinat berhingga. */
export function parseSeaSpots(raw: unknown): SeaSpot[] {
  const out: SeaSpot[] = [];
  for (const item of arr(raw)) {
    const t = rec(item);
    if (!t || typeof t.x !== "number" || typeof t.z !== "number" || !Number.isFinite(t.x) || !Number.isFinite(t.z)) continue;
    const spot: SeaSpot = { ...t, x: t.x, z: t.z };
    if (t.id !== undefined) spot.id = str(t.id);
    if (t.r !== undefined) spot.r = num(t.r);
    if (t.kaya !== undefined) spot.kaya = num(t.kaya);
    out.push(spot);
  }
  return out;
}

function parseTasIsi(raw: unknown): TasFish[] {
  const out: TasFish[] = [];
  for (const item of arr(raw)) {
    const f = rec(item);
    if (!f) continue;
    const fish: TasFish = { lemparId: f.lemparId, gram: f.gram, hargaMilli: f.hargaMilli };
    if (typeof f.nama === "string") fish.nama = f.nama;
    out.push(fish);
  }
  return out;
}

function parseUmpanList(raw: unknown): BaitStock[] {
  const out: BaitStock[] = [];
  for (const item of arr(raw)) {
    const u = rec(item);
    if (!u) continue;
    const bait: BaitStock = {};
    if (typeof u.id === "string") bait.id = u.id;
    if (typeof u.nama === "string") bait.nama = u.nama;
    if (typeof u.hargaMilli === "number") bait.hargaMilli = u.hargaMilli;
    if (typeof u.stok === "number") bait.stok = u.stok;
    out.push(bait);
  }
  return out;
}

export function parseJoranList(raw: unknown): JoranListing[] {
  const out: JoranListing[] = [];
  for (const item of arr(raw)) {
    const j = rec(item);
    if (!j) continue;
    const joran: JoranListing = { id: str(j.id), nama: str(j.nama), dipakai: Boolean(j.dipakai), punya: Boolean(j.punya) };
    if (typeof j.hargaMilli === "number") joran.hargaMilli = j.hargaMilli;
    out.push(joran);
  }
  return out;
}

export interface PancingSnapshot {
  /** Field profil yang diperbarui (yang tidak ada di respons mempertahankan nilai lama). */
  profile: Partial<PancingProfile>;
  /** Titik ikan dari respons, bila ada dan tidak kosong. */
  titik: SeaSpot[] | null;
}

/**
 * Terapkan GET /api/pancing ke profil berjalan `prev`. `savedJoran` = id joran terakhir yang
 * dipilih di UI game (localStorage "ks-pancing-joran") sebagai petunjuk bila server tidak
 * menyebut joran yang dipakai. Null bila badan respons kosong.
 */
export function parsePancingResponse(body: unknown, prev: PancingProfile, savedJoran: string | null): PancingSnapshot | null {
  const data = rec(body);
  if (!data) return null;
  const p: Partial<PancingProfile> = {};
  const hariIni = rec(data.hariIni);
  if (hariIni) {
    p.lempar = num(hariIni.lempar);
    p.dapat = num(hariIni.dapat);
  }
  const jual = rec(data.jual);
  if (jual) {
    p.jualHariIni = num(jual.hariIni);
    p.jualMaks = num(jual.maks, 30);
  }
  const tas = rec(data.tas);
  if (tas) {
    p.tasIkan = num(tas.ikan);
    p.tasMaks = num(tas.maks, 20);
    p.tasIsi = parseTasIsi(tas.isi);
  }
  if (typeof data.saldoMilli === "number") p.saldoKoin = data.saldoMilli / 1000;
  const kapal = rec(data.kapal);
  if (kapal) {
    const aktif = arr(kapal.daftar).map(rec).find((k) => k?.dipakai) ?? null;
    p.kapalNama = str(aktif?.nama) || prev.kapalNama;
    p.kapalId = str(aktif?.id) || prev.kapalId;
    p.lepasM = typeof kapal.lepasM === "number" ? kapal.lepasM : num(aktif?.lepasM);
    p.hasLampu = !!(kapal.lampu ?? aktif?.lampu);
    const joranMaks = Number(kapal.joran ?? aktif?.joran ?? 1);
    p.joranMaks = Number.isFinite(joranMaks) && joranMaks >= 1 ? Math.min(3, Math.round(joranMaks)) : 1;
  }
  const jaring = rec(data.jaring);
  p.hasJaring = !!data.jaring;
  p.jaringSisa = num(jaring?.sisa);
  p.jaringHarian = num(jaring?.harian);
  if (Array.isArray(data.umpan)) p.umpanList = parseUmpanList(data.umpan);

  let resolved: JoranListing | null = null;
  if (Array.isArray(data.joran)) {
    const list = parseJoranList(data.joran);
    p.joranList = list;
    resolved =
      list.find((j) => j.dipakai) ||
      (savedJoran ? list.find((j) => j.id === savedJoran && j.punya) : undefined) ||
      list.find((j) => j.punya) ||
      list[0] ||
      null;
  }
  if (typeof data.joranDipakai === "string" && data.joranDipakai) {
    p.joranId = data.joranDipakai;
    p.joranNama = resolved?.nama || data.joranDipakai;
  } else if (resolved) {
    p.joranId = resolved.id || "joran-bambu";
    p.joranNama = resolved.nama || resolved.id || "Joran Bambu";
  }
  const titik = parseSeaSpots(data.titik);
  return { profile: p, titik: titik.length > 0 ? titik : null };
}

/** Perahu lain yang terlihat di laut (sudah tanpa penumpang yang ikut kapal). */
export interface SeaBoat {
  id: string;
  nama: string;
  x: number;
  z: number;
}

export interface LiveShip {
  x: number;
  z: number;
  h: number;
  laju: number;
  titik: SeaSpot[];
  others: SeaBoat[];
  /** Koordinat berhingga pernah diterima (telemetri sinkron). */
  synced: boolean;
  /** Engine menyediakan setInput (kemudi analog). */
  hasSetInput: boolean;
  /** Animasi ikan keluar masih berjalan. */
  hasIkanAnim: boolean;
  lastUpdate: number;
}

export function createLiveShip(): LiveShip {
  return { x: 0, z: -46, h: Math.PI, laju: 0, titik: [], others: [], synced: false, hasSetInput: false, hasIkanAnim: false, lastUpdate: 0 };
}

export function parseSeaBoats(raw: unknown): SeaBoat[] {
  const out: SeaBoat[] = [];
  for (const item of arr(raw)) {
    const b = rec(item);
    if (!b || typeof b.x !== "number" || typeof b.z !== "number" || !Number.isFinite(b.x) || !Number.isFinite(b.z)) continue;
    out.push({ id: str(b.id), nama: str(b.nama) || str(b.name), x: b.x, z: b.z });
  }
  return out;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export interface ShipUpdate {
  ship: LiveShip;
  /** x, z, dan h berhingga pada update ini. */
  hasCoords: boolean;
}

/**
 * Gabungkan detail `ks_mancing_data_update` ke telemetri berjalan. Field yang tidak ada/bertipe
 * salah mempertahankan nilai lama (perilaku spread lama, tanpa menerima tipe yang salah).
 */
export function mergeShipUpdate(prev: LiveShip, detail: unknown, now: number): ShipUpdate | null {
  const d = rec(detail);
  if (!d) return null;
  const hasCoords = finite(d.x) && finite(d.z) && finite(d.h);
  const ship: LiveShip = { ...prev, lastUpdate: now, synced: prev.synced || hasCoords };
  if (typeof d.x === "number") ship.x = d.x;
  if (typeof d.z === "number") ship.z = d.z;
  if (typeof d.h === "number") ship.h = d.h;
  if (typeof d.laju === "number") ship.laju = d.laju;
  if ("titik" in d) ship.titik = parseSeaSpots(d.titik);
  if ("others" in d) ship.others = parseSeaBoats(d.others);
  if (typeof d.hasSetInput === "boolean") ship.hasSetInput = d.hasSetInput;
  if ("hasIkanAnim" in d) ship.hasIkanAnim = Boolean(d.hasIkanAnim);
  return { ship, hasCoords };
}
