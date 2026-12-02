// Tampilan kartu "Mode Kapal" HUD mancing (panel Pilot: penumpang & ajakan terkirim; panel
// Numpang: status ikut kapal / ajakan masuk). Murni: menghitung HTML & visibilitas dari state kru
// yang dioper; content script menerapkannya ke DOM. Data kru dari /api/pancing/kru tidak tepercaya,
// jadi dinormalisasi lewat parseKruView dan setiap teks di-escape.
import { escapeHtml } from "../../shared/html.ts";
import { normName, summarizeCrew, type CrewSeat, type KruData } from "./crew.ts";

const rec = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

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
  badgeColor: string;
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
      const namaKapten = kapten?.nama || st.kaptenNama || "teman";
      const kapal = kapten?.namaKapal ? `${kapten.namaKapal.toLowerCase()} milik ` : "kapal ";
      const kursi = kapten?.kursi ? ` · kursi ${kapten.kursi}` : "";
      const lain = kapten && kapten.teman.length ? `<div>Juga di kapal: ${escapeHtml(kapten.teman.join(", "))}</div>` : "";
      html = `<div style="color:#4ade80;font-weight:700;">✓ Ikut ${escapeHtml(kapal)}${escapeHtml(namaKapten)}${escapeHtml(kursi)}</div>${lain}` +
        `<div style="color:#fbbf24;">⚠️ Jaga tab ini tetap terbuka.</div>` +
        `<button type="button" class="ks-tpl-btn" data-crew-action="turun-self" style="margin-top:4px;width:100%;">${busyId === "turun-self" ? "⏳" : "⬇️"} Turun ke perahuku</button>`;
      badgeText = "Di kapal teman";
      showNumpangPanel = true;
    } else if (st.hasAjakan || (kru && kru.ajakan.length)) {
      const dari = st.pengajak || kru?.ajakan[0]?.nama || "teman";
      html = `<div style="color:#fbbf24;font-weight:700;">📨 Ajakan in-game dari ${escapeHtml(dari)}...</div>`;
      badgeText = "Ada ajakan";
      showNumpangPanel = true;
    }
  } else if (kru?.kapten) {
    html = `<div style="color:#fbbf24;">Kamu sedang ikut kapal ${escapeHtml(kru.kapten.nama || "teman")}.</div>` +
      `<button type="button" class="ks-tpl-btn" data-crew-action="turun-self" style="margin-top:4px;width:100%;">⬇️ Turun ke perahuku</button>`;
    badgeText = "Sedang numpang";
    showPilotPanel = true;
  } else if (kru) {
    const sum = summarizeCrew(toKruData(kru), input.teman);
    badgeText = sum.used > 0 ? `Kru ${sum.used}/${sum.kursi}` : "";
    const row = (label: string, sub: string, action: string, id: string, btnLabel: string, disabled: boolean, nama: string): string =>
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:3px 0;border-top:1px solid rgba(255,255,255,0.05);">` +
      `<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b style="color:#e5e7eb;">${escapeHtml(label)}</b> <span style="color:#6b7280;">${escapeHtml(sub)}</span></span>` +
      `<button type="button" class="ks-tpl-btn" data-crew-action="${action}" data-crew-id="${escapeHtml(id)}" data-crew-nama="${escapeHtml(nama)}" style="padding:3px 8px;font-size:9.6px;"${disabled ? " disabled" : ""}>${busyId === `${action}:${id}` ? "⏳" : escapeHtml(btnLabel)}</button></div>`;
    // Tamu lobby sudah tampil (digabung) di daftar lobby: jangan diulang di sini
    const penLain = sum.penumpang.filter((p) => !input.lobbyNames.has(normName(p.nama)));
    const sentLain = sum.terkirim.filter((p) => !input.lobbyNames.has(normName(p.nama)));
    html += penLain.map((p) => row(`🪑 ${p.nama ?? ""}`, "di kapal", "turunkan", p.id ?? "", "Turunkan", !!busyId, p.nama ?? "")).join("");
    html += sentLain.map((p) => row(`⏳ ${p.nama ?? ""}`, "menunggu ACC in-game", "batal", p.id ?? "", "Batal", !!busyId, p.nama ?? "")).join("");
    showPilotPanel = Boolean(penLain.length || sentLain.length || input.error || input.friendNote);
  }
  const friendHtml = input.friendNote ? `<div style="color:#86efac;">${escapeHtml(input.friendNote)}</div>` : "";
  const errHtml = input.error ? `<div style="color:#fca5a5;">${escapeHtml(input.error)}</div>` : "";
  return {
    html: html + friendHtml + errHtml,
    badgeText,
    badgeColor: isNumpang ? "#38bdf8" : "#5eead4",
    showPilotPanel,
    showNumpangPanel,
    targetId: isNumpang ? "ks-crew-numpang-status" : "ks-crew-list"
  };
}
