// Controller lobby mancing (Pilot <-> Numpang lewat server lobby): state sesi, heartbeat REST /
// WebSocket, dan aksi Host/tamu. Aturan murni di ./lobby-rules.ts, transport di ./lobby-transport.ts.
// Semua akses chrome.*, DOM game, dan state fitur lain disuntikkan lewat deps oleh content.ts.
import type { Disposer, Lifecycle } from "../../shared/lifecycle.ts";
import { parseMeNickname, rec, str } from "./api.ts";
import { getVisibleBoatNames, normName, type Teman } from "./crew.ts";
import type { KruView } from "./crew-panel.ts";
import type { GameApi } from "./game-api.ts";
import { LOBBY_PROTOCOL_VERSION } from "./lobby-protocol.ts";
import {
  DEFAULT_LOBBY_SERVER, LOBBY_HEARTBEAT_MS, LOBBY_SERVER_KEY, LOBBY_SESSION_KEY, buildGuestHeartbeatPayload,
  buildHostHeartbeatPayload, heartbeatDue, interpretGuestHeartbeat, interpretHostHeartbeat, interpretLobbyScan,
  isStaleSnapshot, lobbyNotices, lobbyWsAuthMessage, lobbyWsUrl, newInviteCodes, normalizeLobbyBaseUrl,
  parseLobbyResponseData, parseLobbySession, responseError, serializeLobbySession, snapshotVersion,
  type HeartbeatContext, type LobbyNotice, type LobbyResponse, type LobbyRole, type LobbySession, type LobbySnapshot,
  type SnapshotVersion
} from "./lobby-rules.ts";
import { createLobbyRestClient, createLobbySocket, type LobbyRequestSender, type LobbySocketDeps } from "./lobby-transport.ts";
import { parseLobbyList, parseLobbyView, pendingInvites, type LobbyMemberView, type LobbyServerStatus, type LobbyView } from "./lobby-panel.ts";
import type { Tone } from "../../shared/hud-shell.ts";
import type { LiveShip, PancingProfile } from "./profile.ts";
import type { createDefaultMancingConfig } from "./settings.ts";

const NAME_MISSING_RESUME = "Couldn't read your game profile name. Reload the page to continue the lobby.";
const NAME_MISSING_RETRY = "Couldn't read your game profile name. Reload the page, then try again.";
const JOINED_TITLE = "Joined lobby";
const JOINED_DETAIL = "You have a seat. Choose a template and Setup, then press Start (the Host picks you up automatically).";

export interface LobbyState {
  serverUrl: string;
  serverStatus: LobbyServerStatus;
  active: boolean;
  role: LobbyRole | null;
  code: string;
  lobby: LobbyView | null;
  scanned: LobbyView[];
  error: string | null;
  versionMismatch: boolean | null;
  /** Pelepas interval heartbeat (lifecycle). */
  timer: Disposer | null;
  /** Rahasia Host dari server (wajib untuk heartbeat/undang/kick/tutup). */
  hostToken: string;
  /** Rahasia tamu dari server (mengikat nama ke klien ini). */
  memberToken: string;
  /** Tamu: lobby hilang sementara (Host refresh/server restart) -> coba ulang dulu. */
  reconnectSince: number;
  /** Host: titik temu jemput yang sedang dipakai (dikirim ke tamu lewat heartbeat). */
  meet: { x: number; z: number; name: string } | null;
}

/** Bagian state kru yang dibaca/diubah lobby (objek milik content.ts, dioper by reference). */
export interface LobbyCrewState {
  kru: KruView | null;
  teman: Teman[] | null;
  busyId: string | null;
}

