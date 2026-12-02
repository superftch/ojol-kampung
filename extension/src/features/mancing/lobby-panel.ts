// Tampilan tab "Lobby" HUD mancing: status server, undangan masuk, panel Host (kode, undang,
// daftar tamu + status kru in-game), dan panel tamu/daftar lobby. Hanya presentasi: state sesi
// milik content script, aturan di ./lobby-rules.ts. Data lobby berasal dari server lobby sehingga
// dinormalisasi (parseLobbyView) dan setiap teks di-escape sebelum masuk innerHTML.
import { escapeHtml } from "../../shared/html.ts";
import { normName } from "./crew.ts";
import { lobbyGuestSeats } from "./lobby-rules.ts";

export interface LobbyMemberView {
  name: string;
  accepted: boolean;
  aboard: boolean;
  waiting: boolean;
  invitedByHost: boolean;
  queuePos: number;
  /** Posisi kapal tamu yang dilaporkan ke lobby (untuk jemput & verifikasi), bila valid. */
  pos: { x: number; z: number } | null;
  /** Kecepatan jelajah kapal tamu (untuk titik temu jemput), bila dilaporkan. */
  speed: number | null;
}

/** Titik temu jemput yang ditetapkan Host untuk satu tamu. */
export interface LobbyMeetView {
  x: number;
  z: number;
  name: string;
}

export interface LobbyView {
  code: string;
  hostName: string;
  shipName: string;
  status: string;
  maxSeats: number;
  spot: { x: number; z: number } | null;
  members: LobbyMemberView[];
  passengers: string[];
  meet: LobbyMeetView | null;
}

const rec = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

function parsePoint(raw: unknown): { x: number; z: number } | null {
  const p = rec(raw);
  return p && typeof p.x === "number" && typeof p.z === "number" && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : null;
}

function parseMember(raw: unknown): LobbyMemberView | null {
  const m = rec(raw);
  if (!m) return null;
  return {
    name: text(m.name),
    accepted: Boolean(m.accepted),
    aboard: Boolean(m.aboard),
    waiting: Boolean(m.waiting),
    invitedByHost: Boolean(m.invitedByHost),
    queuePos: Number(m.queuePos) || 0,
    pos: parsePoint(m.pos),
    speed: typeof m.speed === "number" && Number.isFinite(m.speed) && m.speed > 0 ? m.speed : null
  };
}

/** Snapshot lobby dari server (REST/WebSocket) dalam bentuk aman untuk ditampilkan, atau null. */
export function parseLobbyView(raw: unknown): LobbyView | null {
  const l = rec(raw);
  if (!l) return null;
  const spot = rec(l.spot);
  return {
    code: text(l.code),
    hostName: text(l.hostName),
    shipName: text(l.shipName),
    status: text(l.status),
    maxSeats: Number(l.maxSeats) || 0,
    spot: spot && Number.isFinite(Number(spot.x)) && Number.isFinite(Number(spot.z)) ? { x: Number(spot.x), z: Number(spot.z) } : null,
    members: (Array.isArray(l.members) ? l.members : []).map(parseMember).filter((m): m is LobbyMemberView => m !== null),
    passengers: (Array.isArray(l.passengers) ? l.passengers : []).map(text),
    meet: parseMeet(l.meet)
  };
}

function parseMeet(raw: unknown): LobbyMeetView | null {
  const p = parsePoint(raw);
  const name = text(rec(raw)?.name).trim();
  return p && name ? { x: p.x, z: p.z, name } : null;
}

/** Titik temu untuk tamu `myName`, bila Host menetapkannya. */
export function meetFor(lobby: LobbyView | null, myName: string): LobbyMeetView | null {
  const meet = lobby?.meet;
  return meet && meet.name.trim().toLowerCase() === myName.trim().toLowerCase() ? meet : null;
}

export const parseLobbyList = (raw: unknown): LobbyView[] =>
  (Array.isArray(raw) ? raw : []).map(parseLobbyView).filter((l): l is LobbyView => l !== null);

/** Kursi tamu terpakai/kapasitas (aturan di lobbyGuestSeats). */
export const seatsOf = (l: LobbyView) => lobbyGuestSeats({ maxSeats: l.maxSeats, members: l.members, passengers: l.passengers });

