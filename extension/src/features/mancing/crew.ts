// Logika kru mancing (Pilot/Numpang): visibilitas perahu, kru di-pin, stabilitas kapal, dan
// pertemanan teman sekapal. Murni: tanpa DOM, chrome.*, atau state modul. Data kru/teman berasal
// dari server game (/api/pancing/kru, /api/teman), jadi setiap field diperiksa saat runtime.

/** Perahu dari realtime game (peta `others` di game-bridge). */
export interface BoatSighting {
  nama?: unknown;
  x?: unknown;
  z?: unknown;
}

export interface CrewSeat {
  id?: string;
  teman?: string;
  userId?: string;
  nama?: string;
}

export interface KruData {
  kapten?: { nama?: string; teman?: unknown[] } | null;
  penumpang?: CrewSeat[];
  terkirim?: CrewSeat[];
  kursi?: number | string;
  namaKapal?: string;
}

export interface Teman {
  id: string;
  nama?: string;
  online?: boolean;
  diLaut?: boolean;
}

export interface PinnedCrew {
  id: string;
  nama: string;
}

export interface TemanData {
  allowed?: boolean;
  incoming?: { id?: string; nickname?: string }[];
  outgoing?: { nickname?: string }[];
  friends?: { nickname?: string }[];
}

export interface FriendSearchResult {
  id?: string;
  nickname?: string;
  state?: string;
  plotId?: unknown;
}

export interface MotionSample {
  t: number;
  x: number;
  z: number;
  h?: number;
}

type Timestamps = Record<string, number>;

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
export const normName = (n: unknown): string => String(n || "").trim().toLowerCase();

// Realtime game hanya mengirim perahu di dekat kita (bukti log kru 30 Nov 2026: kapten ratusan meter jauhnya
// tidak pernah muncul di peta teman penumpang -> client penumpang auto "turun" setelah 12 dtk). Maka ajak/terima
// hanya bila kapal pihak lain TERLIHAT, dan bila jauh kedua pihak berkumpul dulu di titik jemput (tepi utara teluk).
export const CREW_VISIBLE_M = 120;
// Titik jemput = titik terjauh yang masih bisa dicapai perahu awal (jukung, lepas_m 0): tepi utara teluk di batas
// pelampung (LAUT_BOUNDS.z0 -640 + margin 18 = -622). Dekat laut lepas, jadi kapten tidak perlu pulang ke dermaga.
export const PICKUP_POINT = { x: 0, z: -622 } as const;
export const PICKUP_ARRIVE_M = 15;
export const PICKUP_WAIT_MS = 120000;
export const PICKUP_RETRY_MS = 5 * 60 * 1000;

/** Nama perahu (non-penumpang) yang terlihat dalam radius `maxDist` dari posisi kita. */
export function getVisibleBoatNames(others: unknown, shipX: number, shipZ: number, maxDist = CREW_VISIBLE_M): Set<string> {
  const out = new Set<string>();
  for (const o of asArray<BoatSighting | null>(others)) {
    if (!o || !o.nama || typeof o.x !== "number" || typeof o.z !== "number") continue;
    if (Math.hypot(o.x - shipX, o.z - shipZ) <= maxDist) out.add(String(o.nama).trim().toLowerCase());
  }
  return out;
}

// Tamu lobby terverifikasi: perahu bernama sama terlihat di realtime game DAN posisi yang dilaporkan tamu ke lobby
// cocok (<= LOBBY_POS_MATCH_M). Mencegah orang lain join memakai nickname pemain lain lalu Host mengajak pemain asli.
export const LOBBY_POS_MATCH_M = 100;
export function isLobbyMemberVerified(member: unknown, others: unknown, shipX: number, shipZ: number): boolean {
  const m = (member ?? {}) as { name?: unknown; pos?: { x?: unknown; z?: unknown } };
  const key = String(m.name || "").trim().toLowerCase();
  const pos = m.pos;
  if (!key || !pos || typeof pos.x !== "number" || typeof pos.z !== "number") return false;
  for (const o of asArray<BoatSighting | null>(others)) {
    if (!o || String(o.nama || "").trim().toLowerCase() !== key || typeof o.x !== "number" || typeof o.z !== "number") continue;
    if (Math.hypot(o.x - shipX, o.z - shipZ) > CREW_VISIBLE_M) continue;
    if (Math.hypot(o.x - pos.x, o.z - pos.z) <= LOBBY_POS_MATCH_M) return true;
  }
  return false;
}

