// Tampilan kartu "Mode Kapal" HUD mancing (panel Pilot: penumpang & ajakan terkirim; panel
// Numpang: status ikut kapal / ajakan masuk). Murni: menghitung HTML & visibilitas dari state kru
// yang dioper; content script menerapkannya ke DOM. Data kru dari /api/pancing/kru tidak tepercaya,
// jadi dinormalisasi lewat parseKruView dan setiap teks di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { TONE_ICON, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import { normName, summarizeCrew, type CrewSeat, type KruData } from "./crew.ts";

const rec = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** Label tombol kru (dipakai juga panel Lobby). */
export const CREW_TEXT = {
  /** Penumpang turun dari kapal teman ke perahu sendiri. */
  leaveBoat: "Back to my boat",
  /** Kapten menurunkan penumpang. */
  dropOff: "Drop off",
  /** Kapten membatalkan ajakan in-game yang belum dijawab. */
  cancelInvite: "Cancel invite"
} as const;

/**
 * Baris bertone untuk markup panel: ikon tone (dekoratif) + isi. `innerHtml` HARUS sudah di-escape
 * pemanggil. Warna lewat `data-tone-text`/`data-tone` (hud.css), bukan style inline.
 */
export const toneMarkup = (tag: "div" | "span", innerHtml: string, tone?: Tone, cls = ""): string =>
  `<${tag}${cls ? ` class="${cls}"` : ""} data-tone-text${tone ? ` data-tone="${tone}"` : ""}>` +
  `${tone ? icon(TONE_ICON[tone], { size: "sm" }) : ""}<span>${innerHtml}</span></${tag}>`;

/** Tombol aksi kru: saat permintaannya berjalan tampil ikon memuat + aria-busy; label teks tetap. */
export const crewActionButton = (attrs: string, label: string, busy: boolean, disabled: boolean): string =>
  `<button type="button" class="ks-tpl-btn${busy ? " kp-with-icon" : ""}" ${attrs}${busy ? ' aria-busy="true"' : ""}${disabled ? " disabled" : ""}>` +
  `${busy ? icon("loading", { size: "sm" }) : ""}${escapeHtml(label)}</button>`;

export interface KaptenView {
  nama: string;
  namaKapal: string;
  kursi: string;
  teman: string[];
}

export interface KruView {
  kapten: KaptenView | null;
  penumpang: Array<{ id: string; nama: string }>;
  terkirim: Array<{ id: string; nama: string }>;
  ajakan: Array<{ nama: string }>;
  kursi: number;
  namaKapal: string;
  /** Nama pemain sendiri (`saya.nama` atau `nama`). */
  sayaNama: string;
}

function seats(raw: unknown): Array<{ id: string; nama: string }> {
  const out: Array<{ id: string; nama: string }> = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const p = rec(item);
    if (p) out.push({ id: text(p.id), nama: text(p.nama) });
  }
  return out;
}

/** Respons kru (GET /api/pancing/kru → `kru`) dalam bentuk aman untuk ditampilkan, atau null. */
export function parseKruView(raw: unknown): KruView | null {
  const k = rec(raw);
  if (!k) return null;
  const kap = rec(k.kapten);
  return {
    kapten: kap
      ? {
          nama: text(kap.nama),
          namaKapal: text(kap.namaKapal),
          kursi: text(kap.kursi),
          teman: (Array.isArray(kap.teman) ? kap.teman : []).map(text).filter(Boolean)
        }
      : null,
    penumpang: seats(k.penumpang),
    terkirim: seats(k.terkirim),
    ajakan: (Array.isArray(k.ajakan) ? k.ajakan : []).map((a) => ({ nama: text(rec(a)?.nama) })),
    kursi: Number(k.kursi) || 0,
    namaKapal: text(k.namaKapal),
    sayaNama: text(rec(k.saya)?.nama) || text(k.nama)
  };
}

/** Status Numpang yang dibaca dari DOM game (lihat readNumpangState di ./crew.ts). */
export interface NumpangView {
  aboard: boolean;
  kaptenNama: string;
  hasAjakan: boolean;
  pengajak: string;
}

export interface CrewPanelInput {
  crewMode: string;
  readNumpang: () => NumpangView;
  kru: KruView | null;
  teman: unknown;
  busyId: string | null;
  error: string | null;
  friendNote: string;
  /** Nama tamu lobby (dinormalisasi) saat menjadi Host: sudah tampil di daftar lobby. */
  lobbyNames: Set<string>;
}

export interface CrewPanelView {
  html: string;
  badgeText: string;
  /** Tone badge kru (warna lewat data-tone di HUD). */
  badgeTone: Tone;
  showPilotPanel: boolean;
  showNumpangPanel: boolean;
  /** id elemen tujuan innerHTML. */
  targetId: "ks-crew-numpang-status" | "ks-crew-list";
}