export type LobbyServerStatus = "unknown" | "checking" | "connected" | "disconnected";

export interface CrewSeatView {
  id: string;
  nama: string;
}

/** Penumpang/ajakan terkirim dari /api/pancing/kru (tidak tepercaya). */
export function parseCrewSeats(raw: unknown): CrewSeatView[] {
  const out: CrewSeatView[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const p = rec(item);
    if (p) out.push({ id: text(p.id), nama: text(p.nama) });
  }
  return out;
}

export interface LobbyPanelState {
  active: boolean;
  role: "host" | "guest" | null;
  code: string;
  serverStatus: LobbyServerStatus;
  error: string | null;
  versionMismatch: boolean | null;
  lobby: LobbyView | null;
  scanned: LobbyView[];
}

export interface LobbyPanelInput {
  state: LobbyPanelState;
  socketOpen: boolean;
  myName: string;
  /** Nama perahu lain yang terlihat di laut (realtime game). */
  seaNames: string[];
  /** Nama teman (GET /api/pancing/kru?teman=1). */
  friendNames: string[];
  penumpang: CrewSeatView[];
  terkirim: CrewSeatView[];
  busyId: string | null;
  autoMancing: boolean;
}

export interface BadgeView {
  text: string;
  color: string;
}

export function lobbyOnline(state: LobbyPanelState, socketOpen: boolean): boolean {
  return state.active && (socketOpen || state.serverStatus !== "disconnected");
}

export function serverBadge(state: LobbyPanelState, socketOpen: boolean): BadgeView {
  if (lobbyOnline(state, socketOpen) || state.serverStatus === "connected") return { text: "🟢 Connected", color: "#4ade80" };
  if (state.serverStatus === "disconnected") return { text: "🔴 Disconnected", color: "#fca5a5" };
  if (state.serverStatus === "checking") return { text: "⏳ Checking...", color: "#fbbf24" };
  return { text: "⚪ Belum cek", color: "#9ca3af" };
}

export interface ConnModeView extends BadgeView {
  visible: boolean;
  title: string;
}

export function connModeView(state: LobbyPanelState, socketOpen: boolean): ConnModeView {
  const online = lobbyOnline(state, socketOpen);
  if (online && socketOpen) {
    return { visible: true, text: "⚡ realtime", color: "#4ade80", title: "Tersambung WebSocket: perubahan lobby langsung terkirim." };
  }
  if (online) {
    return { visible: true, text: "🔁 rest", color: "#fbbf24", title: "Realtime belum tersambung: memakai polling REST tiap 4 dtk (sambung ulang otomatis)." };
  }
  return { visible: false, text: "", color: "", title: "" };
}

const lower = (s: string): string => s.trim().toLowerCase();

/** Undangan Host yang belum diterima (hanya saat belum di lobby). */
export function pendingInvites(state: LobbyPanelState, myName: string): LobbyView[] {
  if (state.active) return [];
  const me = lower(myName);
  return state.scanned.filter((l) => l.members.some((m) => lower(m.name) === me && m.invitedByHost && !m.accepted));
}

export function renderInvitesHtml(invites: LobbyView[]): string {
  return invites.map((l) => {
    const full = seatsOf(l).full;
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:4px;padding:4px 6px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.4);border-radius:5px;">` +
      `<span style="color:#e0f2fe;">📨 Undangan dari <b>${escapeHtml(l.hostName)}</b> (${escapeHtml(l.code)})${full ? ` · <span style="color:#fbbf24;">penuh, kamu akan antre</span>` : ""}</span>` +
      `<span style="display:flex;gap:3px;">` +
      `<button type="button" data-lobby-accept-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="${full ? "Gabung antrean" : "Terima"}" style="padding:2px 7px;font-size:11px;background:#059669;color:#fff;">${full ? "Antre" : "✓"}</button>` +
      `<button type="button" data-lobby-reject-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Tolak" style="padding:2px 7px;font-size:11px;">✕</button></span></div>`;
  }).join("");
}

