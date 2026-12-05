// Auto-Ojol: logika keputusan murni (penilaian order, kemudi, kebutuhan, SPBU) dan parser data
// tak tepercaya (localStorage, respons server, detail event ks_*). Tanpa DOM, chrome, atau efek
// samping saat import.

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Bilangan bulat acak di [min, max] (jeda "manusiawi" antar aksi, dipertahankan apa adanya). */
export function humanJitter(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

// ==========================================
// ORDER EVALUATION & DECISION ENGINE
// ==========================================

export interface ParsedOrderCard {
  readonly fareMilli: number;
  readonly distance: number;
  readonly isWarga: boolean;
}

export function parseOrderCardText(text: string): ParsedOrderCard {
  let fareMilli = 0;
  const fareRaw = text.match(/([\d.,]+)\s*koin/i)?.[1];
  if (fareRaw !== undefined) {
    const num = parseFloat(fareRaw.trim().replace(",", "."));
    if (!isNaN(num)) fareMilli = num < 100 ? Math.round(num * 1000) : Math.round(num);
  }

  let distance = 0;
  const distRaw = text.match(/(\d+)\s*petak/i)?.[1];
  if (distRaw !== undefined) distance = parseInt(distRaw, 10) || 0;

  const isWarga = /pesanan\s*warga|warga/i.test(text);
  return { fareMilli, distance, isWarga };
}

export interface OrderLike {
  readonly fareMilli?: number;
  readonly fare?: number;
  readonly distance?: number;
  readonly dist?: number;
  readonly warga?: boolean;
  readonly isWarga?: boolean;
}

export type OrderStrategy = "max_fare" | "time_efficiency";

export interface OrderEvalConfig {
  readonly strategy?: string;
  readonly preferWarga?: boolean;
}

export function evaluateOrders<T extends OrderLike>(
  orders: readonly T[],
  config: OrderEvalConfig = { strategy: "max_fare", preferWarga: true }
): T | null {
  if (!Array.isArray(orders) || orders.length === 0) return null;

  const strategy = config.strategy || "max_fare";
  const preferWarga = config.preferWarga !== undefined ? !!config.preferWarga : true;

  const scored = orders.map((order, index) => {
    const fare = typeof order.fareMilli === "number" ? order.fareMilli : (order.fare || 0);
    const dist = Math.max(1, typeof order.distance === "number" ? order.distance : (order.dist || 1));
    const isWarga = !!order.warga || !!order.isWarga;
    // Rasio koin per petak jarak tempuh (opsional untuk mode time_efficiency)
    const ratePerDist = fare / dist;
    // Estimasi waktu tempuh realistis: base overhead 15s (ambil + jemput + turun) + 4.5s per petak
    const koinPerSecond = fare / (15 + dist * 4.5);
    // Skor efisiensi waktu dengan preferensi pesanan warga (15% bonus)
    const timeScore = koinPerSecond * (preferWarga && isWarga ? 1.15 : 1.0);
    return { order, index, fare, dist, isWarga, ratePerDist, timeScore };
  });

  if (strategy === "time_efficiency") {
    scored.sort((a, b) => {
      if (Math.abs(b.timeScore - a.timeScore) > 0.05) return b.timeScore - a.timeScore;
      if (Math.abs(b.ratePerDist - a.ratePerDist) > 0.1) return b.ratePerDist - a.ratePerDist;
      if (preferWarga && a.isWarga !== b.isWarga) return a.isWarga ? -1 : 1;
      return a.dist - b.dist;
    });
  } else {
    // Default: "max_fare" — ambil ongkos paling besar tanpa batas jarak
    scored.sort((a, b) => {
      if (b.fare !== a.fare) return b.fare - a.fare;
      if (preferWarga && a.isWarga !== b.isWarga) return a.isWarga ? -1 : 1;
      return a.dist - b.dist;
    });
  }

  return scored[0]?.order ?? null;
}

// ==========================================
// MATEMATIKA RUTE MODE KENDARAI
// (bearing, checkpoint, kemudi sumbu jalan, anti-macet). Saat ini tidak dipanggil runtime
// content script; dipertahankan dari modul lama beserta tesnya.
// ==========================================

export interface RoutePoint { readonly x: number; readonly y: number }
export type RoadAxis = "vertical" | "horizontal" | "free" | "none";

export interface Checkpoint {
  readonly checkpoint: RoutePoint;
  readonly seg: number;
  readonly pA: RoutePoint;
  readonly pB: RoutePoint;
  readonly reachedEnd: boolean;
}

export interface RoadSteering {
  readonly aimX: number;
  readonly aimY: number;
  readonly bearing: number;
  readonly roadAxis: RoadAxis;
  readonly dx: number;
  readonly dy: number;
}

export function calculateBearing(curX: number, curY: number, targetX: number, targetY: number): number {
  return Math.atan2(targetX - curX, targetY - curY);
}

export function findActiveSegment(pts: readonly RoutePoint[], curX: number, curY: number, hintSeg = 0): { seg: number; off: number } {
  if (!Array.isArray(pts) || pts.length < 2) return { seg: 0, off: 0 };
  let bestSeg = Math.max(0, Math.min(hintSeg, pts.length - 2));
  let minOff = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const pA = pts[i];
    const pB = pts[i + 1];
    if (!pA || !pB) continue;
    const ux = pB.x - pA.x;
    const uy = pB.y - pA.y;
    const lenSq = ux * ux + uy * uy;
    const t = lenSq ? Math.max(0, Math.min(1, ((curX - pA.x) * ux + (curY - pA.y) * uy) / lenSq)) : 0;
    const off = Math.hypot(curX - (pA.x + ux * t), curY - (pA.y + uy * t));
    if (off < minOff - 1e-4) {
      minOff = off;
      bestSeg = i;
    }
  }
  return { seg: bestSeg, off: minOff };
}