export const MAX_PINNED_CREW = 10;
/** Validasi daftar kru di-pin dari localStorage (bisa rusak atau diubah halaman). */
export function normalizePinnedCrew(list: unknown): PinnedCrew[] {
  const out: PinnedCrew[] = [];
  const seen = new Set<string>();
  for (const p of asArray<{ id?: unknown; nama?: unknown } | null>(list)) {
    const id = typeof p?.id === "string" ? p.id.trim() : "";
    const nama = typeof p?.nama === "string" ? p.nama.trim().slice(0, 60) : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, nama });
    if (out.length >= MAX_PINNED_CREW) break;
  }
  return out;
}

// Kru di-pin yang perlu diajak ulang: tidak di kapal & tidak sedang diajak, online/sedang mancing,
// kursi masih ada, dan lewat cooldown per teman (hindari spam ajakan; ajakan game berlaku 5 menit).
export const PIN_REINVITE_COOLDOWN_MS = 60000;
// Kru harus benar-benar absen >= 15 dtk (>= 2x polling kru) sebelum diajak ulang. Mengirim "ajak" ke teman
// yang sebenarnya masih duduk di kapal (data kru/teman sesaat tidak sinkron) bisa mengeluarkannya dari kursi.
export const PIN_ABSENT_GRACE_MS = 15000;
// Flag `online` dari /api/pancing/kru?teman=1 mengikuti lastOnlineAt (jendela 120 dtk) yang hanya diperbarui
// oleh aktivitas tertentu (mis. GET /api/chat?toa=0), jadi penumpang yang sedang di game bisa sesaat "Offline".
// Kru di-pin tetap dianggap bisa dijemput bila perahunya terlihat di realtime, atau terakhir online <= 5 menit.
export const PIN_ONLINE_GRACE_MS = 5 * 60 * 1000;

const isPin = (p: unknown): p is PinnedCrew => !!p && typeof (p as { id?: unknown }).id === "string";
const pinsOf = (pinned: unknown): PinnedCrew[] => asArray<unknown>(pinned).filter(isPin);

const indexTeman = (teman: unknown) =>
  new Map(asArray<Teman | null>(teman).filter((t): t is Teman => !!t && !!t.id).map((t) => [t.id, t]));

/** Catat kapan tiap kru di-pin terakhir terlihat aktif (online/diLaut, atau perahunya terlihat). */
export function notePinnedPresence(teman: unknown, pinned: unknown, lastSeen: Timestamps,
  visibleNames: Set<string> | null = null, now = Date.now()): Timestamps {
  const byId = indexTeman(teman);
  for (const pin of pinsOf(pinned)) {
    const t = byId.get(pin.id);
    if (!t) continue;
    const seen = visibleNames?.has(String(t.nama || "").trim().toLowerCase());
    if (t.online || t.diLaut || seen) lastSeen[pin.id] = now;
  }
  return lastSeen;
}

export function isPinnedReachable(t: Teman | null | undefined, visibleNames: Set<string> | null = null,
  lastSeen: Timestamps | null = null, now = Date.now()): boolean {
  if (!t) return false;
  if (t.online || t.diLaut) return true;
  if (visibleNames?.has(String(t.nama || "").trim().toLowerCase())) return true;
  const seenAt = lastSeen?.[t.id];
  return !!seenAt && now - seenAt <= PIN_ONLINE_GRACE_MS;
}

export function isPinnedAboard(pin: Partial<PinnedCrew> | null | undefined, kru: KruData | null | undefined,
  friend: Teman | null | undefined): boolean {
  const crew = [...asArray<CrewSeat | null>(kru?.penumpang), ...asArray<CrewSeat | null>(kru?.terkirim)];
  const names = new Set([pin?.nama, friend?.nama].filter(Boolean).map((n) => String(n).trim().toLowerCase()));
  const ids = new Set([pin?.id, friend?.id].filter(Boolean));
  return crew.some((p) => p && (ids.has(p.id) || ids.has(p.teman) || ids.has(p.userId) ||
    names.has(String(p.nama || "").trim().toLowerCase())));
}

/** Catat sejak kapan tiap kru di-pin terlihat absen; hapus catatan begitu terlihat di kapal lagi. */
export function updatePinnedAbsence(kru: KruData | null | undefined, teman: unknown, pinned: unknown,
  absentSince: Timestamps, now = Date.now()): Timestamps {
  const byId = indexTeman(teman);
  for (const pin of pinsOf(pinned)) {
    if (!kru || kru.kapten || isPinnedAboard(pin, kru, byId.get(pin.id))) delete absentSince[pin.id];
    else if (!absentSince[pin.id]) absentSince[pin.id] = now;
  }
  return absentSince;
}