/** Kandidat undangan Host: perahu lain di laut yang belum ada di lobby (unik, bukan diri sendiri). */
export function inviteCandidates(seaNames: string[], myName: string, members: LobbyMemberView[]): string[] {
  const me = lower(myName);
  const memNames = new Set(members.map((m) => lower(m.name)));
  const seen = new Set<string>();
  return seaNames
    .map((n) => n.trim())
    .filter((nm) => {
      const key = nm.toLowerCase();
      if (!nm || key === me || memNames.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Isi panel Host saat lobby aktif: kode, kursi, undang, dan satu baris per tamu. */
export function renderHostInfoHtml(input: LobbyPanelInput, lobby: LobbyView): string {
  const { state, busyId } = input;
  const mems = lobby.members;
  const friendSet = new Set(input.friendNames.map(lower).filter(Boolean));
  const candidates = inviteCandidates(input.seaNames, input.myName, mems);
  const seats = seatsOf(lobby);
  const inviteHtml = seats.full
    ? `<div style="color:#fbbf24;margin-top:4px;">🚫 Kapal penuh (${seats.used}/${seats.cap} kursi tamu) · turunkan/batalkan tamu dulu untuk ACC lagi.</div>`
    : candidates.length
    ? `<div style="display:flex;gap:4px;margin-top:5px;">` +
      `<select id="ks-lobby-invite-select" style="flex:1;min-width:0;padding:3px 5px;font-size:11px;">` +
      candidates.map((nm) => {
        const isFriend = friendSet.has(nm.toLowerCase());
        return `<option value="${escapeHtml(nm)}">${escapeHtml(nm)} (${isFriend ? "di laut · teman" : "di laut · auto add"})</option>`;
      }).join("") +
      `</select>` +
      `<button type="button" id="ks-lobby-invite-btn" class="ks-tpl-btn" style="padding:3px 8px;font-size:11px;background:#0284c7;color:#fff;">📨 Undang</button></div>`
    : `<div style="color:#6b7280;margin-top:4px;">Belum ada warga lain terlihat di laut.</div>`;
  // Satu baris per tamu: status lobby digabung dengan status kru in-game (penumpang / ajakan terkirim)
  const penumpangByName = new Map(input.penumpang.map((p) => [normName(p.nama), p]));
  const terkirimByName = new Map(input.terkirim.map((p) => [normName(p.nama), p]));
  const rowWrap = (bg: string, inner: string, btns: string): string =>
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-top:4px;padding:3px 5px;background:${bg};border-radius:5px;">${inner}<span style="display:flex;gap:3px;">${btns}</span></div>`;
  const kickBtn = (nm: string, label = "✕", title = "Keluarkan dari lobby"): string =>
    `<button type="button" data-lobby-decide="reject" data-lobby-name="${nm}" class="ks-tpl-btn" title="${title}" style="padding:2px 6px;font-size:10px;">${label}</button>`;
  const crewBtn = (action: string, p: CrewSeatView, label: string): string =>
    `<button type="button" class="ks-tpl-btn" data-crew-action="${action}" data-crew-id="${escapeHtml(p.id)}" data-crew-nama="${escapeHtml(p.nama)}" style="padding:2px 6px;font-size:10px;"${busyId ? " disabled" : ""}>${busyId === `${action}:${p.id}` ? "⏳" : label}</button>`;
  const memHtml = mems.length
    ? mems.map((m) => {
        const nm = escapeHtml(m.name);
        const key = normName(m.name);
        const pen = penumpangByName.get(key);
        const sent = terkirimByName.get(key);
        if (pen || m.aboard) {
          return rowWrap("rgba(34,197,94,0.12)", `<span style="color:#4ade80;">🪑 <b>${nm}</b> · di kapal</span>`,
            (pen ? crewBtn("turunkan", pen, "Turunkan") : "") + kickBtn(nm));
        }
        if (sent) {
          return rowWrap("rgba(56,189,248,0.12)", `<span style="color:#7dd3fc;">📨 <b>${nm}</b> · ajakan in-game terkirim</span>`,
            crewBtn("batal", sent, "Batal") + kickBtn(nm));
        }
        if (m.accepted) {
          return rowWrap("rgba(56,189,248,0.12)", `<span style="color:#7dd3fc;">🚗 <b>${nm}</b> · dapat kursi (dijemput)</span>`, kickBtn(nm));
        }
        if (m.waiting) {
          return rowWrap("rgba(250,204,21,0.10)", `<span style="color:#fde047;">⏳ <b>${nm}</b> · antre #${m.queuePos || "?"}</span>`, kickBtn(nm));
        }
        if (m.invitedByHost) {
          return rowWrap("rgba(255,255,255,0.04)", `<span style="color:#fbbf24;">📨 <b>${nm}</b> · diundang (belum join)</span>`, kickBtn(nm, "Batal", "Batalkan undangan"));
        }
        return rowWrap("rgba(250,204,21,0.12)", `<span style="color:#fde047;">⏳ <b>${nm}</b> · minta gabung</span>`,
          (seats.full
            ? `<button type="button" class="ks-tpl-btn" disabled title="Kapal penuh" style="padding:2px 6px;font-size:10px;opacity:0.4;">✓</button>`
            : `<button type="button" data-lobby-decide="accept" data-lobby-name="${nm}" class="ks-tpl-btn" title="Terima" style="padding:2px 6px;font-size:10px;background:#059669;color:#fff;">✓</button>`) +
          kickBtn(nm));
      }).join("")
    : `<div style="color:#9ca3af;margin-top:4px;">Belum ada tamu. Undang teman atau bagikan kode di atas.</div>`;
  const meetHtml = lobby.meet
    ? `<div style="color:#5eead4;margin-top:4px;">🎯 Titik temu dengan <b>${escapeHtml(lobby.meet.name)}</b> · (${Math.round(lobby.meet.x)}, ${Math.round(lobby.meet.z)})</div>`
    : "";
  return `<div style="color:#4ade80;font-weight:700;">Kode: <span style="letter-spacing:1px;color:#facc15;">${escapeHtml(state.code)}</span> · Tamu (${mems.length}) · Kursi ${seats.used}/${seats.cap}</div>${meetHtml}${inviteHtml}${memHtml}`;
}

/** Panel tamu yang sudah bergabung ke lobby. */
export function renderJoinedGuestHtml(input: LobbyPanelInput, l: LobbyView): string {
  const me = lower(input.myName);
  const spot = l.spot ? ` · (${l.spot.x}, ${l.spot.z})` : "";
  const usedSlots = 1 + seatsOf(l).used;
  const maxSeats = l.maxSeats || 4;
  const shipTxt = l.shipName ? `${escapeHtml(l.shipName)} · ` : "";
  const myMem = l.members.find((m) => lower(m.name) === me);
  let stateMsg = `<div style="color:#fbbf24;">⏳ Mengambil kursi di lobby...</div>`;
  if (myMem?.aboard) {
    stateMsg = `<div style="color:#4ade80;">✓ Sudah naik kapal Host!</div>`;
  } else if (myMem?.accepted) {
    const meet = meetFor(l, input.myName);
    stateMsg = meet
      ? `<div style="color:#5eead4;">🎯 Dapat kursi! Bertemu Host di tengah · titik temu (${Math.round(meet.x)}, ${Math.round(meet.z)})</div>`
      : `<div style="color:#7dd3fc;">✓ Dapat kursi! Host menjemput (setelah selesai lemparan) · menunggu ajakan in-game...</div>`;
  } else if (myMem?.waiting) {
    stateMsg = `<div style="color:#fbbf24;">⏳ Kapal penuh · kamu antre #${myMem.queuePos || "?"} (otomatis dapat kursi saat ada yang turun)</div>`;
  } else if (myMem?.invitedByHost) {
    stateMsg = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;"><span style="color:#fde047;">📨 Undangan dari Host!</span><span style="display:flex;gap:3px;"><button type="button" data-lobby-accept-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Terima" style="padding:2px 7px;font-size:11px;background:#059669;color:#fff;">✓</button><button type="button" data-lobby-reject-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Tolak" style="padding:2px 7px;font-size:11px;">✕</button></span></div>`;
  }
  const mems = l.members;
  const guestListHtml = mems.length
    ? `<div style="margin-top:5px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.06);">` +
      `<div style="color:#9ca3af;font-weight:700;margin-bottom:2px;">Tamu (${mems.length}):</div>` +
      mems.map((m) => {
        const isMe = lower(m.name) === me;
        const badge = m.aboard ? "✓ di kapal" : m.accepted ? "🚗 dapat kursi" : m.waiting ? `⏳ antre #${m.queuePos || "?"}` : m.invitedByHost ? "📨 diundang" : "⏳ menunggu";
        const col = m.aboard ? "#4ade80" : m.accepted ? "#7dd3fc" : "#fbbf24";
        return `<div style="display:flex;justify-content:space-between;gap:4px;padding:2px 4px;margin-top:2px;background:rgba(255,255,255,0.04);border-radius:4px;">` +
          `<span style="color:#e5e7eb;"><b>${escapeHtml(m.name)}</b>${isMe ? " <span style=\"color:#9ca3af;\">(kamu)</span>" : ""}</span>` +
          `<span style="color:${col};">${badge}</span></div>`;
      }).join("") + `</div>`
    : "";
  const presetReminderHtml = !input.autoMancing
    ? `<div style="margin-top:4px;padding:4px 6px;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.35);border-radius:5px;color:#fde047;">💡 Pilih preset &amp; setting mancing, lalu klik <b>Mulai</b> (penjemputan jalan otomatis tanpa tunggu Mulai).</div>`
    : "";
  return `<div style="color:#4ade80;font-weight:700;">✓ Lobby ${escapeHtml(l.hostName)} [${escapeHtml(l.code)}]</div><div>${shipTxt}${usedSlots}/${maxSeats} slot · ${escapeHtml(l.status)}${spot}</div>${stateMsg}${presetReminderHtml}${guestListHtml}`;
}

export function renderLobbyListHtml(scanned: LobbyView[]): string {
  return `<div style="color:#7dd3fc;font-weight:700;margin-bottom:3px;">Daftar Lobby (${scanned.length}):</div>` +
    scanned.map((l) => {
      const seatInfo = seatsOf(l);
      const usedSlots = 1 + seatInfo.used;
      const maxSeats = l.maxSeats || 4;
      const shipTxt = l.shipName ? `${escapeHtml(l.shipName)} · ` : "";
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-top:3px;padding:3px 5px;background:rgba(255,255,255,0.04);border-radius:5px;">` +
        `<span>🧭 <b>${escapeHtml(l.hostName)}</b> (${escapeHtml(l.code)}) · ${shipTxt}${usedSlots}/${maxSeats} slot · ${escapeHtml(l.status)}</span>` +
        (seatInfo.full
          ? `<button type="button" data-lobby-pick="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Kapal penuh · gabung antrean (otomatis dapat kursi saat ada yang turun)" style="padding:2px 6px;font-size:11px;">Antre</button></div>`
          : `<button type="button" data-lobby-pick="${escapeHtml(l.code)}" class="ks-tpl-btn" style="padding:2px 6px;font-size:11px;">Join</button></div>`);
    }).join("");
}

/** Isi panel tamu: HTML (dengan data yang sudah di-escape) atau teks biasa. */
export type GuestInfoView = { html: string } | { text: string };

export function guestInfoView(input: LobbyPanelInput): GuestInfoView {
  const { state } = input;
  if (state.error && state.role !== "host") return { html: `<span style="color:#fca5a5;">⚠️ ${escapeHtml(state.error)}</span>` };
  if (state.active && state.role === "guest" && state.lobby) return { html: renderJoinedGuestHtml(input, state.lobby) };
  if (state.scanned.length > 0) return { html: renderLobbyListHtml(state.scanned) };
  if (state.serverStatus === "connected") return { text: "Daftar Lobby: belum ada lobby aktif saat ini." };
  return { text: "Daftar Lobby: klik 🔄 untuk cek server." };
}

interface PanelElement {
  textContent: string | null;
  innerHTML: string;
  value?: string;
  title: string;
  disabled?: boolean;
  style: { display: string; color: string; background: string; opacity: string };
}

export interface LobbyPanelRoot {
  getElementById(id: string): unknown;
}

const el = (root: LobbyPanelRoot, id: string) => root.getElementById(id) as PanelElement | null;

// HTML terakhir yang ditulis per elemen: render ulang dilewati bila sama, agar dropdown yang
// sedang dibuka / dipilih tidak ter-reset oleh snapshot lobby yang datang tiap beberapa detik.
const lastHtml = new WeakMap<object, string>();
function setHtml(target: PanelElement, html: string): boolean {
  if (lastHtml.get(target) === html && target.innerHTML !== "") return false;
  target.innerHTML = html;
  lastHtml.set(target, html);
  return true;
}
function setText(target: PanelElement, value: string): void {
  lastHtml.delete(target);
  target.textContent = value;
}

/** Tulis panel Host sambil mempertahankan pilihan dropdown "Undang" bila opsinya masih ada. */
function setHtmlKeepingSelect(root: LobbyPanelRoot, target: PanelElement, html: string, selectId: string): void {
  const before = el(root, selectId)?.value ?? "";
  if (!setHtml(target, html) || !before) return;
  const sel = el(root, selectId) as (PanelElement & { options?: ArrayLike<{ value: string }> }) | null;
  if (!sel || sel.value === undefined) return;
  const options = sel.options ? Array.from(sel.options) : [];
  if (options.length === 0 || options.some((o) => o.value === before)) sel.value = before;
}

/** Terapkan tampilan tab Lobby ke elemen HUD (id tetap: ks-lobby-*). */
export function renderLobbyPanel(root: LobbyPanelRoot, input: LobbyPanelInput): void {
  const { state, socketOpen } = input;
  const statusBadge = el(root, "ks-lobby-server-status");
  // Badge = status server; mode koneksi lobby (Realtime/REST) tampil sebagai teks kecil di bawahnya
  if (statusBadge) {
    const badge = serverBadge(state, socketOpen);
    statusBadge.title = "";
    statusBadge.textContent = badge.text;
    statusBadge.style.color = badge.color;
  }
  const connMode = el(root, "ks-lobby-conn-mode");
  if (connMode) {
    const mode = connModeView(state, socketOpen);
    connMode.style.display = mode.visible ? "" : "none";
    connMode.textContent = mode.text;
    if (mode.visible) connMode.style.color = mode.color;
    connMode.title = mode.title;
  }
  const hostBtn = el(root, "ks-lobby-host-btn");
  const hostInfo = el(root, "ks-lobby-host-info");
  const joinBtn = el(root, "ks-lobby-join-btn");
  const guestInfo = el(root, "ks-lobby-guest-info");
  const invitesEl = el(root, "ks-lobby-invites");

  if (invitesEl) {
    const invites = pendingInvites(state, input.myName);
    invitesEl.style.display = invites.length > 0 ? "block" : "none";
    setHtml(invitesEl, invites.length > 0 ? renderInvitesHtml(invites) : "");
  }

  const hosting = state.active && state.role === "host";
  if (hostBtn) {
    hostBtn.textContent = hosting ? `🔴 Tutup Lobby (${state.code})` : "🏠 Create Lobby";
    hostBtn.style.background = hosting ? "#dc2626" : "#0284c7";
    hostBtn.disabled = Boolean(state.versionMismatch && !hosting);
    hostBtn.style.opacity = hostBtn.disabled ? "0.5" : "1";
  }
  if (hostInfo) {
    if (state.error && state.role === "host") {
      hostInfo.style.display = "block";
      setHtml(hostInfo, `<span style="color:#fca5a5;">⚠️ ${escapeHtml(state.error)}</span>`);
    } else if (hosting && state.lobby) {
      hostInfo.style.display = "block";
      setHtmlKeepingSelect(root, hostInfo, renderHostInfoHtml(input, state.lobby), "ks-lobby-invite-select");
    } else {
      hostInfo.style.display = "none";
      setHtml(hostInfo, "");
    }
  }
  if (joinBtn) {
    const joined = state.active && state.role === "guest";
    joinBtn.textContent = joined ? "Putus" : "Join";
    joinBtn.style.background = joined ? "#dc2626" : "#059669";
    joinBtn.disabled = Boolean(state.versionMismatch && !joined);
    joinBtn.style.opacity = joinBtn.disabled ? "0.5" : "1";
  }
  // Host sedang membuka lobby: daftar lobby lain tidak relevan (tidak bisa Join), sembunyikan
  if (guestInfo) guestInfo.style.display = hosting ? "none" : "";
  if (guestInfo && !hosting) {
    const view = guestInfoView(input);
    if ("html" in view) setHtml(guestInfo, view.html);
    else setText(guestInfo, view.text);
  }
}