export interface LobbyControllerDeps {
  life: Lifecycle;
  crewState: LobbyCrewState;
  mancingConfig: ReturnType<typeof createDefaultMancingConfig>;
  /** Getter: objek profil/kapal dibuat/diganti setelah controller dibuat. */
  profile(): PancingProfile;
  ship(): LiveShip;
  gameApi: GameApi;
  pinnedInviteAt: Record<string, number>;
  extensionVersion(): string;
  sendLobbyRequest: LobbyRequestSender;
  connectLobbyPort: LobbySocketDeps["connect"];
  fetchCrewState(force?: boolean): Promise<void>;
  crewAction(busyId: string, body: { aksi: "ajak" | "turun" | "batal"; id?: string; teman?: string }): Promise<void>;
  syncBoatFriends(force?: boolean): unknown;
  readNumpangState(): { aboard: boolean };
  getHostLobbyStatus(): string;
  isLobbyMemberVerified(member: LobbyMemberView): boolean;
  renderLobbyPanel(): void;
  renderCrewPanel(): void;
  updateStatusMsg(title: string, detail: string, tone?: Tone): void;
  saveMancingSettings(): void;
  storageError(err: unknown): void;
  /** Kecepatan jelajah kapal sendiri (untuk titik temu jemput), null bila belum diketahui. */
  cruiseSpeed?(): number | null;
  /** Bunyi/notifikasi untuk perubahan penting (kursi didapat, tamu baru, undangan baru). */
  notify?(notice: LobbyNotice): void;
}

