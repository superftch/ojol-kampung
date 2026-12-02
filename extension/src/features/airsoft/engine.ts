// KampungSebelah - Airsoft Engine (logika murni, tanpa DOM global / chrome.*)
// Ringkasan loket, pembaca snapshot DOM, riwayat laga, & pengambil keputusan radar/bidik.
// Modul ini tidak melakukan pembelian tiket, pembuatan token WS, atau pembayaran QRIS.

export const AIRSOFT_RULES = Object.freeze({
  tiketMilli: 5000,
  tiketMenit: 60,
  perTim: 5,
  rondeMenang: 3,
  rondeMaks: 7,
  rondeDetik: 120,
  magasin: 30,
  isiUlangMs: 2000,
  diamOutDetik: 45,
  jarakMaks: 60
});

export const TEAM_NAMES: readonly [string, string] = ["Merah", "Biru"];
export const HISTORY_MAX = 30;

export type AimZone = "dada" | "kepala";

export interface AirsoftConfig {
  pollLoket: boolean;
  warnMinutes: number;
  beep: boolean;
  notifyStart: boolean;
  esp2d: boolean;
  chams3d: boolean;
  autoAim: boolean;
  autoShoot: boolean;
  autoReload: boolean;
  aimZona: AimZone;
}

export interface AirsoftMatchEntry {
  readonly t: number;
  readonly mng: number | null;
  readonly sk: readonly [number, number] | null;
  readonly tim: 0 | 1 | null;
  readonly hasil: string;
}

export interface LoketSummary {
  readonly aktif: boolean;
  readonly bisaBeli: boolean;
  readonly hargaKoin: number;
  readonly menit: number;
  readonly tiketAktif: boolean;
  readonly tiketSisaMs: number;
  readonly tiketSisaMenit: number;
  readonly ruangText: string;
  readonly papanSaya: {
    readonly rank: number;
    readonly menang: number;
    readonly laga: number;
    readonly kena: number;
  } | null;
}

export interface PeluruInfo {
  readonly peluru: number | null;
  readonly magasin: number;
  readonly mengisi: boolean;
}

export interface AkhirInfo {
  readonly mng: number | null;
  readonly sk: [number, number] | null;
}

export interface AirsoftDomSnapshot {
  readonly tahap: string;
  readonly st: string | null;
  readonly fase: string | null;
  readonly skor: [number, number] | null;
  readonly myTeam: 0 | 1 | null;
  readonly waktu: string | null;
  readonly peluru: PeluruInfo | null;
  readonly sinyalMs: number | null;
  readonly mulaiDetik: number | null;
  readonly menonton: string | null;
  readonly latihan: string | null;
  readonly akhir: AkhirInfo | null;
}

export interface AirsoftTarget3d {
  readonly id: number;
  readonly nama: string;
  readonly dist: number;
  readonly relAngle: number;
  readonly los: boolean;
  readonly jongkok: boolean;
  readonly hidup: boolean;
}

export interface AirsoftSnapshot3d {
  readonly ready: boolean;
  readonly mode: string;
  readonly st: string;
  readonly fase: string;
  readonly hidup: boolean;
  readonly peluru: number;
  readonly reloading: boolean;
  readonly targets: readonly AirsoftTarget3d[];
}

export type CombatDecision =
  | { readonly action: "idle"; readonly target: AirsoftTarget3d | null; readonly reason: string }
  | { readonly action: "reload"; readonly target: null; readonly reason: string }
  | { readonly action: "aim"; readonly target: AirsoftTarget3d; readonly zona: AimZone; readonly reason: string }
  | { readonly action: "aim_shoot"; readonly target: AirsoftTarget3d; readonly zona: AimZone; readonly reason: string };

export interface ElementLike {
  textContent?: string | null;
  getAttribute?: (name: string) => string | null;
  querySelector?: (sel: string) => ElementLike | null;
}

