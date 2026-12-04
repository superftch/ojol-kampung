// Alur klik bertahap di sheet game (toko umpan & kapal) sebagai fungsi async linear.
// Menggantikan rantai setTimeout bersarang: setiap langkah menunggu jeda natural lewat deps.pause(),
// sheet ditunggu sampai muncul (waitFor), dan sheet selalu ditutup di akhir. Keputusan (umpan mana,
// joran mana) ada di fungsi plan* murni; state & efek samping dimiliki pemanggil (content.ts).

import type { Tone } from "../../shared/hud-shell.ts";
import { GAME_SEL } from "./game-dom.ts";

export interface SheetActionDeps {
  /** Akar pencarian elemen game (document). */
  root: ParentNode;
  /** Klik natural; tidak melakukan apa pun bila elemen null/disabled. */
  click(el: HTMLElement | null | undefined): void;
  /** Tunggu satu jeda aksi natural. */
  pause(): Promise<void>;
  /** Tunggu ms milidetik. */
  sleep(ms: number): Promise<void>;
  /** Status HUD; tone dipilih pemanggil (tidak pernah diturunkan dari teks). */
  status(title: string, detail: string, tone?: Tone): void;
}

export type StopNotice = { title: string; detail: string; tone: Tone; state?: "stopped" | "completed" | "failed" };

const WAIT_POLL_MS = 100;
const WAIT_TIMEOUT_MS = 1500;

/** Jeda natural lalu tunggu elemen muncul (poll) hingga batas waktu; null bila tidak muncul. */
export async function waitFor<T extends Element>(
  deps: Pick<SheetActionDeps, "pause" | "sleep">,
  find: () => T | null,
  timeoutMs = WAIT_TIMEOUT_MS
): Promise<T | null> {
  await deps.pause();
  let waited = 0;
  let el = find();
  while (!el && waited < timeoutMs) {
    await deps.sleep(WAIT_POLL_MS);
    waited += WAIT_POLL_MS;
    el = find();
  }
  return el;
}

function enabled<T extends HTMLButtonElement>(el: T | null | undefined): T | null {
  return el && !el.disabled ? el : null;
}

/** Tutup sheet (bila tombol tutup ada) lalu beri jeda natural. */
export async function closeSheet(deps: SheetActionDeps, sheet: ParentNode): Promise<void> {
  await deps.pause();
  deps.click(sheet.querySelector<HTMLButtonElement>(GAME_SEL.tutup));
  await deps.pause();
}

/** Buka sheet lewat tombol pembuka, atau pakai sheet yang sudah terbuka. */
async function openSheet(deps: SheetActionDeps, sheetSel: string, openerSel: string): Promise<HTMLElement | null> {
  const existing = deps.root.querySelector<HTMLElement>(sheetSel);
  if (existing) return existing;
  const opener = deps.root.querySelector<HTMLButtonElement>(openerSel);
  if (!opener) return null;
  deps.click(opener);
  return waitFor(deps, () => deps.root.querySelector<HTMLElement>(sheetSel));
}

// ---------------------------------------------------------------------------
// Toko umpan
// ---------------------------------------------------------------------------

/** Pesan saat stok umpan ikan kecil habis (tidak dijual di toko game). */
// ui-text-allow: game item names
export const IKAN_KECIL_NOT_SOLD = "Ikan Kecil Hidup isn't sold in the shop. Pick Cacing, Udang or Cumi in Just go, or use Bait farm.";

/** Nama item umpan game (teks game, tidak diterjemahkan). */
export const BAIT_LABELS: Readonly<Record<string, string>> = {
  "umpan-ikan": "Ikan Kecil Hidup",
  "umpan-cacing": "Cacing Laut",
  "umpan-cumi": "Potongan Cumi",
  "umpan-udang": "Udang Hidup"
};

export interface BaitShopInput {
  /** Umpan yang dicek dulu di stok milik sendiri, berurutan. */
  ownedOrder: string[];
  /** Boleh membeli (permintaan & Auto Umpan aktif). */
  canBuy: boolean;
  /** Umpan yang dibeli bila stok milik sendiri kosong. */
  buyTarget: string;
  /** Umpan terpilih (untuk pesan stok habis). */
  selectedBait: string;
  isTernakMode: boolean;
  /** Beli paket 5 (bukan 10). */
  preferPack5: boolean;
  /** Stok cadangan dari API bila teks tombol tidak memuat "punya N". */
  apiStock(id: string): number;
}

export type BaitShopResult =
  | { kind: "no-shop" }
  | { kind: "equipped"; baitId: string }
  | { kind: "bought"; baitId: string; qty: number }
  | { kind: "stopped"; notice: StopNotice };