export function pickPinnedReinvite(kru: KruData | null | undefined, teman: unknown, pinned: unknown,
  lastInviteAt: Timestamps = {}, now = Date.now(), absentSince: Timestamps | null = null,
  visibleNames: Set<string> | null = null, lastSeen: Timestamps | null = null): Teman | null {
  if (!kru || kru.kapten || !Array.isArray(pinned) || pinned.length === 0) return null;
  if (summarizeCrew(kru, teman).full) return null;
  const byId = indexTeman(teman);
  for (const pin of pinsOf(pinned)) {
    const t = byId.get(pin.id);
    if (!t || isPinnedAboard(pin, kru, t)) continue;
    if (!isPinnedReachable(t, visibleNames, lastSeen, now)) continue;
    if (visibleNames && !visibleNames.has(String(t.nama || "").trim().toLowerCase())) continue;
    const absentAt = absentSince?.[pin.id];
    if (!absentAt || now - absentAt < PIN_ABSENT_GRACE_MS) continue;
    if (now - (lastInviteAt[pin.id] || 0) < PIN_REINVITE_COOLDOWN_MS) continue;
    return t;
  }
  return null;
}

/** Kru di-pin yang bisa dijemput tapi tidak di kapal & tidak sedang diajak. */
export function getMissingPinnedCrew(kru: KruData | null | undefined, teman: unknown, pinned: unknown,
  visibleNames: Set<string> | null = null, lastSeen: Timestamps | null = null, now = Date.now()): Teman[] {
  if (!kru || kru.kapten || !Array.isArray(pinned) || pinned.length === 0) return [];
  if (summarizeCrew(kru, teman).full) return [];
  const byId = indexTeman(teman);
  const out: Teman[] = [];
  for (const pin of pinsOf(pinned)) {
    const t = byId.get(pin.id);
    if (t && isPinnedReachable(t, visibleNames, lastSeen, now) && !isPinnedAboard(pin, kru, t)) out.push(t);
  }
  return out;
}

// Numpang: kapal kapten dianggap stabil bila posisi kita (ikut kapal kapten) tidak bergeser
// > maxDrift meter & arah tidak berubah selama windowMs terakhir. laju selalu 0 saat menumpang, jadi pakai posisi.
export const NUMPANG_STABLE_WINDOW_MS = 4000;
export const NUMPANG_STABLE_MAX_DRIFT_M = 1.5;
export function evaluateBoatStability(samples: unknown, now: number,
  { windowMs = NUMPANG_STABLE_WINDOW_MS, maxDrift = NUMPANG_STABLE_MAX_DRIFT_M, maxTurn = 0.15 } = {}) {
  const list = asArray<MotionSample>(samples);
  const last = list[list.length - 1];
  if (!last || now - last.t > 1500) return { stable: false, drift: Infinity, stillMs: 0, reason: "no-data" };
  let stillMs = 0;
  let drift = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const s0 = list[i] as MotionSample;
    const d = Math.hypot(s0.x - last.x, s0.z - last.z);
    let dh = Math.abs((s0.h || 0) - (last.h || 0)) % (Math.PI * 2);
    if (dh > Math.PI) dh = Math.PI * 2 - dh;
    if (d > maxDrift || dh > maxTurn) break;
    drift = Math.max(drift, d);
    stillMs = last.t - s0.t;
  }
  return { stable: stillMs >= windowMs, drift, stillMs, reason: stillMs >= windowMs ? "stable" : "moving" };
}

// ---- Teman sekapal: auto tambah & terima pertemanan HANYA dengan orang di kapal yang sama ----
// Numpang: kapten + penumpang lain (kru.kapten.nama & kru.kapten.teman[]). Pilot: penumpang kapalmu.
export const FRIEND_RETRY_MS = 10 * 60 * 1000;

export function getBoatmateNames(kru: KruData | null | undefined): string[] {
  if (!kru) return [];
  const names: unknown[] = kru.kapten
    ? [kru.kapten.nama, ...asArray<unknown>(kru.kapten.teman)]
    : asArray<CrewSeat | null>(kru.penumpang).map((p) => p?.nama);
  const seen = new Set<string>();
  return names
    .map((n) => (typeof n === "string" ? n : String((n as { nama?: unknown } | null)?.nama || "")))
    .map((n) => n.trim())
    .filter((n) => n && !seen.has(normName(n)) && seen.add(normName(n)));
}

export type FriendAction =
  | { type: "accept"; id: string; nickname: string | undefined }
  | { type: "search"; nickname: string }
  | { type: "add"; plotId: unknown; nickname: string | undefined };