export function getNextCheckpoint(pts: readonly RoutePoint[], curX: number, curY: number, hintSeg = 0, reachRadius = 0.45): Checkpoint | null {
  if (!Array.isArray(pts) || pts.length === 0) return null;
  const only = pts[0];
  if (pts.length === 1 && only) return { checkpoint: only, seg: 0, pA: only, pB: only, reachedEnd: true };

  const { seg: activeSeg } = findActiveSegment(pts, curX, curY, hintSeg);
  let targetSeg = activeSeg;
  let checkpoint = pts[targetSeg + 1];
  if (!checkpoint) return null;

  // Jika checkpoint tikungan saat ini sudah tercapai (radius <= 0.45) dan masih ada checkpoint berikutnya
  const distToCheckpoint = Math.hypot(checkpoint.x - curX, checkpoint.y - curY);
  const next = pts[targetSeg + 2];
  if (distToCheckpoint <= reachRadius && targetSeg + 1 < pts.length - 1 && next) {
    targetSeg += 1;
    checkpoint = next;
  }
  const pA = pts[targetSeg] ?? checkpoint;

  return {
    pA,
    pB: checkpoint,
    checkpoint,
    seg: targetSeg,
    reachedEnd: targetSeg >= pts.length - 2 && distToCheckpoint <= reachRadius
  };
}

export function calculateRoadSteering(pA: RoutePoint | null | undefined, pB: RoutePoint | null | undefined, curX: number, curY: number): RoadSteering {
  if (!pA || !pB) return { aimX: curX, aimY: curY, bearing: 0, roadAxis: "none", dx: 0, dy: 0 };

  // Arah dikunci ke checkpoint berikutnya (tengah jalan) pada sumbu jalan yang terdeteksi.
  const roadAxis: RoadAxis = Math.abs(pB.x - pA.x) < 0.1 ? "vertical" : Math.abs(pB.y - pA.y) < 0.1 ? "horizontal" : "free";
  const aimX = pB.x;
  const aimY = pB.y;
  const dx = aimX - curX;
  const dy = aimY - curY;
  return { aimX, aimY, bearing: Math.atan2(dx, dy), roadAxis, dx, dy };
}

export function findLookaheadWaypoint(pts: readonly RoutePoint[], curX: number, curY: number, startSeg = 0, minDistance = 1.5): RoutePoint | null {
  if (!Array.isArray(pts) || pts.length === 0) return null;
  const seg = Math.max(0, Math.min(startSeg, pts.length - 1));
  for (let idx = seg; idx < pts.length; idx++) {
    const pt = pts[idx];
    if (pt && Math.hypot(pt.x - curX, pt.y - curY) >= minDistance) return pt;
  }
  return pts[pts.length - 1] ?? null;
}

