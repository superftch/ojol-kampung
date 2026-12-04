// Format angka, mata uang, dan waktu untuk teks UI (docs/CONTENT-GUIDELINES.md §4). Murni (tanpa
// DOM/chrome), dipakai popup & HUD. Hanya untuk tampilan: jangan memakai hasilnya untuk hitungan.
//
// Kontrak satuan koin: setiap pemanggil memilih fungsi sesuai satuan sumbernya.
// - `formatKoin(koin)`        → nilai sudah dalam koin (mis. saldo/harga Mancing yang sudah dibagi).
// - `formatMilliKoin(milli)`  → nilai mentah server `*Milli` (milli-koin), dibagi 1000 persis.
// Tidak ada pembagian otomatis: salah memilih fungsi = salah 1000×, jadi pilih menurut asal data.

/** Penanda nilai tidak diketahui/tidak valid (en dash). */
export const UNKNOWN = "–";
/** Tanda minus tipografis untuk delta negatif. */
const MINUS = "−";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const numberFormats = new Map<string, Intl.NumberFormat>();
function fixed(value: number, decimals: number): string {
  const key = String(decimals);
  let nf = numberFormats.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    numberFormats.set(key, nf);
  }
  // -0 tidak boleh tampil sebagai "-0.00".
  return nf.format(Object.is(value, -0) ? 0 : value);
}

/** Konversi milli-koin server ke koin (÷1000 persis). Tidak valid → NaN. */
export function milliToKoin(milli: unknown): number {
  return isNum(milli) ? milli / 1000 : Number.NaN;
}

/** Angka biasa dengan pemisah ribuan en-US ("1,234" / "1,234.5"). Tidak valid → "–". */
export function formatNumber(value: unknown, decimals = 0): string {
  return isNum(value) ? fixed(value, decimals) : UNKNOWN;
}

/** "1,234.56 koin". Nilai dalam koin. Tidak valid → "– koin". */
export function formatKoin(koin: unknown, decimals = 2): string {
  return `${isNum(koin) ? fixed(koin, decimals) : UNKNOWN} koin`;
}

/** "1,234.56 koin" dari milli-koin server. */
export function formatMilliKoin(milli: unknown, decimals = 2): string {
  return formatKoin(milliToKoin(milli), decimals);
}

/** "+12.50 koin" / "−3.00 koin" / "+0.00 koin". Nilai dalam koin. */
export function formatKoinDelta(koin: unknown, decimals = 2): string {
  if (!isNum(koin)) return `${UNKNOWN} koin`;
  const digits = fixed(Math.abs(koin), decimals);
  // Negatif yang dibulatkan menjadi nol tampil "+0.00", bukan "−0.00".
  const sign = koin < 0 && /[1-9]/.test(digits) ? MINUS : "+";
  return `${sign}${digits} koin`;
}

/** Delta dari milli-koin server. */
export function formatMilliKoinDelta(milli: unknown, decimals = 2): string {
  return formatKoinDelta(milliToKoin(milli), decimals);
}

/** Ringkas untuk statistik sempit: "950 koin", "12.5K koin", "3.2M koin". Nilai dalam koin. */
export function formatKoinCompact(koin: unknown): string {
  if (!isNum(koin)) return `${UNKNOWN} koin`;
  const abs = Math.abs(koin);
  const sign = koin < 0 ? MINUS : "";
  if (abs >= 1_000_000) return `${sign}${trimZero(abs / 1_000_000)}M koin`;
  if (abs >= 1_000) return `${sign}${trimZero(abs / 1_000)}K koin`;
  return `${sign}${trimZero(abs)} koin`;
}
const trimZero = (v: number): string => fixed(v, 1).replace(/\.0$/, "");

/** "42%" dari nilai 0–100 (dibulatkan). Tidak valid → "–". */
export function formatPercent(percent: unknown): string {
  return isNum(percent) ? `${Math.round(percent)}%` : UNKNOWN;
}

/** "3/12". Salah satu tidak valid → "–". */
export function formatRatio(value: unknown, total: unknown): string {
  return isNum(value) && isNum(total) ? `${formatNumber(value)}/${formatNumber(total)}` : UNKNOWN;
}

/**
 * Durasi dari milidetik: "45s", "2m 05s", "1h 20m", "0s". Dibulatkan ke bawah per detik (sisa
 * waktu tidak pernah dilebih-lebihkan). Negatif → "0s"; tidak valid → "–".
 */
export function formatDuration(ms: unknown): string {
  if (!isNum(ms)) return UNKNOWN;
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

const WIB_TIME_ZONE = "Asia/Jakarta";
const clockFormats = new Map<string, Intl.DateTimeFormat>();
function clockParts(ms: number, timeZone: string | undefined, seconds: boolean): string {
  const key = `${timeZone ?? "local"}:${seconds}`;
  let df = clockFormats.get(key);
  if (!df) {
    // hourCycle h23: tengah malam = "00", bukan "24" (bug umum hour12:false).
    df = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}),
      hourCycle: "h23", ...(timeZone ? { timeZone } : {})
    });
    clockFormats.set(key, df);
  }
  return df.format(ms);
}

/** Jam server/WIB: "14:05 WIB" (selalu Asia/Jakarta, bukan zona perangkat). Tidak valid → "–". */
export function formatClockWib(ms: unknown, options: { seconds?: boolean } = {}): string {
  return isNum(ms) ? `${clockParts(ms, WIB_TIME_ZONE, Boolean(options.seconds))} WIB` : UNKNOWN;
}

let wibDayFormat: Intl.DateTimeFormat | null = null;
/** Tanggal kalender WIB "Tue, Dec 15" (selalu Asia/Jakarta). Tidak valid → "–". */
export function formatDayDateWib(ms: unknown): string {
  if (!isNum(ms)) return UNKNOWN;
  wibDayFormat ??= new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: WIB_TIME_ZONE });
  return wibDayFormat.format(ms);
}

/** Stempel log "HH:MM:SS" (24 jam, zona perangkat — kapan pengguna melihat kejadian). */
export function formatLogTime(ms: number = Date.now()): string {
  return isNum(ms) ? clockParts(ms, undefined, true) : "--:--:--";
}

/** Rentang jam WIB dengan en dash: "23:00–03:00 WIB". Masukan "HH:MM". */
export function formatTimeRangeWib(start: string, end: string): string {
  return `${start}–${end} WIB`;
}