const toKruData = (kru: KruView): KruData => {
  const out: KruData = {
    penumpang: kru.penumpang.map((p): CrewSeat => ({ id: p.id, nama: p.nama })),
    terkirim: kru.terkirim.map((p): CrewSeat => ({ id: p.id, nama: p.nama })),
    kursi: kru.kursi
  };
  if (kru.namaKapal) out.namaKapal = kru.namaKapal;
  return out;
};

export function buildCrewPanel(input: CrewPanelInput): CrewPanelView {
  const isNumpang = input.crewMode === "numpang";
  const { kru, busyId } = input;
  let html = "";
  let badgeText = "";
  let showPilotPanel = false;
  let showNumpangPanel = false;
  if (isNumpang) {
    const st = input.readNumpang();
    const kapten = kru?.kapten ?? null;
    if (kapten || st.aboard) {
      const namaKapten = kapten?.nama || st.kaptenNama || "";
      const owner = namaKapten ? `${escapeHtml(namaKapten)}'s` : "a friend's";
      const kapal = kapten?.namaKapal ? ` ${escapeHtml(kapten.namaKapal)}` : " boat";
      const kursi = kapten?.kursi ? ` · seat ${escapeHtml(kapten.kursi)}` : "";
      const lain = kapten && kapten.teman.length ? `<div>Also aboard: ${escapeHtml(kapten.teman.join(", "))}</div>` : "";
      html = toneMarkup("div", `<b>Aboard ${owner}${kapal}${kursi}</b>`, "ok") + lain +
        toneMarkup("div", "Keep this tab open.", "warn") +
        `<div class="ks-hud__divider">${crewActionButton('data-crew-action="turun-self" style="width:100%"', CREW_TEXT.leaveBoat, busyId === "turun-self", false)}</div>`;
      badgeText = "On a friend's boat";
      showNumpangPanel = true;
    } else if (st.hasAjakan || (kru && kru.ajakan.length)) {
      const dari = st.pengajak || kru?.ajakan[0]?.nama || "";
      html = toneMarkup("div", `<b>In-game invite from ${dari ? escapeHtml(dari) : "a friend"}…</b>`, "info");
      badgeText = "Invite received";
      showNumpangPanel = true;
    }
  } else if (kru?.kapten) {
    html = toneMarkup("div", `You're aboard ${kru.kapten.nama ? `${escapeHtml(kru.kapten.nama)}'s` : "a friend's"} boat.`, "warn") +
      `<div class="ks-hud__divider">${crewActionButton('data-crew-action="turun-self" style="width:100%"', CREW_TEXT.leaveBoat, busyId === "turun-self", false)}</div>`;
    badgeText = "Riding along";
    showPilotPanel = true;
  } else if (kru) {
    const sum = summarizeCrew(toKruData(kru), input.teman);
    badgeText = sum.used > 0 ? `Crew ${sum.used}/${sum.kursi}` : "";
    const row = (label: string, sub: string, tone: Tone, action: string, id: string, btnLabel: string, disabled: boolean, nama: string): string =>
      `<div class="ks-hud__row ks-hud__divider">` +
      toneMarkup("span", `<b>${escapeHtml(label)}</b> <span class="ks-hud__tone-muted">${escapeHtml(sub)}</span>`, tone, "ks-hud__ellipsis") +
      crewActionButton(`data-crew-action="${action}" data-crew-id="${escapeHtml(id)}" data-crew-nama="${escapeHtml(nama)}"`, btnLabel, busyId === `${action}:${id}`, disabled) +
      `</div>`;
    // Tamu lobby sudah tampil (digabung) di daftar lobby: jangan diulang di sini
    const penLain = sum.penumpang.filter((p) => !input.lobbyNames.has(normName(p.nama)));
    const sentLain = sum.terkirim.filter((p) => !input.lobbyNames.has(normName(p.nama)));
    html += penLain.map((p) => row(p.nama ?? "", "aboard", "ok", "turunkan", p.id ?? "", CREW_TEXT.dropOff, !!busyId, p.nama ?? "")).join("");
    html += sentLain.map((p) => row(p.nama ?? "", "waiting to accept in-game", "wait", "batal", p.id ?? "", CREW_TEXT.cancelInvite, !!busyId, p.nama ?? "")).join("");
    showPilotPanel = Boolean(penLain.length || sentLain.length || input.error || input.friendNote);
  }
  const friendHtml = input.friendNote ? toneMarkup("div", escapeHtml(input.friendNote), "ok") : "";
  const errHtml = input.error ? toneMarkup("div", escapeHtml(input.error), "fail") : "";
  return {
    html: html + friendHtml + errHtml,
    badgeText,
    badgeTone: isNumpang ? "info" : "ok",
    showPilotPanel,
    showNumpangPanel,
    targetId: isNumpang ? "ks-crew-numpang-status" : "ks-crew-list"
  };
}