export function isArrivalReached(curX: number, curY: number, targetX: number, targetY: number, threshold = 1.4): boolean {
  return Math.hypot(targetX - curX, targetY - curY) <= threshold;
}

export function calculateAntiStuckNudge(dx: number, dy: number, step = 0.35, roadAxis: RoadAxis = "free"): { nudgeX: number; nudgeY: number } {
  if (roadAxis === "vertical") return { nudgeX: 0, nudgeY: Math.sign(dy || 1) * step };
  if (roadAxis === "horizontal") return { nudgeX: Math.sign(dx || 1) * step, nudgeY: 0 };
  const len = Math.hypot(dx, dy) || 1;
  return { nudgeX: (dx / len) * step, nudgeY: (dy / len) * step };
}

// ==========================================
// KEMUDI (MODE KENDARAI) STATE MACHINE
// ==========================================

export type KemudiAction = "stop_for_turn" | "putar" | "kiri" | "kanan" | "jalan" | "idle";

export interface KemudiParams {
  readonly walkNavTurn?: string | null;
  readonly gpsBannerText?: string;
  readonly kemudiGoOn?: boolean;
  readonly kemudiGoDisabled?: boolean;
  readonly isTunggu?: boolean;
  readonly hasKemudiPutar?: boolean;
  readonly hasKemudiKiri?: boolean;
  readonly hasKemudiKanan?: boolean;
  readonly hasKemudiGo?: boolean;
  readonly now?: number;
  readonly lastPutarTime?: number;
  readonly lastTurnTime?: number;
  readonly lastGoTime?: number;
}

export interface KemudiDecision {
  readonly action: KemudiAction;
  readonly reason: string;
}

export function determineKemudiAction(params: KemudiParams = {}): KemudiDecision {
  const {
    walkNavTurn = null,
    gpsBannerText = "",
    kemudiGoOn = false,
    kemudiGoDisabled = false,
    isTunggu = false,
    hasKemudiPutar = false,
    hasKemudiKiri = false,
    hasKemudiKanan = false,
    hasKemudiGo = false,
    now = Date.now(),
    lastPutarTime = 0,
    lastTurnTime = 0,
    lastGoTime = 0
  } = params;

  const bannerStr = typeof gpsBannerText === "string" ? gpsBannerText : "";
  const isPutar = walkNavTurn === "putar" || bannerStr.includes("Putar balik") || bannerStr.includes("di belakangmu");
  const isTurnKiri = walkNavTurn === "kiri" || bannerStr.includes("Belok kiri");
  const isTurnKanan = walkNavTurn === "kanan" || bannerStr.includes("Belok kanan");

  const distRaw = bannerStr.match(/dalam\s+(\d+)\s+petak/i)?.[1];
  const turnPetak = distRaw !== undefined ? parseInt(distRaw, 10) : null;

  // Belok kiri/kanan hanya dieksekusi saat di simpang (isTunggu), jarak <= 1 petak, atau tanpa info jarak
  const isTurnKiriNow = isTurnKiri && (isTunggu || turnPetak === null || turnPetak <= 1);
  const isTurnKananNow = isTurnKanan && (isTunggu || turnPetak === null || turnPetak <= 1);

  // Kebutuhan manuver arah (putar balik atau belok di simpang)
  const needsTurn = isPutar || isTurnKiriNow || isTurnKananNow || isTunggu;

  // 0. Game tidak mengeksekusi belok/putar saat kendaraan melaju: klik 'Berhenti' dulu,
  // tombol belok/putar dieksekusi pada tick berikutnya saat sudah berhenti.
  if (needsTurn && kemudiGoOn && !kemudiGoDisabled && hasKemudiGo && (now - lastGoTime > 600)) {
    return { action: "stop_for_turn", reason: "Stop auto-drive so the turn buttons can be used" };
  }
  // 1. Putar Balik jika arah rute berlawanan / di belakang
  if (isPutar && hasKemudiPutar && (now - lastPutarTime > 1000)) {
    return { action: "putar", reason: "U-turn required: destination is behind" };
  }
  // 2. Belok Kiri di persimpangan jalan
  if (isTurnKiriNow && hasKemudiKiri && (now - lastTurnTime > 800)) {
    return { action: "kiri", reason: "Turn left per route guidance or junction" };
  }
  // 3. Belok Kanan di persimpangan jalan
  if (isTurnKananNow && hasKemudiKanan && (now - lastTurnTime > 800)) {
    return { action: "kanan", reason: "Turn right per route guidance or junction" };
  }
  // 4. Di persimpangan menunggu pemilihan arah ("Pilih arah")
  if (isTunggu && (now - lastTurnTime > 800)) {
    if (hasKemudiKiri && isTurnKiri) return { action: "kiri", reason: "Pick left at the junction" };
    if (hasKemudiKanan && isTurnKanan) return { action: "kanan", reason: "Pick right at the junction" };
    if (hasKemudiKiri) return { action: "kiri", reason: "Pick left at the junction" };
    if (hasKemudiKanan) return { action: "kanan", reason: "Pick right at the junction" };
  }
  // 5. Mulai jalan cukup 1x saat diam (tidak saat melaju, disabled, atau perlu belok/putar)
  if (hasKemudiGo && !kemudiGoDisabled && !kemudiGoOn && !isTunggu && !isPutar && !isTurnKiriNow && !isTurnKananNow && (now - lastGoTime > 2000)) {
    return { action: "jalan", reason: "Start auto-drive (one click)" };
  }
  return { action: "idle", reason: "Driving, or no new steering action" };
}