/** Stok umpan di toko dari teks tombol pilih ("punya 7"), fallback ke stok API. */
export function readShopBaitStock(sheet: ParentNode, id: string, apiStock: (id: string) => number): { btn: HTMLButtonElement | null; stok: number } {
  const btn = sheet.querySelector<HTMLButtonElement>(GAME_SEL.pilihUmpan(id));
  const m = (btn?.textContent || "").toLowerCase().match(/punya\s*(\d+)/i);
  return { btn, stok: m?.[1] ? parseInt(m[1], 10) : apiStock(id) };
}

/** Buka toko umpan, pasang umpan milik sendiri bila ada, atau (opt-in) beli paket lalu pasang. */
export async function runBaitShop(deps: SheetActionDeps, input: BaitShopInput): Promise<BaitShopResult> {
  const sheet = await openSheet(deps, GAME_SEL.toko, GAME_SEL.umpan);
  if (!sheet) return { kind: "no-shop" };

  for (const baitId of input.ownedOrder) {
    const info = readShopBaitStock(sheet, baitId, input.apiStock);
    if (enabled(info.btn) && info.stok > 0) {
      deps.status("Using Umpan you own", `Equipping ${BAIT_LABELS[baitId] || baitId} (${info.stok}) without buying more…`, "ok");
      deps.click(info.btn);
      await closeSheet(deps, sheet);
      return { kind: "equipped", baitId };
    }
  }

  if (!input.canBuy) {
    await closeSheet(deps, sheet);
    return {
      kind: "stopped",
      notice: {
        title: "Out of Umpan",
        detail: `You have no ${BAIT_LABELS[input.selectedBait] || "Umpan"} left and Auto Umpan is disabled. Enable Auto Umpan or buy more in the shop.`,
        tone: "warn",
        state: "stopped"
      }
    };
  }

  // Umpan ikan tidak dijual di toko (hanya dari hasil ternak).
  if (input.buyTarget === "umpan-ikan") {
    await closeSheet(deps, sheet);
    return {
      kind: "stopped",
      notice: {
        // ui-text-allow: game item name (Ikan Kecil Hidup)
        title: "Out of Ikan Kecil Hidup",
        detail: IKAN_KECIL_NOT_SOLD,
        tone: "warn",
        state: "stopped"
      }
    };
  }

  // Pilih paket jumlah.
  await deps.pause();
  const qtyButtons = Array.from(sheet.querySelectorAll<HTMLButtonElement>(GAME_SEL.qtyRadio));
  const btn10 = qtyButtons.find((b) => (b.textContent || "").trim() === "10");
  const btn5 = qtyButtons.find((b) => (b.textContent || "").trim() === "5");
  deps.click(input.preferPack5 && btn5 ? btn5 : btn10 ?? btn5);

  // Beli.
  await deps.pause();
  const btnBeli = enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.beliUmpan(input.buyTarget)));
  if (!btnBeli) {
    await closeSheet(deps, sheet);
    return {
      kind: "stopped",
      notice: { title: "Not enough koin", detail: "Not enough koin to buy Umpan automatically. Top up or buy Umpan yourself.", tone: "fail", state: "stopped" }
    };
  }
  const nama = input.buyTarget === "umpan-cacing" && input.isTernakMode
    ? "Cacing Laut (Bait farm)"
    : BAIT_LABELS[input.buyTarget] || "Umpan";
  deps.status("Buying Umpan…", `Buying ${nama}…`, "wait");
  deps.click(btnBeli);

  // Pasang umpan yang baru dibeli.
  await deps.pause();
  deps.click(sheet.querySelector<HTMLButtonElement>(GAME_SEL.pilihUmpan(input.buyTarget)));
  deps.status("Umpan equipped", `${nama} is ready.`, "ok");
  await closeSheet(deps, sheet);
  return { kind: "bought", baitId: input.buyTarget, qty: input.preferPack5 ? 5 : 10 };
}

// ---------------------------------------------------------------------------
// Sheet kapal: joran & pendingin
// ---------------------------------------------------------------------------

/** Buka sheet kapal pada tab joran; null (sheet sudah ditutup) bila gagal. */
async function openRodTab(deps: SheetActionDeps): Promise<HTMLElement | null> {
  const sheet = await openSheet(deps, GAME_SEL.kapal, GAME_SEL.bukaKapal);
  if (!sheet) return null;
  const tab = sheet.querySelector<HTMLButtonElement>(GAME_SEL.tabJoran);
  if (!tab) {
    await closeSheet(deps, sheet);
    return null;
  }
  deps.click(tab);
  await deps.pause();
  return sheet;
}

export interface RodCandidate { id: string; nama: string }