// Satu aksi per siklus: terima permintaan masuk dari teman sekapal dulu, lalu cari & tambah yang belum berteman.
// addable (opsional): Set nama (normName) yang boleh DITAMBAH duluan; nama lain hanya diterima bila mereka yang
// mengirim permintaan (permintaan masuk berasal dari akun asli, jadi aman dari tamu lobby yang memalsukan nama).
export function planBoatFriendAction(boatmates: unknown, temanData: TemanData | null | undefined,
  attempts: Timestamps = {}, now = Date.now(), addable: Set<string> | null = null): FriendAction | null {
  if (!temanData || temanData.allowed === false || !Array.isArray(boatmates) || boatmates.length === 0) return null;
  const mates = new Set(boatmates.map(normName));
  const incoming = asArray<{ id?: string; nickname?: string } | null>(temanData.incoming);
  const accept = incoming.find((r) => r && r.id && mates.has(normName(r.nickname)));
  if (accept?.id) return { type: "accept", id: accept.id, nickname: accept.nickname };
  const known = new Set([
    ...asArray<{ nickname?: string } | null>(temanData.friends),
    ...asArray<{ nickname?: string } | null>(temanData.outgoing),
    ...incoming
  ].map((f) => normName(f?.nickname)));
  for (const name of boatmates as string[]) {
    if (known.has(normName(name))) continue;
    if (addable && !addable.has(normName(name))) continue;
    const lastTry = attempts[normName(name)];
    if (lastTry && now - lastTry < FRIEND_RETRY_MS) continue;
    return { type: "search", nickname: name };
  }
  return null;
}

/** Dari hasil /api/teman/cari: hanya nama yang persis sama (abaikan kapital/spasi) agar tidak salah orang. */
export function pickFriendSearchAction(results: unknown, nickname: string): FriendAction | null {
  const matches = asArray<FriendSearchResult | null>(results).filter((r) => r && normName(r.nickname) === normName(nickname));
  if (matches.length !== 1) return null;
  const m = matches[0];
  if (!m) return null;
  if (m.state === "none" && m.plotId != null) return { type: "add", plotId: m.plotId, nickname: m.nickname };
  if (m.state === "received" && m.id) return { type: "accept", id: m.id, nickname: m.nickname };
  return null;
}

/** Ringkasan kru untuk panel Pilot (GET /api/pancing/kru & /api/pancing/kru?teman=1). */
export function summarizeCrew(kru: KruData | null | undefined, teman: unknown) {
  const penumpang = asArray<CrewSeat>(kru?.penumpang);
  const terkirim = asArray<CrewSeat>(kru?.terkirim);
  const kursi = Math.max(0, Number(kru?.kursi) || 0);
  const used = penumpang.length + terkirim.length;
  const taken = new Set([...penumpang, ...terkirim].map((p) => p?.nama));
  const friends = asArray<Teman | null>(teman)
    .filter((t): t is Teman => !!t && !!t.id && !taken.has(t.nama))
    .map((t) => ({ ...t, statusLabel: t.diLaut ? "Sedang mancing" : t.online ? "Online" : "Offline" }))
    .sort((a, b) => (Number(!!b.diLaut) - Number(!!a.diLaut)) || (Number(!!b.online) - Number(!!a.online)) ||
      String(a.nama).localeCompare(String(b.nama)));
  return {
    namaKapal: kru?.namaKapal || "Kapalmu",
    kursi,
    used,
    full: kursi === 0 || used >= kursi,
    penumpang,
    terkirim,
    friends,
    kapten: kru?.kapten || null
  };
}

interface NumpangQueryRoot {
  querySelector(selector: string): { textContent: string | null; querySelector(selector: string): unknown } | null;
}

/**
 * Status Numpang dari DOM game (bundle 2vnqmyf49gqoa.js, 30 Nov 2026): chip "pancing-ikut"
 * ("Ikut kapal <nama>") tampil saat menumpang; kartu "pancing-ajakan" berisi tombol
 * "pancing-ajakan-naik" / "pancing-ajakan-tolak". `root` dioper pemanggil (biasanya document).
 */
export function readNumpangState(root: NumpangQueryRoot) {
  const chip = root.querySelector('[data-testid="pancing-ikut"]');
  const ajakan = root.querySelector('[data-testid="pancing-ajakan"]');
  const kaptenNama = chip ? String(chip.textContent || "").replace(/^\s*Ikut kapal\s*/i, "").trim() : "";
  const pesan = ajakan?.querySelector("p") as { textContent?: string | null } | null | undefined;
  const pengajak = ajakan ? String(pesan?.textContent || "").replace(/\s*mengajakmu naik kapalnya.*$/i, "").trim() : "";
  return {
    aboard: Boolean(chip),
    kaptenNama,
    hasAjakan: Boolean(ajakan),
    pengajak,
    btnNaik: ajakan ? ajakan.querySelector('[data-testid="pancing-ajakan-naik"]') : null
  };
}