// ==========================================
// AUTO-KEBUTUHAN & SPBU
// ==========================================

export type KebutuhanResource = "fuel" | "condition" | "data";

export interface KebutuhanBars {
  readonly bensin?: number;
  readonly kendaraan?: number;
  readonly kuota?: number;
  readonly fuel?: number;
  readonly condition?: number;
  readonly data?: number;
}

export interface KebutuhanThresholds {
  readonly minBensin?: number;
  readonly minKondisi?: number;
  readonly minKuota?: number;
}

export interface KebutuhanNeed {
  readonly resource: KebutuhanResource;
  readonly name: "bensin" | "kondisi" | "kuota";
  readonly current: number;
  readonly threshold: number;
  readonly priority: number;
}

export function evaluateKebutuhanRefill(bars: KebutuhanBars | null | undefined, config: KebutuhanThresholds = {}): KebutuhanNeed | null {
  if (!bars) return null;
  const minFuel = typeof config.minBensin === "number" ? config.minBensin : 20;
  const minCond = typeof config.minKondisi === "number" ? config.minKondisi : 25;
  const minData = typeof config.minKuota === "number" ? config.minKuota : 16;

  const fuel = typeof bars.bensin === "number" ? bars.bensin : (bars.fuel ?? 100);
  const cond = typeof bars.kendaraan === "number" ? bars.kendaraan : (bars.condition ?? 100);
  const data = typeof bars.kuota === "number" ? bars.kuota : (bars.data ?? 100);

  const needs: KebutuhanNeed[] = [];
  if (fuel <= minFuel) needs.push({ resource: "fuel", name: "bensin", current: fuel, threshold: minFuel, priority: (minFuel - fuel) + 10 });
  if (cond <= minCond) needs.push({ resource: "condition", name: "kondisi", current: cond, threshold: minCond, priority: (minCond - cond) + 8 });
  if (data <= minData) needs.push({ resource: "data", name: "kuota", current: data, threshold: minData, priority: (minData - data) + 12 });

  needs.sort((a, b) => b.priority - a.priority);
  return needs[0] ?? null;
}

const COMBUSTION_CARS = ["City car", "Pick-up", "Mobil keluarga", "Sedan mewah"];

export function spbuVehicleMatches(vehicleLabel: string, meterLabel: string, family: string | null): boolean {
  const name = vehicleLabel.trim().replace(/\s*·\s*didorong$/, "");
  const fuel = meterLabel.trim();
  if (name === "Mobil listrik") {
    return family === "mobil" && /^Baterai\b/.test(fuel) && /\bSPKLU\b/.test(fuel);
  }
  const combustion = (family === "motor" && /^Motor\b/.test(name))
    || (family === "mobil" && COMBUSTION_CARS.includes(name));
  return combustion && /^Bensin\b/.test(fuel) && /\bPertalite\b/.test(fuel);
}