/** Pasang joran pertama yang tersedia dari daftar prioritas; null bila tidak ada / sheet gagal dibuka. */
export async function switchRod(deps: SheetActionDeps, candidates: ReadonlyArray<RodCandidate>): Promise<RodCandidate | null> {
  const sheet = await openRodTab(deps);
  if (!sheet) return null;
  let chosen: RodCandidate | null = null;
  for (const cand of candidates) {
    const btn = enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranPilih(cand.id)));
    if (btn) {
      deps.click(btn);
      chosen = cand;
      break;
    }
  }
  await closeSheet(deps, sheet);
  return chosen;
}

/** Joran yang layak dibeli, urut nilai tertinggi: Samudra -> Tonda -> Karang (bukan saat Ternak). */
export const UPGRADE_RODS: ReadonlyArray<RodCandidate & { ternakOk: boolean }> = [
  { id: "joran-samudra", nama: "Joran Samudra (2x Ikan Raksasa)", ternakOk: true },
  // ui-text-allow: game item name
  { id: "joran-tonda", nama: "Joran Tonda (1.8x Ikan Cepat)", ternakOk: true },
  { id: "joran-karang", nama: "Joran Karang (1.8x Ikan Karang)", ternakOk: false }
];

export interface UpgradeInput {
  isTernakMode: boolean;
  /** Id upgrade yang pernah gagal dibeli (jangan dicoba lagi). */
  failed: Readonly<Record<string, boolean>>;
  saldoKoin: number;
}

export interface UpgradeResult {
  /** Nama upgrade yang terpasang. */
  installed: string[];
  /** Id upgrade yang gagal dibeli (koin kurang). */
  failedId: string | null;
  /** Data profil perlu dimuat ulang (pendingin dibeli/dicek). */
  refetch: boolean;
}

/**
 * Pasang joran terbaik yang sudah dimiliki. Dengan skipTernakBad, joran karang dilewati saat Ternak.
 * Bila joran terbaik sudah aktif (aria-pressed="true"), tidak mengklik apa pun: jangan turun ke joran lebih rendah.
 */
export function equipBestOwnedRod(deps: Pick<SheetActionDeps, "click">, sheet: ParentNode, isTernakMode: boolean, skipTernakBad: boolean): void {
  for (const rod of UPGRADE_RODS) {
    if (skipTernakBad && isTernakMode && !rod.ternakOk) continue;
    const btn = enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranPilih(rod.id)));
    if (!btn) continue;
    if (btn.getAttribute("aria-pressed") !== "true") deps.click(btn);
    return;
  }
}

/** Beli joran paling bernilai yang terjangkau, atau pastikan joran terbaik aktif lalu beli pendingin. */
export async function runAutoUpgrade(deps: SheetActionDeps, input: UpgradeInput): Promise<UpgradeResult | null> {
  deps.status("Checking upgrades…", "Opening the Joran catalog…", "wait");
  const sheet = await openRodTab(deps);
  if (!sheet) return null;
  const result: UpgradeResult = { installed: [], failedId: null, refetch: false };

  const target = UPGRADE_RODS.find((rod) =>
    (rod.ternakOk || !input.isTernakMode) &&
    !input.failed[rod.id] &&
    enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranBeli(rod.id)))
  );

  if (target) {
    deps.status("Auto upgrade", `Buying ${target.nama}…`, "info");
    deps.click(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranBeli(target.id)));
    await deps.pause();
    const btnPilih = enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranPilih(target.id)));
    if (btnPilih) {
      deps.click(btnPilih);
      result.installed.push(target.nama);
    } else {
      // Pembelian gagal (mis. koin kurang): tandai agar tidak spam, pakai joran terbaik yang ada.
      result.failedId = target.id;
      equipBestOwnedRod(deps, sheet, input.isTernakMode, false);
    }
    await closeSheet(deps, sheet);
    return result;
  }

  equipBestOwnedRod(deps, sheet, input.isTernakMode, true);

  // Pendingin: tambah kapasitas tas bila joran bagus sudah dimiliki, sisakan koin untuk umpan cumi.
  const tabTambahan = sheet.querySelector<HTMLButtonElement>(GAME_SEL.tabTambahan);
  const hasGoodRod = UPGRADE_RODS.some((rod) => rod.ternakOk && enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.joranPilih(rod.id))));
  if (tabTambahan && hasGoodRod && input.saldoKoin >= 10 && !input.failed["pendingin"]) {
    await deps.pause();
    deps.click(tabTambahan);
    await deps.pause();
    const btnPendingin = enabled(sheet.querySelector<HTMLButtonElement>(GAME_SEL.beliPendingin));
    if (btnPendingin) {
      deps.status("Cooler box upgrade", "Adding Tas slots…", "info");
      deps.click(btnPendingin);
      result.installed.push("pendingin");
    }
    result.refetch = true;
  }
  await closeSheet(deps, sheet);
  return result;
}