export interface DocumentLike {
  querySelector: (sel: string) => ElementLike | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

export function isAirsoftPath(pathname: string | undefined | null): boolean {
  return /^\/airsoft\/?$/.test(String(pathname || ""));
}

export function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNum(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function createDefaultAirsoftConfig(): AirsoftConfig {
  return {
    pollLoket: true,
    warnMinutes: 5,
    beep: true,
    notifyStart: true,
    esp2d: false,
    chams3d: false,
    autoAim: false,
    autoShoot: false,
    autoReload: true,
    aimZona: "dada"
  };
}

/** Validasi konfigurasi tersimpan dari localStorage. */
export function parseAirsoftConfig(raw: unknown): AirsoftConfig {
  const cfg = createDefaultAirsoftConfig();
  if (!isObject(raw)) return cfg;
  if (typeof raw.pollLoket === "boolean") cfg.pollLoket = raw.pollLoket;
  if (typeof raw.warnMinutes === "number" && Number.isFinite(raw.warnMinutes)) {
    cfg.warnMinutes = Math.max(0, Math.min(60, Math.round(raw.warnMinutes)));
  }
  if (typeof raw.beep === "boolean") cfg.beep = raw.beep;
  if (typeof raw.notifyStart === "boolean") cfg.notifyStart = raw.notifyStart;
  if (typeof raw.esp2d === "boolean") cfg.esp2d = raw.esp2d;
  if (typeof raw.chams3d === "boolean") cfg.chams3d = raw.chams3d;
  if (typeof raw.autoAim === "boolean") cfg.autoAim = raw.autoAim;
  if (typeof raw.autoShoot === "boolean") cfg.autoShoot = raw.autoShoot;
  if (typeof raw.autoReload === "boolean") cfg.autoReload = raw.autoReload;
  if (raw.aimZona === "kepala" || raw.aimZona === "dada") cfg.aimZona = raw.aimZona;
  return cfg;
}

/** Validasi riwayat laga tersimpan dari localStorage. */
export function parseAirsoftHistory(raw: unknown): AirsoftMatchEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AirsoftMatchEntry[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    const skRaw = Array.isArray(item.sk) && item.sk.length >= 2
      ? ([toNum(item.sk[0]), toNum(item.sk[1])] as const)
      : null;
    const mng = item.mng === -1 || item.mng === 0 || item.mng === 1 ? item.mng : null;
    const tim = item.tim === 0 || item.tim === 1 ? item.tim : null;
    out.push({
      t: toNum(item.t),
      mng,
      sk: skRaw,
      tim,
      hasil: typeof item.hasil === "string" ? item.hasil : "?"
    });
    if (out.length >= HISTORY_MAX) break;
  }
  return out;
}

/** Validasi snapshot 3D dari event ks_airsoft_state (dunia halaman tidak tepercaya). */
export function parseAirsoftSnapshot3d(raw: unknown): AirsoftSnapshot3d | null {
  if (!isObject(raw)) return null;
  if (!raw.ready) {
    return {
      ready: false,
      mode: "laga",
      st: "tunggu",
      fase: "siap",
      hidup: false,
      peluru: 0,
      reloading: false,
      targets: []
    };
  }
  const rawTargets = Array.isArray(raw.targets) ? raw.targets : [];
  const targets: AirsoftTarget3d[] = [];
  for (const t of rawTargets) {
    if (!isObject(t) || typeof t.id !== "number") continue;
    targets.push({
      id: t.id,
      nama: typeof t.nama === "string" ? t.nama : `Target #${t.id}`,
      dist: toNum(t.dist, Infinity),
      relAngle: toNum(t.relAngle, 0),
      los: Boolean(t.los),
      jongkok: Boolean(t.jongkok),
      hidup: t.hidup !== false
    });
  }
  return {
    ready: true,
    mode: typeof raw.mode === "string" ? raw.mode : "laga",
    st: typeof raw.st === "string" ? raw.st : "tunggu",
    fase: typeof raw.fase === "string" ? raw.fase : "siap",
    hidup: Boolean(raw.hidup),
    peluru: toNum(raw.peluru, 0),
    reloading: Boolean(raw.reloading),
    targets
  };
}

/**
 * Ringkas respons GET /api/airsoft untuk HUD.
 */
export function summarizeLoket(data: unknown, nowMs: number, clockOffsetMs = 0): LoketSummary | null {
  if (!isObject(data)) return null;
  const harga = isObject(data.harga) ? data.harga : {};
  const tiket = isObject(data.tiket) ? data.tiket : null;
  const hangusMs = tiket && typeof tiket.hangus === "string" ? Date.parse(tiket.hangus) : NaN;
  const serverNow = toNum(nowMs) + toNum(clockOffsetMs);
  const sisaMs = Number.isFinite(hangusMs) ? Math.max(0, hangusMs - serverNow) : 0;
  const ruang = isObject(data.ruang) ? data.ruang : null;
  let ruangText = "Lapangan belum terhubung";
  if (ruang) {
    const skor = Array.isArray(ruang.skor) ? ruang.skor : [0, 0];
    if (ruang.st === "main") {
      ruangText = `Laga ronde ${toNum(ruang.ronde)}: Merah ${toNum(skor[0])} - Biru ${toNum(skor[1])}`;
    } else if (toNum(ruang.merah) + toNum(ruang.biru) === 0) {
      ruangText = "Lapangan kosong";
    } else {
      ruangText = `Ruang tunggu: ${toNum(ruang.merah)} Merah, ${toNum(ruang.biru)} Biru`;
      if (toNum(ruang.tunggu) > 0) ruangText += `, ${toNum(ruang.tunggu)} antre`;
    }
  }
  const papan = Array.isArray(data.papan) ? data.papan : [];
  const sayaIdx = papan.findIndex((p) => isObject(p) && Boolean(p.saya));
  const sayaEntry = sayaIdx >= 0 && isObject(papan[sayaIdx]) ? papan[sayaIdx] : null;
  return {
    aktif: data.aktif !== false,
    bisaBeli: data.bisaBeli !== false,
    hargaKoin: toNum(harga.tiketMilli, AIRSOFT_RULES.tiketMilli) / 1000,
    menit: toNum(harga.menit, AIRSOFT_RULES.tiketMenit),
    tiketAktif: sisaMs > 0,
    tiketSisaMs: sisaMs,
    tiketSisaMenit: Math.ceil(sisaMs / 60000),
    ruangText,
    papanSaya: sayaEntry
      ? { rank: sayaIdx + 1, menang: toNum(sayaEntry.mg), laga: toNum(sayaEntry.lg), kena: toNum(sayaEntry.kn) }
      : null
  };
}

/**
 * Selisih jam server vs lokal dari field `serverTime` GET /api/airsoft.
 */
export function serverClockOffset(serverTime: unknown, localNowMs: number): number {
  const s = typeof serverTime === "number" ? serverTime : Date.parse(String(serverTime || ""));
  if (!Number.isFinite(s)) return 0;
  const off = s - toNum(localNowMs);
  return Math.abs(off) < 1000 ? 0 : off;
}

/**
 * True bila tiket masih aktif tetapi sisa waktunya <= warnMinutes dan belum diingatkan.
 */
export function ticketAlertDue(sisaMs: number, warnMinutes: number, alreadyWarned: boolean): boolean {
  if (alreadyWarned) return false;
  const warnMs = Math.max(0, toNum(warnMinutes)) * 60000;
  return warnMs > 0 && sisaMs > 0 && sisaMs <= warnMs;
}

export function formatSisa(ms: number): string {
  const total = Math.max(0, Math.floor(toNum(ms) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Teks chip peluru: "12 / 30" atau "Mengisi…".
 */
export function parsePeluruText(text: unknown): PeluruInfo | null {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (/mengisi/i.test(t)) return { peluru: null, magasin: AIRSOFT_RULES.magasin, mengisi: true };
  const m = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (!m) return null;
  return { peluru: Number(m[1]), magasin: Number(m[2]), mengisi: false };
}

/**
 * Layar akhir laga: judul "Tim Merah menang!" / "Laga seri", skor "3 : 1".
 */
export function parseAkhir(titleText: unknown, skorText: unknown): AkhirInfo | null {
  const title = String(titleText || "");
  let mng: number | null = null;
  if (/seri/i.test(title)) mng = -1;
  else if (/merah/i.test(title)) mng = 0;
  else if (/biru/i.test(title)) mng = 1;
  const m = String(skorText || "").match(/(\d+)\s*:\s*(\d+)/);
  const sk: [number, number] | null = m ? [Number(m[1]), Number(m[2])] : null;
  if (mng === null && !sk) return null;
  return { mng, sk };
}

export function matchOutcome(mng: number | null, myTeam: 0 | 1 | null): string {
  if (mng === -1) return "seri";
  if ((mng === 0 || mng === 1) && (myTeam === 0 || myTeam === 1)) {
    return mng === myTeam ? "menang" : "kalah";
  }
  return "?";
}

/**
 * Tambah laga ke riwayat (terbaru di depan). Abaikan duplikat layar akhir yang sama dalam 90 detik.
 */
export function recordMatch(
  history: readonly AirsoftMatchEntry[],
  entry: AirsoftMatchEntry | null | undefined,
  max = HISTORY_MAX
): AirsoftMatchEntry[] {
  const list = Array.isArray(history) ? history.slice() : [];
  if (!entry || typeof entry !== "object") return list;
  const last = list[0];
  if (
    last &&
    last.mng === entry.mng &&
    JSON.stringify(last.sk) === JSON.stringify(entry.sk) &&
    Math.abs(toNum(entry.t) - toNum(last.t)) < 90000
  ) {
    return list;
  }
  list.unshift(entry);
  return list.slice(0, Math.max(1, max));
}

export function summarizeHistory(history: readonly Partial<AirsoftMatchEntry>[]): {
  menang: number;
  kalah: number;
  seri: number;
  lain: number;
  total: number;
  winRate: number;
} {
  const out = { menang: 0, kalah: 0, seri: 0, lain: 0, total: 0, winRate: 0 };
  for (const h of Array.isArray(history) ? history : []) {
    out.total++;
    if (h && h.hasil === "menang") out.menang++;
    else if (h && h.hasil === "kalah") out.kalah++;
    else if (h && h.hasil === "seri") out.seri++;
    else out.lain++;
  }
  const decided = out.menang + out.kalah;
  out.winRate = decided > 0 ? Math.round((out.menang / decided) * 100) : 0;
  return out;
}

/**
 * Arah relatif terhadap hadap pemain saat ini (airsoft: h = atan2(dz, dx), +Z = kanan).
 */
export function computeRelativeDirection(relAngle: number): string {
  const a = toNum(relAngle, 0);
  if (Math.abs(a) < Math.PI / 4) return "⬆ Depan";
  if (Math.abs(a) > (3 * Math.PI) / 4) return "⬇ Belakang";
  return a > 0 ? "➡ Kanan" : "⬅ Kiri";
}

/**
 * Pilih target terbaik: utamakan yang punya Line-of-Sight (LOS) dan dalam jarak tembak, lalu terdekat.
 */
export function selectBestTarget(
  targets: readonly AirsoftTarget3d[] | null | undefined,
  maxRange = AIRSOFT_RULES.jarakMaks
): AirsoftTarget3d | null {
  if (!Array.isArray(targets) || targets.length === 0) return null;
  const valid = targets.filter((t) => t && t.hidup !== false && toNum(t.dist, Infinity) <= maxRange);
  if (valid.length === 0) return null;
  const sorted = valid.slice().sort((a, b) => {
    if (Boolean(a.los) !== Boolean(b.los)) return a.los ? -1 : 1;
    return toNum(a.dist, Infinity) - toNum(b.dist, Infinity);
  });
  return sorted[0] ?? null;
}

/**
 * Putuskan aksi tempur otomatis dari snapshot 3D + konfigurasi.
 */
export function decideAirsoftCombat(
  snap3d: Partial<AirsoftSnapshot3d> | null | undefined,
  cfg: Partial<AirsoftConfig> = {}
): CombatDecision {
  if (!snap3d || !snap3d.ready || snap3d.st !== "main" || !snap3d.hidup || snap3d.fase === "siap") {
    return { action: "idle", target: null, reason: "siaga" };
  }
  if (cfg.autoReload && !snap3d.reloading && toNum(snap3d.peluru, 0) <= 0) {
    return { action: "reload", target: null, reason: "peluru_habis" };
  }
  const target = selectBestTarget(snap3d.targets, AIRSOFT_RULES.jarakMaks);
  if (!target) {
    return { action: "idle", target: null, reason: "tidak_ada_target" };
  }
  const zona: AimZone = cfg.aimZona === "kepala" ? "kepala" : "dada";
  if (cfg.autoAim && target.los) {
    if (cfg.autoShoot && !snap3d.reloading && toNum(snap3d.peluru, 0) > 0) {
      return { action: "aim_shoot", target, zona, reason: "tembak_los" };
    }
    return { action: "aim", target, zona, reason: "bidik_los" };
  }
  return { action: "idle", target, reason: target.los ? "manual" : "terhalang" };
}

/**
 * Baca keadaan halaman airsoft dari DOM.
 * `doc` cukup punya querySelector (memudahkan tes dengan objek palsu).
 */
export function readSnapshot(doc: DocumentLike | null | undefined): AirsoftDomSnapshot | null {
  if (!doc || typeof doc.querySelector !== "function") return null;
  const rootEl = doc.querySelector('[data-testid="airsoft"]');
  if (!rootEl) return null;
  const attr = (el: ElementLike | null, name: string): string | null =>
    el && typeof el.getAttribute === "function" ? el.getAttribute(name) : null;
  const text = (sel: string): string | null => {
    const el = doc.querySelector(sel);
    return el ? String(el.textContent || "").trim() : null;
  };
  const skor0 = text('[data-testid="airsoft-skor-0"]');
  const skor1 = text('[data-testid="airsoft-skor-1"]');
  const mine = doc.querySelector('[data-testid="airsoft-skor"] [data-saya]');
  const myTeamAttr = attr(mine, "data-tim");
  const akhirEl = doc.querySelector('[data-testid="airsoft-akhir"]');
  let akhir: AkhirInfo | null = null;
  if (akhirEl && typeof akhirEl.querySelector === "function") {
    const h2 = akhirEl.querySelector("h2");
    const b = akhirEl.querySelector("b");
    akhir = parseAkhir(h2 ? h2.textContent : "", b ? b.textContent : "");
  }
  const hitung = text('[data-testid="airsoft-hitung"] b');
  const sinyal = text('[data-testid="airsoft-sinyal"]');
  const sinyalMatch = sinyal ? sinyal.match(/(\d+)/) : null;
  return {
    tahap: attr(rootEl, "data-tahap") || "loket",
    st: attr(rootEl, "data-st"),
    fase: attr(rootEl, "data-fase"),
    skor: skor0 != null && skor1 != null ? [toNum(skor0), toNum(skor1)] : null,
    myTeam: myTeamAttr === "0" ? 0 : myTeamAttr === "1" ? 1 : null,
    waktu: text('[data-testid="airsoft-waktu"]'),
    peluru: parsePeluruText(text('[data-testid="airsoft-peluru"]')),
    sinyalMs: sinyalMatch ? toNullableNum(sinyalMatch[1]) : null,
    mulaiDetik: hitung != null ? toNullableNum(hitung) : null,
    menonton: text('[data-testid="airsoft-menonton"]'),
    latihan: text('[data-testid="airsoft-latihan-skor"] strong'),
    akhir
  };
}