export function spbuRefillQuote(meterLabel: string, buttonLabel: string, threshold: number): boolean {
  const current = meterLabel.match(/^(?:Bensin|Baterai)\s+(\d+(?:,\d+)?)\s+dari 100 poin\b/)?.[1];
  const quote = buttonLabel.trim().match(/^Isi\s+(\d+(?:,\d+)?)\s+poin\s*[·•]\s*(\d+(?:,\d+)?)\s+koin$/);
  const pointsRaw = quote?.[1];
  const priceRaw = quote?.[2];
  if (current === undefined || pointsRaw === undefined || priceRaw === undefined) return false;
  const number = (text: string): number => Number(text.replace(",", "."));
  const fuel = number(current);
  const points = number(pointsRaw);
  const price = number(priceRaw);
  return fuel <= threshold && points >= 1 && Math.abs(fuel + points - 100) <= .02
    && price > 0 && price <= 2 && Math.abs(price - points * .02) <= .0011;
}

// ==========================================
// KONFIGURASI & STATISTIK TERSIMPAN (localStorage, tak tepercaya)
// ==========================================

export interface OjolConfig {
  autoOjol: boolean;
  mode: string;
  strategy: OrderStrategy;
  preferWarga: boolean;
  autoKebutuhan: boolean;
  minBensin: number;
  minKondisi: number;
  minKuota: number;
  humanJitter: boolean;
  retry409Seconds: number;
  maxNarikMenitHarian: number;
}

export function defaultOjolConfig(): OjolConfig {
  return {
    autoOjol: false,
    mode: "kendara",             // Khusus Mode Kendarai (3D Jalan Sendiri)
    strategy: "max_fare",        // Ambil ongkos paling besar (Max Omzet)
    preferWarga: true,
    autoKebutuhan: true,         // Otomatis beli bensin, bengkel, & kuota saat kritis
    minBensin: 20,               // Refill jika bensin <= 20%
    minKondisi: 25,              // Servis jika kondisi <= 25%
    minKuota: 16,                // Topup jika kuota <= 16%
    humanJitter: true,
    retry409Seconds: 9,
    maxNarikMenitHarian: 840
  };
}

const BOOL_KEYS = ["autoOjol", "preferWarga", "autoKebutuhan", "humanJitter"] as const;
const NUM_KEYS = ["minBensin", "minKondisi", "minKuota", "retry409Seconds", "maxNarikMenitHarian"] as const;

/**
 * Konfigurasi dari JSON tersimpan: hanya kunci dikenal dengan tipe benar yang dipakai, sisanya
 * bawaan. Strategi selalu "max_fare" (seperti sebelumnya, nilai tersimpan diabaikan).
 */
export function parseOjolConfig(raw: unknown): OjolConfig {
  const config = defaultOjolConfig();
  if (!isObject(raw)) return config;
  for (const key of BOOL_KEYS) {
    const v = raw[key];
    if (typeof v === "boolean") config[key] = v;
  }
  for (const key of NUM_KEYS) {
    const v = raw[key];
    if (isFiniteNumber(v)) config[key] = v;
  }
  if (typeof raw.mode === "string") config.mode = raw.mode;
  // Sama dengan Auto Ojol web: selama Auto Ojol jalan, Bensin/Mesin/Kuota selalu diisi (tidak bisa dimatikan).
  config.autoKebutuhan = true;
  return config;
}

export interface OjolSavedStats {
  readonly ordersCompleted: number;
  readonly totalEarnedKoin: number;
}

export function parseOjolStats(raw: unknown): OjolSavedStats {
  if (!isObject(raw)) return { ordersCompleted: 0, totalEarnedKoin: 0 };
  return {
    ordersCompleted: isFiniteNumber(raw.ordersCompleted) ? raw.ordersCompleted : 0,
    totalEarnedKoin: isFiniteNumber(raw.totalEarnedKoin) ? raw.totalEarnedKoin : 0
  };
}