export function createLobbyController(deps: LobbyControllerDeps) {
  const {
    life, crewState, mancingConfig, profile, ship, gameApi, pinnedInviteAt, fetchCrewState, crewAction, syncBoatFriends,
    readNumpangState, getHostLobbyStatus, isLobbyMemberVerified, renderLobbyPanel, renderCrewPanel, updateStatusMsg,
    saveMancingSettings, storageError
  } = deps;

  // ---- Host Lobby Server (Pilot <-> Numpang lewat server lobby) ----
  // Aturan murni di ./lobby-rules.ts, transport REST/WebSocket di ./lobby-transport.ts.
  // lobbyState = state sesi lobby + tampilan panel; koneksi realtime dimiliki lobbySocket.
  const lobbyState: LobbyState = {
    serverUrl: (() => {
      try { return localStorage.getItem(LOBBY_SERVER_KEY) || DEFAULT_LOBBY_SERVER; }
      catch (err) { storageError(err); return DEFAULT_LOBBY_SERVER; }
    })(),
    serverStatus: "unknown",

    active: false,
    role: null,
    code: "",
    lobby: null,
    scanned: [],
    error: null,
    versionMismatch: null,
    timer: null,
    hostToken: "",    // rahasia Host dari server (wajib untuk heartbeat/undang/kick/tutup)
    memberToken: "",  // rahasia tamu dari server (mengikat nama ke klien ini)
    reconnectSince: 0, // tamu: lobby hilang sementara (Host refresh/server restart) -> coba ulang dulu
    meet: null
  };
  /** Versi snapshot terakhir yang dipakai (lobbyId + rev) untuk membuang snapshot basi. */
  let snapshotVer: SnapshotVersion | null = null;
  let lastRawSnapshot: LobbySnapshot | null = null;
  /** reqId terakhir yang dikirim per operasi WebSocket; balasan lebih lama diabaikan. */
  const lastReqId: Record<string, number> = {};
  let lastHeartbeatAt = 0;
  let knownInviteCodes = new Set<string>();

  function resetSnapshotOrder(): void {
    snapshotVer = null;
    lastRawSnapshot = null;
  }

  const getExtensionVersion = deps.extensionVersion;

  function stopLobbyHeartbeat() {
    if (lobbyState.timer) lobbyState.timer();
    lobbyState.timer = null;
  }

  function startLobbyHeartbeat() {
    stopLobbyHeartbeat();
    lobbyState.timer = life.interval(heartbeatLobby, LOBBY_HEARTBEAT_MS);
  }

  function saveLobbySession() {
    try {
      const session = serializeLobbySession(lobbyState);
      if (session) localStorage.setItem(LOBBY_SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(LOBBY_SESSION_KEY);
    } catch (err) { storageError(err); }
  }

  async function restoreLobbySession(): Promise<void> {
    let saved: LobbySession | null = null;
    try { saved = parseLobbySession(localStorage.getItem(LOBBY_SESSION_KEY)); } catch (err) { storageError(err); }
    if (!saved) return;
    if (!crewState.kru) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = NAME_MISSING_RESUME;
      renderLobbyPanel();
      return;
    }
    lobbyState.active = true;
    lobbyState.role = saved.role;
    lobbyState.code = saved.code;
    lobbyState.hostToken = saved.role === "host" ? saved.token : "";
    lobbyState.memberToken = saved.role === "guest" ? saved.token : "";
    lobbyState.reconnectSince = 0;
    lobbyState.error = null;
    resetSnapshotOrder();
    stopLobbyHeartbeat();
    await heartbeatLobby(true);
    if (lobbyState.active) {
      startLobbyHeartbeat();
      if (lobbyState.role === "guest" && !mancingConfig.autoMancing) {
        updateStatusMsg(JOINED_TITLE, JOINED_DETAIL, "ok");
      }
    }
    renderCrewPanel();
    renderLobbyPanel();
  }

  function getLobbyBaseUrl() {
    return normalizeLobbyBaseUrl(lobbyState.serverUrl);
  }

  const lobbyApiRequest = createLobbyRestClient({
    baseUrl: getLobbyBaseUrl,
    send: deps.sendLobbyRequest,
    onInvalidated: () => {
      stopLobbyHeartbeat();
      lobbyState.error = "The extension was updated. Reload the page to continue.";
      return lobbyState.error;
    }
  });

  function getMyCrewName(): string {
    return profile().nama || crewState.kru?.sayaNama || "Warga"; // ui-text-allow: nama fallback yang dikirim ke server lobby
  }

  // Nama asli dari profil game (bukan fallback "Warga"): wajib sebelum ikut lobby agar tidak bertabrakan.
  function hasRealCrewName(): boolean {
    return Boolean((profile().nama || crewState.kru?.sayaNama || "").trim());
  }

  async function ensureMyCrewName(): Promise<string> {
    if (profile().nama) return profile().nama;
    try {
      const nick = parseMeNickname(await gameApi.get("/api/game/me"));
      if (nick) profile().nama = nick;
    } catch (err) {
      console.debug("[AutoMancing] /api/game/me gagal:", err);
    }
    return getMyCrewName();
  }

  function autoInviteLobbyGuests(lobby: LobbyView | null): void {
    if (!lobby || !Array.isArray(crewState.teman)) return;

    if (mancingConfig.crewMode !== "pilot" || crewState.busyId) return;
    // Jangan kirim ajakan in-game melebihi kursi teman kapal (penumpang + ajakan terkirim)
    const kursiKapal = Number(crewState.kru?.kursi) || 0;
    const terpakaiKapal = (crewState.kru?.penumpang || []).length + (crewState.kru?.terkirim || []).length;
    if (kursiKapal > 0 && terpakaiKapal >= kursiKapal) return;
    const visible = getVisibleBoatNames(ship().others, ship().x, ship().z);
    const temanByName = new Map(crewState.teman.map(t => [String(t.nama || "").toLowerCase(), t]));
    const terkirim = new Set((crewState.kru?.terkirim || []).map(p => String(p?.nama || "").toLowerCase()));
    const penumpang = new Set((crewState.kru?.penumpang || []).map(p => String(p?.nama || "").toLowerCase()));
    const nowMs = Date.now();
    for (const m of lobby.members) {
      if (!m.accepted || m.aboard) continue;
      const key = String(m.name || "").trim().toLowerCase();
      if (!key || terkirim.has(key) || penumpang.has(key)) continue;
      if (!visible.has(key) || !isLobbyMemberVerified(m)) continue;
      const t = temanByName.get(key);
      const pinnedAt = pinnedInviteAt[t?.id ?? ""];
      if (!t || (pinnedAt && nowMs - pinnedAt < 10000)) continue;
      pinnedInviteAt[t.id] = nowMs;
      updateStatusMsg("In-game invite", `${t.nama} accepted in the lobby and is nearby · sending a boarding invite…`, "info");
      crewAction(`ajak:${t.id}`, { aksi: "ajak", teman: t.id });
      break;
    }
  }

  async function inviteFriendToLobby(name: string): Promise<void> {
    if (!lobbyState.active || lobbyState.role !== "host" || !lobbyState.code || !name) return;
    // ui-text-allow: API path (request, not UI text)
    const res = await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(lobbyState.code)}/invite`, "POST", { name, hostToken: lobbyState.hostToken });
    if (res.ok && res.data?.lobby) {
      acceptSnapshot(res.data.lobby);
      lobbyState.error = null;
      syncBoatFriends(true);
    } else {
      lobbyState.error = responseError(res);
    }
    renderLobbyPanel();
  }

  // Host saja: accept = beri kursi, reject = keluarkan (server menahan nama tsb 10 menit).
  async function decideLobbyMember(code: string, name: string, accept: boolean): Promise<void> {
    if (!code || !name || lobbyState.role !== "host" || !lobbyState.hostToken) return;
    const res = await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(code)}/decide`, "POST", { name, accept, hostToken: lobbyState.hostToken });
    if (res.ok && res.data?.lobby) {
      if (lobbyState.active && lobbyState.code === code) acceptSnapshot(res.data.lobby);
      lobbyState.error = null;
      if (accept) syncBoatFriends(true);
    } else {
      lobbyState.error = responseError(res);
    }
    if (lobbyState.active && lobbyState.role === "host") {
      autoInviteLobbyGuests(lobbyState.lobby);
    }
    renderLobbyPanel();
  }

  // ---- Realtime lobby (WebSocket via background) dengan fallback REST ----
  // Mutasi & heartbeat lewat WebSocket bila tersambung; bila putus otomatis kembali ke REST (polling 4 dtk)
  // dan menyambung ulang dengan backoff. Server mem-push snapshot lobby di setiap perubahan.
  const lobbyToken = () => (lobbyState.role === "host" ? lobbyState.hostToken : lobbyState.memberToken);
  const lobbySocket = createLobbySocket({
    target: () => ({ active: lobbyState.active, code: lobbyState.code, token: lobbyToken() }),
    url: (code) => lobbyWsUrl(getLobbyBaseUrl(), code, getExtensionVersion(), LOBBY_PROTOCOL_VERSION),
    authMessage: (token) => lobbyWsAuthMessage(token),
    connect: deps.connectLobbyPort,
    onOpen: () => heartbeatLobby(true), // segarkan status kita lewat kanal realtime
    onServerMessage: (data) => handleLobbyWsMessage(data),
    onStatusChange: () => renderLobbyPanel()
  });
  let lobbyHbBusy = false;
  let lobbyInstantSig = "";
  let lobbyInstantAt = 0;
  let lobbyMemberSig = "";

  /** Pakai snapshot bila milik lobby aktif dan tidak basi; true bila dipakai. */
  function acceptSnapshot(raw: unknown): boolean {
    const lobby = parseLobbyView(raw);
    if (!lobby || !lobbyState.active || lobby.code.toUpperCase() !== lobbyState.code) return false;
    const snap = raw as LobbySnapshot;
    if (isStaleSnapshot(snapshotVer, snap)) return false;
    const prev = lastRawSnapshot;
    snapshotVer = snapshotVersion(snap) ?? snapshotVer;
    lastRawSnapshot = snap;
    lobbyState.lobby = lobby;
    for (const notice of lobbyNotices(prev, snap, lobbyState.role, getMyCrewName())) deps.notify?.(notice);
    return true;
  }

  function applyLobbySnapshot(raw: unknown): void {
    if (!acceptSnapshot(raw)) return;
    const lobby = lobbyState.lobby;
    if (!lobby) return;
    const sig = lobby.members.map(m => normName(m.name)).sort().join(",");
    const isNewMember = sig !== lobbyMemberSig && sig.split(",").some(n => n && !lobbyMemberSig.split(",").includes(n));
    lobbyMemberSig = sig;
    // Anggota baru: langsung sinkron pertemanan (syarat ajakan in-game) tanpa menunggu jeda 30 dtk
    syncBoatFriends(isNewMember);
    if (lobbyState.role === "host") autoInviteLobbyGuests(lobby);
  }

  function handleLobbyWsMessage(raw: unknown): void {
    const data = rec(raw);
    if (!data || !lobbyState.active) return;
    if (data.type === "lobby") {
      applyLobbySnapshot(data.lobby);
      renderLobbyPanel();
    } else if (data.type === "closed") {
      if (str(data.code).toUpperCase() !== lobbyState.code) return;
      if (lobbyState.role === "host") {
        heartbeatLobby(true); // lobby kedaluwarsa di server: daftarkan ulang (tamu ikut dipulihkan)
      } else if (data.grace) {
        applyGuestHeartbeatResult({ ok: false, status: 404, data: { detail: "The Host disconnected for a moment." } });
        renderLobbyPanel();
      } else {
        leaveGuestLobbyLocally("The Host closed the lobby.");
        renderLobbyPanel();
      }
    } else if (data.type === "kicked") {
      if (str(data.code).toUpperCase() !== lobbyState.code || lobbyState.role !== "guest") return;
      leaveGuestLobbyLocally("The Host removed you from this lobby.");
      renderLobbyPanel();
    } else if (data.type === "result") {
      const op = str(data.op);
      // Balasan untuk permintaan yang sudah tersusul permintaan lebih baru: abaikan (hasilnya basi)
      if (Number(data.reqId) < (lastReqId[op] || 0)) return;
      const res: LobbyResponse = { ok: Boolean(data.ok), status: Number(data.status) || 0, data: parseLobbyResponseData(data.data) };
      if (data.op === "host" && lobbyState.role === "host") applyHostHeartbeatResult(res);
      else if (data.op === "join" && lobbyState.role === "guest") applyGuestHeartbeatResult(res);
      renderLobbyPanel();
    } else if (data.type === "error" && Number(data.status) === 426) {
      lobbySocket.disable();
    }
  }

  function heartbeatContext(myName: string): HeartbeatContext {
    return {
      myName,
      kru: crewState.kru,
      ship: ship(),
      extensionVersion: getExtensionVersion(),
      protocol: LOBBY_PROTOCOL_VERSION
    };
  }

  function applyHostHeartbeatResult(res: LobbyResponse): void {
    const outcome = interpretHostHeartbeat(res);
    if (outcome.kind === "ok") {
      lobbyState.code = outcome.code;
      if (outcome.hostToken) lobbyState.hostToken = outcome.hostToken;
      lobbyState.error = null;
      lobbyState.versionMismatch = null;
      saveLobbySession();
      applyLobbySnapshot(outcome.lobby);
      return;
    }
    lobbyState.error = outcome.error;
    if (outcome.kind === "version-rejected") {
      lobbyState.versionMismatch = true;
      lobbyState.active = false;
      stopLobbyHeartbeat();
      lobbySocket.disconnect(false);
    } else if (outcome.kind === "code-taken") {
      // Kode sudah dipakai Host lain (token beda): buat lobby baru dengan kode baru
      lobbySocket.disconnect(false);
      lobbySocket.reset();
      lobbyState.code = "";
      lobbyState.hostToken = "";
      resetSnapshotOrder();
      saveLobbySession();
      life.timeout(() => heartbeatLobby(true), 0);
    }
  }

  function leaveGuestLobbyLocally(message: string): void {

    lobbyState.error = message || null;
    lobbyState.active = false;
    lobbyState.role = null;
    lobbyState.code = "";
    lobbyState.lobby = null;
    lobbyState.memberToken = "";
    lobbyState.reconnectSince = 0;
    resetSnapshotOrder();
    saveLobbySession();
    stopLobbyHeartbeat();
    lobbySocket.disconnect(false);
    lobbySocket.reset();
    mancingConfig.crewMode = "pilot";
    saveMancingSettings();
    renderCrewPanel();
  }

  function applyGuestHeartbeatResult(res: LobbyResponse): void {
    const outcome = interpretGuestHeartbeat(res, lobbyState.reconnectSince, Date.now());
    if (outcome.kind === "ok") {
      if (outcome.memberToken) lobbyState.memberToken = outcome.memberToken;
      lobbyState.error = null;
      lobbyState.versionMismatch = null;
      lobbyState.reconnectSince = 0;
      saveLobbySession();
      applyLobbySnapshot(outcome.lobby);
      lobbySocket.ensure();
    } else if (outcome.kind === "leave") {
      if (outcome.versionRejected) lobbyState.versionMismatch = true;
      leaveGuestLobbyLocally(outcome.message); // protokol ditolak / dikeluarkan Host / lobby tutup
    } else if (outcome.kind === "waiting-host") {
      lobbyState.reconnectSince = outcome.reconnectSince;
      lobbyState.error = outcome.message;
    } else {
      lobbyState.error = outcome.error; // error jaringan sementara: tetap di lobby, coba lagi heartbeat berikutnya
    }
  }

  /**
   * force=false (tick interval): lewat WebSocket cukup tiap LOBBY_WS_HEARTBEAT_MS karena koneksi
   * terbuka sudah dihitung tanda hidup; lewat REST tiap tick. force=true: status penting berubah.
   */
  async function heartbeatLobby(force = false): Promise<void> {
    if (!lobbyState.active) {
      lobbySocket.disconnect(false);
      return;
    }
    if (force !== true && !heartbeatDue(lobbySocket.isOpen(), lastHeartbeatAt, Date.now())) {
      lobbySocket.ensure();
      return;
    }
    const myName = await ensureMyCrewName();
    if (!lobbyState.active) return;
    const role = lobbyState.role;
    const ctx = heartbeatContext(myName);
    const payload = role === "host"
      ? buildHostHeartbeatPayload(ctx, lobbyState, getHostLobbyStatus(), lobbyState.meet)
      : buildGuestHeartbeatPayload(ctx, lobbyState.memberToken, Boolean(readNumpangState().aboard || crewState.kru?.kapten), deps.cruiseSpeed?.() ?? null);
    // Realtime: kirim lewat WebSocket (balasan 'result' diproses handleLobbyWsMessage)
    const op = role === "host" ? "host" : "join";
    const reqId = lobbySocket.nextRequestId();
    if (lobbyState.code && lobbySocket.send({ type: op, reqId, payload })) {
      lastReqId[op] = reqId;
      lastHeartbeatAt = Date.now();
      return;
    }
    // Fallback REST
    if (lobbyHbBusy) return;
    lobbyHbBusy = true;
    lastHeartbeatAt = Date.now();
    try {
      if (role === "host") {
        applyHostHeartbeatResult(await lobbyApiRequest("/api/mancing-lobby/host", "POST", payload));
      } else if (role === "guest" && lobbyState.code) {
        applyGuestHeartbeatResult(await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(lobbyState.code)}/join`, "POST", payload));
      }
    } finally {
      lobbyHbBusy = false;
    }
    lobbySocket.ensure();
    renderLobbyPanel();
  }

  // Heartbeat instan saat status penting berubah (fase Host / tamu naik-turun / penumpang) — tidak menunggu 4 dtk
  function maybeLobbyInstantHeartbeat() {
    if (!lobbyState.active || !lobbyState.code) return;
    let sig: string;
    if (lobbyState.role === "host") {
      const pen = (crewState.kru?.penumpang || []).map(p => p.nama).filter(Boolean).sort().join(",");
      const m = lobbyState.meet;
      sig = `h|${getHostLobbyStatus()}|${pen}|${Number(crewState.kru?.kursi) || 0}|${m ? `${m.name}@${m.x},${m.z}` : ""}`;
    } else {
      sig = `g|${Boolean(readNumpangState().aboard || crewState.kru?.kapten)}`;
    }
    if (sig === lobbyInstantSig) return;
    const nowI = performance.now();
    if (nowI - lobbyInstantAt < 300) return;
    lobbyInstantSig = sig;
    lobbyInstantAt = nowI;
    heartbeatLobby(true);
  }

  /** Host: pasang/hapus titik temu jemput; perubahan ikut heartbeat instan berikutnya. */
  function setMeetPoint(meet: { x: number; z: number; name: string } | null): void {
    const cur = lobbyState.meet;
    if (cur === meet || (cur && meet && cur.name === meet.name && cur.x === meet.x && cur.z === meet.z)) return;
    lobbyState.meet = meet;
    maybeLobbyInstantHeartbeat();
  }

  async function startHostLobby() {
    if (!crewState.kru || !profile().nama) await fetchCrewState(true);
    const kursiTeman = Math.max(0, Number(crewState.kru?.kursi) || 0);
    if (kursiTeman < 1) {
      lobbyState.error = "Hosting a lobby needs a boat with friend seats. Your boat has none.";
      renderLobbyPanel();
      return;
    }
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = NAME_MISSING_RETRY;
      renderLobbyPanel();
      return;
    }
    stopLobbyHeartbeat();
    mancingConfig.crewMode = "pilot";
    saveMancingSettings();
    lobbyState.active = true;
    lobbyState.role = "host";
    lobbyState.code = "";
    lobbyState.hostToken = "";
    lobbyState.error = null;
    lobbyState.meet = null;
    resetSnapshotOrder();
    lobbySocket.reset();
    await heartbeatLobby(true);
    if (lobbyState.active) startLobbyHeartbeat();
    renderCrewPanel();
  }

  async function joinServerLobby(code: string): Promise<void> {

    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      lobbyState.error = "Enter a lobby code first.";
      renderLobbyPanel();
      return;
    }
    stopLobbyHeartbeat();
    if (!crewState.kru || !profile().nama) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = NAME_MISSING_RETRY;
      renderLobbyPanel();
      return;
    }
    mancingConfig.crewMode = "numpang";
    saveMancingSettings();
    lobbyState.active = true;
    lobbyState.role = "guest";
    if (lobbyState.code !== clean) lobbyState.memberToken = "";
    lobbyState.code = clean;
    lobbyState.reconnectSince = 0;
    lobbyState.error = null;
    resetSnapshotOrder();
    lobbySocket.reset();
    await heartbeatLobby(true);
    if (lobbyState.active) {
      startLobbyHeartbeat();
      if (!mancingConfig.autoMancing) {
        updateStatusMsg(JOINED_TITLE, JOINED_DETAIL, "ok");
      }
    }
    renderCrewPanel();
  }

  async function stopServerLobby() {
    stopLobbyHeartbeat();
    lobbySocket.disconnect(false);
    const prevCode = lobbyState.code;
    const prevRole = lobbyState.role;
    lobbyState.active = false;
    lobbyState.role = null;
    lobbyState.lobby = null;
    lobbyState.error = null;
    if (prevRole === "guest") {
      mancingConfig.crewMode = "pilot";
      saveMancingSettings();
    }
    const prevHostToken = lobbyState.hostToken;
    const prevMemberToken = lobbyState.memberToken;
    lobbyState.hostToken = "";
    lobbyState.memberToken = "";
    lobbyState.reconnectSince = 0;
    lobbyState.meet = null;
    resetSnapshotOrder();
    lobbySocket.reset();
    if (prevRole === "guest" && (readNumpangState().aboard || crewState.kru?.kapten)) {
      // Putus lobby saat masih di kapal Host: turun juga in-game agar tidak tertinggal di kapal
      crewAction("turun-self", { aksi: "turun" });
    }
    if (prevCode) {
      await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(prevCode)}/leave`, "POST", {
        role: prevRole === "host" ? "host" : "guest",
        name: getMyCrewName(),
        hostToken: prevRole === "host" ? prevHostToken : undefined,
        memberToken: prevRole === "guest" ? prevMemberToken : undefined
      });
    }
    if (prevRole === "host") lobbyState.code = "";
    saveLobbySession();
    renderLobbyPanel();
    renderCrewPanel();
  }

  async function scanServerLobbies(quiet = false) {
    if (!quiet) {
      lobbyState.serverStatus = "checking";
      renderLobbyPanel();
    }
    await ensureMyCrewName();
    const myVer = getExtensionVersion();
    // ui-text-allow: API path (request, not UI text)
    const res = await lobbyApiRequest(`/api/mancing-lobby?v=${encodeURIComponent(myVer)}&p=${LOBBY_PROTOCOL_VERSION}`, "GET");
    const scan = interpretLobbyScan(res, LOBBY_PROTOCOL_VERSION, myVer);
    if (scan.kind === "ok") {
      lobbyState.serverStatus = "connected";
      lobbyState.versionMismatch = null;
      lobbyState.scanned = parseLobbyList(scan.lobbies);
      lobbyState.error = null;
      const invites = pendingInvites(lobbyState, getMyCrewName());
      for (const code of newInviteCodes(knownInviteCodes, invites)) {
        const inv = invites.find((l) => l.code === code);
        deps.notify?.({ kind: "invited", message: `Lobby invite from ${inv?.hostName || "the Host"} (${code}).` });
      }
      knownInviteCodes = new Set(invites.map((l) => l.code));
      syncBoatFriends(false);
    } else if (scan.kind === "version-rejected") {
      lobbyState.serverStatus = "connected";
      lobbyState.versionMismatch = true;
      lobbyState.scanned = [];
      lobbyState.error = scan.error;
    } else {
      lobbyState.serverStatus = "disconnected";
      lobbyState.scanned = [];
      lobbyState.error = scan.error;
    }
    renderLobbyPanel();
  }


  return {
    state: lobbyState,
    socket: lobbySocket,
    request: lobbyApiRequest,
    getMyCrewName,
    stopHeartbeat: stopLobbyHeartbeat,
    maybeInstantHeartbeat: maybeLobbyInstantHeartbeat,
    restoreSession: restoreLobbySession,
    startHost: startHostLobby,
    join: joinServerLobby,
    stop: stopServerLobby,
    scan: scanServerLobbies,
    invite: inviteFriendToLobby,
    decide: decideLobbyMember,
    autoInviteGuests: autoInviteLobbyGuests,
    setMeetPoint
  };
}
