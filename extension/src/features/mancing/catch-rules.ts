// Klasifikasi lemparan yang gagal (umpan dimakan, tali putus, ikan lepas, tarik kail) untuk riwayat
// dan statistik. Murni: teks notifikasi game & detail event dioper pemanggil.

export type NoticeHint = "" | "putus" | "kendur" | "telat_sentak" | "lepas_cek" | "lepas_server" | "dimakan";

/** Notifikasi game di layar pancing (teks huruf kecil) → petunjuk penyebab kehilangan umpan. */
export function noticeHintFromText(text: string): NoticeHint {
  const t = text.toLowerCase();
  if (t.includes("talinya putus")) return "putus";
  if (t.includes("terlalu kendur")) return "kendur";
  if (t.includes("terlambat menyentak")) return "telat_sentak";
  if (t.includes("ikannya sudah lepas")) return "lepas_cek";
  if (t.includes("lepas di saat terakhir")) return "lepas_server";
  if (t.includes("umpan habis dimakan")) return "dimakan";
  return "";
}

export interface BaitLossInput {
  /** Alasan dari event game (mis. "dimakan", "putus", "kendur", "lepas_cek"). */
  reason: string;
  noticeHint: NoticeHint;
  /** Sumber event: "cek", "tarik", ... */
  source: string;
  berhasil: boolean | undefined;
  /** Tab sempat tersembunyi selama lemparan (penyebab telat yang umum). */
  hiddenHint: boolean;
  message: string;
}

export interface BaitLossLabel {
  /** Label riwayat (English, buatan extension) atau pesan game pendek apa adanya. */
  name: string;
  /** Kunci aksi riwayat yang disimpan (nilai lama dipertahankan; label tampil di MANCING_TEXT). */
  action: "Dimakan" | "Putus" | "Lepas" | "Batal";
}

/** Label kehilangan umpan buatan extension (tampil di Riwayat). */
export const LOSS_NAMES = {
  lineSnapped: "Line snapped",
  slack: "Fish escaped (slack line)",
  tabAsleep: "Fish escaped (tab asleep)",
  lateSentak: "Fish escaped (late Sentak)",
  lateCheck: "Fish escaped (late check)",
  server: "Fish escaped (server)",
  escaped: "Fish escaped",
  pulledIn: "Hook pulled in",
  umpanEaten: "Umpan eaten"
} as const;

export function classifyBaitLoss(input: BaitLossInput): BaitLossLabel {
  const reasonKey = (input.reason || "dimakan").toLowerCase();
  const { noticeHint, source, hiddenHint, message } = input;
  if (reasonKey.includes("putus") || noticeHint === "putus") return { name: LOSS_NAMES.lineSnapped, action: "Putus" };
  if (noticeHint === "kendur" || reasonKey.includes("kendur")) return { name: LOSS_NAMES.slack, action: "Lepas" };
  if (noticeHint === "telat_sentak" || reasonKey.includes("telat")) {
    return { name: hiddenHint ? LOSS_NAMES.tabAsleep : LOSS_NAMES.lateSentak, action: "Lepas" };
  }
  if (noticeHint === "lepas_cek" || reasonKey === "lepas_cek" || (source === "cek" && reasonKey !== "dimakan" && reasonKey !== "kosong")) {
    return { name: hiddenHint ? LOSS_NAMES.tabAsleep : LOSS_NAMES.lateCheck, action: "Lepas" };
  }
  if (noticeHint === "lepas_server" || (source === "tarik" && input.berhasil === true)) return { name: LOSS_NAMES.server, action: "Lepas" };
  if (reasonKey.includes("lepas") || reasonKey.includes("gagal")) {
    return { name: hiddenHint ? LOSS_NAMES.tabAsleep : LOSS_NAMES.escaped, action: "Lepas" };
  }
  if (reasonKey.includes("batal")) return { name: LOSS_NAMES.pulledIn, action: "Batal" };
  if (message && message.length <= 28) return { name: message, action: "Dimakan" }; // ui-text-allow: game notice text
  return { name: LOSS_NAMES.umpanEaten, action: "Dimakan" };
}

/** Detail event `ks_mancing_bait_lost` dari game-bridge (tidak tepercaya). */
export interface BaitLostDetail {
  id: string;
  reason: string;
  message: string;
  umpan: string;
  source: string;
  berhasil: boolean | undefined;
}

export function parseBaitLostDetail(detail: unknown): BaitLostDetail {
  const d = detail && typeof detail === "object" && !Array.isArray(detail) ? (detail as Record<string, unknown>) : {};
  const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  return {
    id: text(d.id),
    reason: typeof d.reason === "string" ? d.reason : "dimakan",
    message: typeof d.message === "string" ? d.message : "",
    umpan: text(d.umpan),
    source: text(d.source),
    berhasil: typeof d.berhasil === "boolean" ? d.berhasil : undefined
  };
}

/** Detail event `ks_mancing_cast_started`: jenis umpan & jumlah kail lemparan. */
export function parseCastStartedDetail(detail: unknown): { umpan: unknown; kail: unknown } {
  const d = detail && typeof detail === "object" && !Array.isArray(detail) ? (detail as Record<string, unknown>) : {};
  return { umpan: d.umpan, kail: d.kail };
}