/** JSON.parse yang tidak melempar; null bila teks kosong/rusak. */
export function parseJsonSafe(text: string | null): unknown {
  if (!text) return null;
  try { return JSON.parse(text) as unknown; } catch { return null; }
}

// ==========================================
// RESPONS SERVER & DETAIL EVENT (tak tepercaya)
// ==========================================

export interface OjolBars {
  readonly bensin: number;
  readonly kondisi: number;
  readonly kuota: number;
}

export interface OjolSnapshot {
  readonly bars: OjolBars;
  readonly vehicle: string | null;
  readonly hasTrip: boolean;
  readonly narikMenit: number | null;
  readonly narikMaksMenit: number | null;
}

/** Nilai meter untuk tampilan: null = belum/tidak diketahui (bukan 100). Lihat ojolDisplayBars. */
export interface OjolDisplayBars {
  readonly bensin: number | null;
  readonly kondisi: number | null;
  readonly kuota: number | null;
}

export const UNKNOWN_OJOL_BARS: OjolDisplayBars = { bensin: null, kondisi: null, kuota: null };

/**
 * Meter dari respons GET /api/ojol untuk TAMPILAN saja (OJL-X03): nilai yang tidak dikirim server tetap
 * null sehingga HUD menampilkan "–", bukan 100% rekaan. Keputusan isi ulang tetap memakai
 * parseOjolSnapshot (cadangan 100 tidak diubah). null bila tidak ada objek `bars`.
 */
export function ojolDisplayBars(data: unknown): OjolDisplayBars | null {
  if (!isObject(data) || !isObject(data.bars)) return null;
  const bars = data.bars;
  const bar = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { bensin: bar(bars.bensin), kondisi: bar(bars.kendaraan), kuota: bar(bars.kuota) };
}

/** Respons GET /api/ojol; null bila tidak ada objek `bars`. */
export function parseOjolSnapshot(data: unknown): OjolSnapshot | null {
  if (!isObject(data) || !isObject(data.bars)) return null;
  const bars = data.bars;
  const bar = (v: unknown): number => (typeof v === "number" ? v : 100);
  return {
    bars: { bensin: bar(bars.bensin), kondisi: bar(bars.kendaraan), kuota: bar(bars.kuota) },
    vehicle: typeof data.vehicle === "string" ? data.vehicle : null,
    hasTrip: Boolean(data.trip),
    narikMenit: typeof data.narikMenit === "number" ? data.narikMenit : null,
    narikMaksMenit: typeof data.narikMaksMenit === "number" ? data.narikMaksMenit : null
  };
}

export interface NavTick {
  readonly hasRoute: boolean;
  readonly distToFinal: number | null;
  /** false bila pathfinder tidak menemukan jalan ke tujuan (bawaan true bila tidak dikirim). */
  readonly connected: boolean;
  /** Kendali game memakai joystik: kemudi bawaan mati sehingga auto-pilot tidak bisa membelok. */
  readonly needsTombol: boolean;
}

/** Detail `ks_ojol_nav_tick` dari dunia halaman; hanya bidang yang dipakai HUD. */
export function parseNavTick(detail: unknown): NavTick | null {
  if (!isObject(detail)) return null;
  return {
    hasRoute: detail.hasRoute === true,
    distToFinal: isFiniteNumber(detail.distToFinal) ? detail.distToFinal : null,
    connected: detail.connected !== false,
    needsTombol: detail.needsTombol === true
  };
}

/** Teks status untuk sisa jarak rute selama mengemudi. */
export function describeRemaining(nav: NavTick | null, bannerText: string | null): string {
  if (nav && nav.distToFinal !== null) return `(${Math.round(nav.distToFinal)} tiles left)`;
  if (bannerText !== null) {
    // Teks banner GPS dari game ("sisa 9 petak"); hanya angkanya yang dipakai ulang.
    const segment = bannerText.trim().split("·")[1] ?? "";
    const tiles = segment.match(/(\d+)\s*petak/i)?.[1]; // ui-text-allow: game DOM text
    return tiles ? `(${tiles} tiles left)` : "(following the route)";
  }
  return "";
}
