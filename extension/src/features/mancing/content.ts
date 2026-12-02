// KampungSebelah - Auto-Mancing Pro Content Script (v2.0.0)
// Fitur: Gerakan Natural Manusiawi (Human-like Jitter & Rhythm), Zero-Loss Reel Guard (Anti-Putus & Anti-Lepas), Auto-Loot Profit Optimizer
import { escapeHtml } from "../../shared/html.ts";
import { startFeature, type Disposer, type Lifecycle } from "../../shared/lifecycle.ts";
import { createKulkasStore, getCheapestTasFish, getTasFishId, type TasFish } from "./kulkas.ts";
import { bindIkanPanel, renderIkanPanel as renderIkanPanelView } from "./kulkas-panel.ts";
import { makeDraggable, makeResizable } from "../../shared/draggable.ts";
import { ensureMancingHudStyles } from "./hud-styles.ts";
import { MANCING_HUD_TABS, renderMancingHudMarkup } from "./hud.ts";
import { renderPlanHtml, renderPlanPendingHtml } from "./plan.ts";
import { createProtectionSync } from "./protection.ts";
import { buildCrewPanel, parseKruView, type KruView } from "./crew-panel.ts";
import { createBoatToolsGuard, isNightFromJamText } from "./boat-tools.ts";
import { formatSonarText, getOpenSheetElement, isVisibleModalElement, readSonar, readUmpanStok } from "./game-dom.ts";
import {
  LAUT_LEPAS_KAPAL_LABEL, LAUT_LEPAS_MIN_LEPAS_M, LAUT_LEPAS_TARGET_DEPTH, NON_KARANG_ROD_PRIORITY, castRodCount,
  desiredRodCount, formatBaitWithRods, lautLepasBait, lautLepasReadiness, normalizeUmpanType, readActiveRodCount,
  readBoatMaxRodCount, targetDepthFor, ternakBatchTarget, umpanCostByType, umpanShortName, type BaitId
} from "./gear.ts";
import {
  PLAYER_CROWD_DIST, PLAYER_NUDGE_COOLDOWN_MS, filterCrewFromOthers, nearestOtherBoatDist, pickBestCrowdedSpot,
  pickOffsetPointInSpot as pickOffsetPointInSpotFor, rankFishingAreas, updateCompanionTrack,
  type CompanionTrack, type PickSpot, type SpotLock
} from "./spots.ts";
import { beginSteer, clampUnit, createSteerState, endSteer, planAutopilotStep, turnPulseMs } from "./autopilot.ts";
import { createCastScheduler, findCastButton, humanJitter, isCastButtonReady, naturalClick } from "./cast.ts";

import {
  PICKUP_POINT, PICKUP_ARRIVE_M, PICKUP_WAIT_MS, PICKUP_RETRY_MS, getVisibleBoatNames,
  isLobbyMemberVerified as isLobbyMemberVerifiedAt, normalizePinnedCrew, notePinnedPresence, updatePinnedAbsence,
  pickPinnedReinvite, evaluateBoatStability, normName, getBoatmateNames, planBoatFriendAction,
  pickFriendSearchAction, NUMPANG_STABLE_WINDOW_MS, readNumpangState as readNumpangStateFrom,
  type MotionSample, type Teman
} from "./crew.ts";
import { PIER_OBSTACLE, getBoatSafeBounds, clampPointToSafeBounds, findSafeWaypointForDepth, getReachableRamaiSpots, type DepthTarget, type SafeBounds, type SeaSpot } from "./sea.ts";
import { roundCoin, parseListedPrice, estimateFishPrice, isTrashLabel, decideSmartLootAction, evaluateStopRule } from "./loot.ts";
// Versi protokol lobby terpisah dari versi extension: rilis extension tidak memblokir lobby.
import { LOBBY_PROTOCOL_VERSION } from "./lobby-protocol.ts";
import {
  DEFAULT_LOBBY_SERVER, LOBBY_HEARTBEAT_MS, LOBBY_SERVER_KEY, LOBBY_SESSION_KEY, buildGuestHeartbeatPayload,
  buildHostHeartbeatPayload, interpretGuestHeartbeat, interpretHostHeartbeat, interpretLobbyScan,
  lobbyWsUrl, normalizeLobbyBaseUrl, parseLobbyResponseData, parseLobbySession, responseError, serializeLobbySession,
  type HeartbeatContext, type LobbyResponse, type LobbyRole, type LobbySession
} from "./lobby-rules.ts";
import { createLobbyRestClient, createLobbySocket } from "./lobby-transport.ts";
import {
  parseLobbyList, parseLobbyView, renderLobbyPanel as renderLobbyPanelView, type LobbyMemberView, type LobbyServerStatus, type LobbyView
} from "./lobby-panel.ts";
import {
  apiErrorMessage, errorMessage, parseFriendSearch, parseKruLogEntries, parseMeNickname, parseTemanData, parseTemanList, rec, str,
  type JsonRecord
} from "./api.ts";
import { DAILY_STATS_KEY, parseDailyStats, type HistoryRecord } from "./stats.ts";
import {
  classifyBaitLoss, noticeHintFromText, parseBaitLostDetail, parseCastStartedDetail, type BaitLostDetail, type NoticeHint
} from "./catch-rules.ts";
import {
  createLiveShip, createPancingProfile, mergeShipUpdate, parsePancingResponse, type LiveShip, type PancingProfile
} from "./profile.ts";
import { LOBBY_WS_PORT } from "../../core/messaging/contract.ts";
import {
  getTodayWibKey, formatCatchClockFull, formatWaitMinutes, formatWaitMmSs, formatDurationCompact,
  formatHistoryRowData, getHistoryActionColor, extractCastTiming, computeMancingTimeStats, formatAutopilotLiveStatus, type AutopilotSpot
} from "./report.ts";
import {
  SETTINGS_KEY, MANCING_TEMPLATES, createDefaultMancingConfig, describePlanChange, VALID_JUSTGO_UMPAN, VALID_CAST_MODES, VALID_TERNAK_MODES, VALID_STOP_RULES,
  VALID_ROD_MODES, VALID_SELL_METHODS, VALID_TABS, applySavedSettings, serializeSettings,
  usesIkanCumiBait as usesIkanCumiBaitFor, isTernakAgresifMode as isTernakAgresifModeFor, type PlanChange
} from "./settings.ts";

export function start(): () => void {
  return startFeature(boot);
}

// ---- State runtime content script (data server sudah diurai oleh modul murni) ----

interface CrewState {
  kru: KruView | null;
  teman: Teman[] | null;
  loading: boolean;
  lastFetch: number;
  busyId: string | null;
  error: string | null;
  /** Tanda tangan HTML panel kru terakhir (hindari render ulang). */
  sig: string;
  friendNote: string;
}

interface LobbyState {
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
}

/** Badan POST /api/pancing/kru. */
interface CrewActionBody {
  aksi: "ajak" | "turun" | "batal";
  id?: string;
  teman?: string;
}

interface MancingStats {
  catches: number;
  released: number;
  losses: number;
  totalLoss: number;
  jaringUsed: number;
  totalProfit: number;
  lastFish: string | null;
  history: HistoryRecord[];
  umpanDibeli: number;
  upgradeTerpasang: string[];
}

/** Lemparan yang sedang berjalan (dilacak dari fase DOM & event cast_started). */
interface ActiveCast {
  baitType: string;
  kail: number;
  startedAt: number;
  biteAt: number | null;
  finishedAt: number | null;
  lastPhase: string;
  seenInWater: boolean;
  caught: boolean;
  lossRecorded: boolean;
  closed: boolean;
}

/** Umpan lemparan terakhir menurut event ks_mancing_cast_started. */
interface ApiCastBait {
  baitType: string;
  kail: number;
  at: number;
  wallAt: number;
  consumed: boolean;
}

/** Spot tujuan autopilot (spot server/terurut, titik sintetis, atau titik jemput). */
interface NavSpot extends SeaSpot, AutopilotSpot {
  isSyntheticDepthPoint?: boolean;
  _origSpot?: NavSpot;
}

/** Ketegangan & progres gulung untuk bar mini HUD. */
interface ReelState {
  tension: number;
  progress: number;
  color: string;
}

interface StopStatus {
  title: string;
  detail: string;
  color: string;
}

type LootClickAction = "jual" | "simpan" | "lepas" | "buang" | "makan" | "umpan";

interface BaitLossEvent extends Partial<BaitLostDetail> {
  castState?: ActiveCast | null;
}

/** Elemen HUD milik extension (markup dari ./hud.ts); hilang hanya bila markup rusak. */
function hudEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`HUD mancing: #${id} tidak ditemukan`);
  return el as T;
}

/** Elemen HUD opsional (bisa belum dirender). */
function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Kontrol form HUD yang memicu event change/input (input atau select milik extension). */
function formField(e: Event): HTMLInputElement {
  return e.target as HTMLInputElement;
}

/** Leluhur terdekat target klik (delegasi event pada panel HUD) yang cocok dengan selector. */
function closestFrom<T extends HTMLElement = HTMLElement>(e: Event, selector: string): T | null {
  const target = e.target as Element | null;
  return target && typeof target.closest === "function" ? target.closest<T>(selector) : null;
}

// Semua listener global, loop utama, heartbeat & socket lobby didaftarkan ke `life`; stop() yang
// dikembalikan start() melepas semuanya (juga bila boot melempar di tengah jalan). Listener elemen
// HUD ikut hilang bersama elemen HUD.
function boot(life: Lifecycle): void {
  console.log("[AutoMancing] Content script v2.0.0 loaded - Natural Human Mode & Zero-Loss Engine ready");

  function isMancingPage() {
    return window.location.pathname.startsWith("/mancing");
  }

  // Proteksi tab (anti-sleep/anti-reload): state & sinkronisasi dimiliki ./protection.ts.
  const protection = createProtectionSync({
    getElement: (id) => document.getElementById(id),
    requestProtection: (active) => chrome.runtime.sendMessage({ type: "ks_mancing_protection", active }),
    warn: (message, error) => console.warn(message, error)
  });

  life.listen(window, "pagehide", () => protection.sync(false));

  // Konfigurasi & State (default & template dimiliki ./settings.ts)
  const mancingConfig = createDefaultMancingConfig();


  // Profil yang memakai urutan umpan umpan-ikan -> Cumi
  // Aturan setelan murni ada di ./settings.ts; pembungkus ini memakai konfigurasi aktif sebagai default.
  function usesIkanCumiBait(strategi = mancingConfig.strategiUmpan) {
    return usesIkanCumiBaitFor(strategi);
  }

  function isTernakAgresifMode(cfg = mancingConfig) {
    return isTernakAgresifModeFor(cfg);
  }

  // Status Numpang dibaca dari DOM game (penguraian di ./crew.ts).
  function readNumpangState() {
    const st = readNumpangStateFrom(document);
    // Tombol "Naik" diambil ulang dengan tipe elemen yang jelas (sama: di dalam kartu ajakan).
    const btnNaik = st.hasAjakan
      ? document.querySelector<HTMLButtonElement>('[data-testid="pancing-ajakan"] [data-testid="pancing-ajakan-naik"]')
      : null;
    return { aboard: st.aboard, kaptenNama: st.kaptenNama, hasAjakan: st.hasAjakan, pengajak: st.pengajak, btnNaik };
  }

  // Logika kru murni ada di ./crew.ts; pembungkus ini mengisi posisi kapal dari state realtime.
  function isLobbyMemberVerified(member: LobbyMemberView): boolean {
    return isLobbyMemberVerifiedAt(member, liveShipData.others, liveShipData.x, liveShipData.z);
  }

  // Log aksi kru dari extension (digabung dengan log halaman game di game-bridge/page.ts saat disalin)
  const extKruLog: JsonRecord[] = [];
  function extKruLogPush(type: string, data: JsonRecord = {}): void {
    extKruLog.push({ t: new Date().toISOString(), src: "ext", type, ...data });
    if (extKruLog.length > 200) extKruLog.splice(0, extKruLog.length - 200);
  }

  const crewState: CrewState = { kru: null, teman: null, loading: false, lastFetch: 0, busyId: null, error: null, sig: "", friendNote: "" };

  async function fetchCrewState(force = false) {
    const nowCrew = performance.now();
    if (crewState.loading || (!force && nowCrew - crewState.lastFetch < 10000)) return;
    crewState.loading = true;
    crewState.lastFetch = nowCrew;
    try {
      if (!pancingProfile.nama) {
        const meRes = await fetch("/api/game/me", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
        const meData: unknown = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
        const nick = str(rec(rec(meData)?.profile)?.nickname);
        if (nick) pancingProfile.nama = nick;
      }
      const res = await fetch("/api/pancing/kru", { credentials: "same-origin", cache: "no-store" });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error(apiErrorMessage(data, res.status));
      const prevKapten = crewState.kru?.kapten?.nama || null;
      const prevPenumpang = (crewState.kru?.penumpang || []).map(p => p.nama).join(",");
      crewState.kru = parseKruView(rec(data)?.kru);
      const nextKapten = crewState.kru?.kapten?.nama || null;
      const nextPenumpang = (crewState.kru?.penumpang || []).map(p => p.nama).join(",");
      if (prevKapten !== nextKapten) extKruLogPush("kru-kapten", { dari: prevKapten, ke: nextKapten, hidden: document.hidden });
      if (prevPenumpang !== nextPenumpang) extKruLogPush("kru-penumpang", { dari: prevPenumpang, ke: nextPenumpang, hidden: document.hidden });
      window.dispatchEvent(new CustomEvent("ks_kru_kapten", { detail: { nama: nextKapten || "" } }));
      if (mancingConfig.crewMode === "pilot" && crewState.kru && !crewState.kru.kapten) {
        const tRes = await fetch("/api/pancing/kru?teman=1", { credentials: "same-origin", cache: "no-store" });
        const tData: unknown = await tRes.json().catch(() => null);
        crewState.teman = tRes.ok ? parseTemanList(tData) : [];
      }
      crewState.error = null;
    } catch (err) {
      crewState.error = errorMessage(err, "Gagal memuat kru");
    } finally {
      crewState.loading = false;
      renderCrewPanel();
    }
    maybeReinvitePinnedCrew();
    syncBoatFriends();
  }

  const boatFriendAttempts: Record<string, number> = {};
  let boatFriendBusy = false;
  let lastBoatFriendSync = 0;
  async function friendApi(url: string, body?: JsonRecord): Promise<unknown> {
    const res = await fetch(url, body
      ? { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) }
      : { credentials: "same-origin", cache: "no-store" });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new Error(apiErrorMessage(data, res.status));
    return data;
  }

  function getLobbyFriendTargets(): string[] {
    const names: string[] = [];
    const myLower = normName(getMyCrewName());
    if (lobbyState.active && lobbyState.lobby) {
      if (lobbyState.lobby.hostName) names.push(lobbyState.lobby.hostName);
      for (const m of lobbyState.lobby.members) {
        if (m.name) names.push(m.name);
      }
    } else {
      for (const l of lobbyState.scanned) {
        if (l.members.some(m => normName(m.name) === myLower && m.invitedByHost)) {
          if (l.hostName) names.push(l.hostName);
        }
      }
    }
    return names.filter(n => n && normName(n) !== myLower);
  }

  async function syncBoatFriends(force = false) {
    const nowF = Date.now();
    if (boatFriendBusy || (!force && nowF - lastBoatFriendSync < 30000)) return;
    const seen = new Set<string>();
    const boatmates = getBoatmateNames(crewState.kru);
    const mates = [...boatmates, ...getLobbyFriendTargets()]
      .map(n => String(n || "").trim())
      .filter(n => n && !seen.has(normName(n)) && seen.add(normName(n)));
    if (mates.length === 0) return;
    // Host: tamu lobby hanya ditambah duluan bila terverifikasi; selain itu tunggu & terima permintaan dari tamu
    const addable = new Set(boatmates.map(normName));
    for (const n of getLobbyFriendTargets()) {
      if (!(lobbyState.active && lobbyState.role === "host")) { addable.add(normName(n)); continue; }
      const mem = (lobbyState.lobby?.members || []).find(m => normName(m.name) === normName(n));
      if (mem && isLobbyMemberVerified(mem)) addable.add(normName(n));
    }
    boatFriendBusy = true;
    lastBoatFriendSync = nowF;
    try {
      const temanData = parseTemanData(await friendApi("/api/teman"));
      let action = planBoatFriendAction(mates, temanData, boatFriendAttempts, nowF, addable);
      if (action?.type === "search") {
        boatFriendAttempts[normName(action.nickname)] = nowF;
        if ([...action.nickname].length < 2) return;
        const found = await friendApi(`/api/teman/cari?q=${encodeURIComponent(action.nickname)}`);
        action = pickFriendSearchAction(parseFriendSearch(found), action.nickname);
      }
      if (action?.type === "accept") {
        await friendApi(`/api/teman/${encodeURIComponent(action.id)}`, { action: "terima" });
        crewState.friendNote = `🤝 ${action.nickname} sekarang temanmu.`;
        fetchCrewState(true);
      } else if (action?.type === "add") {
        const r = await friendApi("/api/teman", { plotId: action.plotId });
        const becameFriends = rec(r)?.state === "friends";
        crewState.friendNote = becameFriends
          ? `🤝 ${action.nickname} sekarang temanmu.`
          : `🤝 Permintaan teman terkirim ke ${action.nickname}.`;
        if (becameFriends) fetchCrewState(true);
      }
    } catch (err) {
      crewState.friendNote = `🤝 Gagal sinkron teman: ${errorMessage(err, "error")}`;
    } finally {
      boatFriendBusy = false;
      crewState.sig = "";
      renderCrewPanel();
    }
  }

  const pinnedInviteAt: Record<string, number> = {};
  const pinnedAbsentSince: Record<string, number> = {};
  const pinnedLastSeen: Record<string, number> = {};
  function maybeReinvitePinnedCrew() {
    if (mancingConfig.crewMode !== "pilot" || crewState.busyId || crewState.error || crewState.teman == null) return;
    const nowPin = Date.now();
    updatePinnedAbsence(crewState.kru, crewState.teman, mancingConfig.pinnedCrew, pinnedAbsentSince, nowPin);
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    notePinnedPresence(crewState.teman, mancingConfig.pinnedCrew, pinnedLastSeen, visible, nowPin);
    const t = pickPinnedReinvite(crewState.kru, crewState.teman, mancingConfig.pinnedCrew, pinnedInviteAt, nowPin, pinnedAbsentSince, visible, pinnedLastSeen);
    if (!t) return;
    pinnedInviteAt[t.id] = Date.now();
    updateStatusMsg("📌 Ajak Ulang Kru", `${t.nama} tidak di kapal · mengirim ajakan lagi...`, "#5eead4");
    crewAction(`ajak:${t.id}`, { aksi: "ajak", teman: t.id });
  }

  function isCrewPinned(id: string): boolean {
    return mancingConfig.pinnedCrew.some(p => p.id === id);
  }

  function togglePinCrew(id: string, nama: string): void {
    if (!id) return;
    if (isCrewPinned(id)) {
      mancingConfig.pinnedCrew = mancingConfig.pinnedCrew.filter(p => p.id !== id);
    } else {
      mancingConfig.pinnedCrew = normalizePinnedCrew([...mancingConfig.pinnedCrew, { id, nama }]);
    }
    saveMancingSettings();
    crewState.sig = "";
    renderCrewPanel();
    maybeReinvitePinnedCrew();
  }

  function unpinCrewByName(nama: string): void {
    const before = mancingConfig.pinnedCrew.length;
    mancingConfig.pinnedCrew = mancingConfig.pinnedCrew.filter(p => p.nama !== nama);
    if (mancingConfig.pinnedCrew.length !== before) saveMancingSettings();
  }

  async function crewAction(busyId: string, body: CrewActionBody): Promise<void> {
    if (crewState.busyId) return;
    extKruLogPush("ext-post", { aksi: body.aksi || null, id: body.id || body.teman || null, busyId });
    crewState.busyId = busyId;
    renderCrewPanel();
    try {
      const res = await fetch("/api/pancing/kru", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body)
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error(apiErrorMessage(data, res.status));
      crewState.error = null;
    } catch (err) {
      crewState.error = errorMessage(err, "Aksi kru gagal");
    } finally {
      crewState.busyId = null;
      await fetchCrewState(true);
    }
  }

  // Mode Numpang: terima ajakan otomatis lewat tombol "Naik" di kartu ajakan game (tampil di fase jalan)
  let lastAjakanNaikTime = 0;
  function autoAcceptAjakan() {
    if (mancingConfig.crewMode !== "numpang") return false;
    if (!lobbyState.active || lobbyState.role !== "guest" || !lobbyState.lobby) return false;
    const myName = String(getMyCrewName() || "").trim().toLowerCase();
    const myMember = lobbyState.lobby.members.find(m => m.name.trim().toLowerCase() === myName);
    if (!myMember || !myMember.accepted) return false;
    const st = readNumpangState();
    if (st.aboard || !st.btnNaik || st.btnNaik.disabled || st.btnNaik.getAttribute("aria-busy")) return false;
    // Terima hanya bila kapal pengajak terlihat; bila jauh, client game akan auto "turun" 12 dtk setelah naik.
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    if (!visible.has(String(st.pengajak || "").trim().toLowerCase())) return false;
    stopAutopilot(); // berhenti dulu sebelum naik (jangan biarkan perahu sendiri tetap melaju)
    const nowAjak = performance.now();
    if (nowAjak - lastAjakanNaikTime <= 4000) return true;
    lastAjakanNaikTime = nowAjak;
    extKruLogPush("ext-terima-ajakan", { dari: st.pengajak || null });
    updateStatusMsg("🚣 Naik Kapal Teman!", `Menerima ajakan ${st.pengajak || "teman"}...`, "#22c55e");
    naturalClick(st.btnNaik);
    life.timeout(() => fetchCrewState(true), 1500);
    return true;
  }

  function renderCrewPanel() {
    const isNumpang = mancingConfig.crewMode === "numpang";
    const pilotPanel = document.getElementById("ks-crew-pilot-panel");
    const numpangPanel = document.getElementById("ks-crew-numpang-panel");
    const hostLobbyCtrl = document.getElementById("ks-lobby-host-controls");
    const guestLobbyCtrl = document.getElementById("ks-lobby-guest-controls");
    const lobbyDivider = document.getElementById("ks-lobby-divider");
    const tplGrid = document.getElementById("ks-tpl-grid");
    const hosting = lobbyState.active && lobbyState.role === "host";
    const joinedGuest = lobbyState.active && lobbyState.role === "guest";
    if (hostLobbyCtrl) hostLobbyCtrl.style.display = (isNumpang || joinedGuest) ? "none" : "block";
    if (guestLobbyCtrl) guestLobbyCtrl.style.display = hosting ? "none" : "flex";
    if (lobbyDivider) lobbyDivider.style.display = (hosting || joinedGuest || isNumpang) ? "none" : "inline";
    // User yang join tetap bisa memilih preset & pengaturan mancingnya sendiri
    if (tplGrid) tplGrid.style.display = "grid";
    const badge = document.getElementById("ks-crew-badge");

    // Tamu lobby sudah tampil (digabung) di daftar lobby: panel kru tidak mengulangnya
    const view = buildCrewPanel({
      crewMode: mancingConfig.crewMode,
      readNumpang: () => readNumpangState(),
      kru: crewState.kru,
      teman: crewState.teman,
      busyId: crewState.busyId,
      error: crewState.error,
      friendNote: crewState.friendNote,
      lobbyNames: new Set(hosting ? (lobbyState.lobby?.members || []).map(m => normName(m.name)) : [])
    });
    if (pilotPanel) pilotPanel.style.display = view.showPilotPanel ? "block" : "none";
    if (numpangPanel) numpangPanel.style.display = view.showNumpangPanel ? "block" : "none";
    if (badge) {
      badge.textContent = view.badgeText;
      badge.style.color = view.badgeColor;
    }
    const target = document.getElementById(view.targetId);
    if (target && crewState.sig !== `${mancingConfig.crewMode}|${view.html}`) {
      crewState.sig = `${mancingConfig.crewMode}|${view.html}`;
      target.innerHTML = view.html;
    }
  }

  // ---- Host Lobby Server (Pilot <-> Numpang lewat server lobby) ----
  // Aturan murni di ./lobby-rules.ts, transport REST/WebSocket di ./lobby-transport.ts.
  // lobbyState = state sesi lobby + tampilan panel; koneksi realtime dimiliki lobbySocket.
  const lobbyState: LobbyState = {
    serverUrl: (() => {
      try { return localStorage.getItem(LOBBY_SERVER_KEY) || DEFAULT_LOBBY_SERVER; }
      catch (_) { return DEFAULT_LOBBY_SERVER; }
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
    reconnectSince: 0 // tamu: lobby hilang sementara (Host refresh/server restart) -> coba ulang dulu
  };

  function getExtensionVersion() {
    try {
      return chrome.runtime.getManifest()?.version || "0.0.0";
    } catch (_) {
      return "0.0.0";
    }
  }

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
    } catch (_) {}
  }

  async function restoreLobbySession(): Promise<void> {
    let saved: LobbySession | null = null;
    try { saved = parseLobbySession(localStorage.getItem(LOBBY_SESSION_KEY)); } catch (_) {}
    if (!saved) return;
    if (!crewState.kru) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman untuk melanjutkan lobby.";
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
    stopLobbyHeartbeat();
    await heartbeatLobby();
    if (lobbyState.active) {
      startLobbyHeartbeat();
      if (lobbyState.role === "guest" && !mancingConfig.autoMancing) {
        updateStatusMsg("✓ Gabung Lobby!", "Kursi didapat! Pilih preset & setting mancing lalu klik Mulai (Host menjemput otomatis).", "#4ade80");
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
    send: ({ url, method, body }, callback) => {
      chrome.runtime.sendMessage({ type: "ks_mancing_lobby_req", url, method, body }, (res: unknown) => {
        callback(res, chrome.runtime.lastError?.message);
      });
    },
    onInvalidated: () => {
      stopLobbyHeartbeat();
      lobbyState.error = "Extension diperbarui. Refresh halaman untuk lanjut.";
      return lobbyState.error;
    }
  });

  function getMyCrewName(): string {
    return pancingProfile.nama || crewState.kru?.sayaNama || "Warga";
  }

  // Nama asli dari profil game (bukan fallback "Warga"): wajib sebelum ikut lobby agar tidak bertabrakan.
  function hasRealCrewName(): boolean {
    return Boolean((pancingProfile.nama || crewState.kru?.sayaNama || "").trim());
  }

  async function ensureMyCrewName(): Promise<string> {
    if (pancingProfile.nama) return pancingProfile.nama;
    try {
      const meRes = await fetch("/api/game/me", { credentials: "same-origin", cache: "no-store" });
      const meData: unknown = meRes.ok ? await meRes.json().catch(() => null) : null;
      const nick = parseMeNickname(meData);
      if (nick) pancingProfile.nama = nick;
    } catch (_) {}
    return getMyCrewName();
  }

  function autoInviteLobbyGuests(lobby: LobbyView | null): void {
    if (!lobby || !Array.isArray(crewState.teman)) return;

    if (mancingConfig.crewMode !== "pilot" || crewState.busyId) return;
    // Jangan kirim ajakan in-game melebihi kursi teman kapal (penumpang + ajakan terkirim)
    const kursiKapal = Number(crewState.kru?.kursi) || 0;
    const terpakaiKapal = (crewState.kru?.penumpang || []).length + (crewState.kru?.terkirim || []).length;
    if (kursiKapal > 0 && terpakaiKapal >= kursiKapal) return;
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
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
      updateStatusMsg("📨 Ajakan In-Game", `${t.nama} sudah ACC di lobby & terlihat dekat · mengirim ajakan naik...`, "#5eead4");
      crewAction(`ajak:${t.id}`, { aksi: "ajak", teman: t.id });
      break;
    }
  }

  async function inviteFriendToLobby(name: string): Promise<void> {
    if (!lobbyState.active || lobbyState.role !== "host" || !lobbyState.code || !name) return;
    const res = await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(lobbyState.code)}/invite`, "POST", { name, hostToken: lobbyState.hostToken });
    if (res.ok && res.data?.lobby) {
      lobbyState.lobby = parseLobbyView(res.data.lobby);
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
      if (lobbyState.active && lobbyState.code === code) lobbyState.lobby = parseLobbyView(res.data.lobby);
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
    url: (code) => lobbyWsUrl(getLobbyBaseUrl(), code, getExtensionVersion(), LOBBY_PROTOCOL_VERSION, lobbyToken()),
    connect: () => {
      let port: chrome.runtime.Port;
      try {
        port = chrome.runtime.connect({ name: LOBBY_WS_PORT });
      } catch (_) {
        return null; // context invalidated: REST yang menangani & menampilkan pesan refresh
      }
      port.onDisconnect.addListener(() => { void chrome.runtime.lastError; });
      return port;
    },
    onOpen: () => heartbeatLobby(), // segarkan status kita lewat kanal realtime
    onServerMessage: (data) => handleLobbyWsMessage(data),
    onStatusChange: () => renderLobbyPanel()
  });
  let lobbyHbBusy = false;
  let lobbyInstantSig = "";
  let lobbyInstantAt = 0;
  let lobbyMemberSig = "";

  function applyLobbySnapshot(raw: unknown): void {
    const lobby = parseLobbyView(raw);
    if (!lobby || !lobbyState.active || lobby.code.toUpperCase() !== lobbyState.code) return;
    lobbyState.lobby = lobby;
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
        heartbeatLobby(); // lobby kedaluwarsa di server: daftarkan ulang (tamu ikut dipulihkan)
      } else if (data.grace) {
        applyGuestHeartbeatResult({ ok: false, status: 404, data: { detail: "Host terputus sementara." } });
        renderLobbyPanel();
      } else {
        leaveGuestLobbyLocally("Host menutup lobby.");
        renderLobbyPanel();
      }
    } else if (data.type === "kicked") {
      if (str(data.code).toUpperCase() !== lobbyState.code || lobbyState.role !== "guest") return;
      leaveGuestLobbyLocally("Kamu dikeluarkan Host dari lobby ini.");
      renderLobbyPanel();
    } else if (data.type === "result") {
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
      ship: liveShipData,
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
      lobbyState.code = "";
      lobbyState.hostToken = "";
      saveLobbySession();
      life.timeout(() => heartbeatLobby(), 0);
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
    saveLobbySession();
    stopLobbyHeartbeat();
    lobbySocket.disconnect(false);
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

  async function heartbeatLobby(): Promise<void> {

    if (!lobbyState.active) {
      lobbySocket.disconnect(false);
      return;
    }
    const myName = await ensureMyCrewName();
    if (!lobbyState.active) return;
    const role = lobbyState.role;
    const ctx = heartbeatContext(myName);
    const payload = role === "host"
      ? buildHostHeartbeatPayload(ctx, lobbyState, getHostLobbyStatus())
      : buildGuestHeartbeatPayload(ctx, lobbyState.memberToken, Boolean(readNumpangState().aboard || crewState.kru?.kapten));
    // Realtime: kirim lewat WebSocket (balasan 'result' diproses handleLobbyWsMessage)
    if (lobbyState.code && lobbySocket.send({ type: role === "host" ? "host" : "join", reqId: lobbySocket.nextRequestId(), payload })) return;
    // Fallback REST
    if (lobbyHbBusy) return;
    lobbyHbBusy = true;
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
      sig = `h|${getHostLobbyStatus()}|${pen}|${Number(crewState.kru?.kursi) || 0}`;
    } else {
      sig = `g|${Boolean(readNumpangState().aboard || crewState.kru?.kapten)}`;
    }
    if (sig === lobbyInstantSig) return;
    const nowI = performance.now();
    if (nowI - lobbyInstantAt < 300) return;
    lobbyInstantSig = sig;
    lobbyInstantAt = nowI;
    heartbeatLobby();
  }

  async function startHostLobby() {
    if (!crewState.kru || !pancingProfile.nama) await fetchCrewState(true);
    const kursiTeman = Math.max(0, Number(crewState.kru?.kursi) || 0);
    if (kursiTeman < 1) {
      lobbyState.error = `Butuh kapal dengan kursi teman (> 1 slot) untuk buka Host Lobby (kapalmu 0 kursi teman).`;
      renderLobbyPanel();
      return;
    }
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman lalu coba lagi.";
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
    await heartbeatLobby();
    if (lobbyState.active) startLobbyHeartbeat();
    renderCrewPanel();
  }

  async function joinServerLobby(code: string): Promise<void> {

    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      lobbyState.error = "Masukkan kode lobby dulu.";
      renderLobbyPanel();
      return;
    }
    stopLobbyHeartbeat();
    if (!crewState.kru || !pancingProfile.nama) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman lalu coba lagi.";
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
    await heartbeatLobby();
    if (lobbyState.active) {
      startLobbyHeartbeat();
      if (!mancingConfig.autoMancing) {
        updateStatusMsg("✓ Gabung Lobby!", "Kursi didapat! Pilih preset & setting mancing lalu klik Mulai (Host menjemput otomatis).", "#4ade80");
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

  async function scanServerLobbies() {
    lobbyState.serverStatus = "checking";
    renderLobbyPanel();
    await ensureMyCrewName();
    const myVer = getExtensionVersion();
    const res = await lobbyApiRequest(`/api/mancing-lobby?v=${encodeURIComponent(myVer)}&p=${LOBBY_PROTOCOL_VERSION}`, "GET");
    const scan = interpretLobbyScan(res, LOBBY_PROTOCOL_VERSION, myVer);
    if (scan.kind === "ok") {
      lobbyState.serverStatus = "connected";
      lobbyState.versionMismatch = null;
      lobbyState.scanned = parseLobbyList(scan.lobbies);
      lobbyState.error = null;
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

  function renderLobbyPanel() {
    renderLobbyPanelView(document, {
      state: {
        active: lobbyState.active,
        role: lobbyState.role,
        code: lobbyState.code,
        serverStatus: lobbyState.serverStatus,
        error: lobbyState.error,
        versionMismatch: lobbyState.versionMismatch,
        lobby: lobbyState.lobby,
        scanned: lobbyState.scanned
      },
      socketOpen: lobbySocket.isOpen(),
      myName: getMyCrewName(),
      seaNames: liveShipData.others.map(o => o.nama),
      friendNames: (crewState.teman || []).map(t => t.nama || ""),
      penumpang: crewState.kru?.penumpang || [],
      terkirim: crewState.kru?.terkirim || [],
      busyId: crewState.busyId,
      autoMancing: mancingConfig.autoMancing
    });
  }

  // Aturan umpan & joran murni ada di ./gear.ts; pembungkus ini mengisi profil & konfigurasi aktif.
  function getLautLepasReadiness(profile: PancingProfile = pancingProfile, isNumpangOverride: boolean | null = null) {
    const isNumpang = isNumpangOverride !== null ? Boolean(isNumpangOverride) : mancingConfig.crewMode === "numpang";
    return lautLepasReadiness(profile, isNumpang);
  }

  function getLautLepasBait(): BaitId {
    return lautLepasBait(getOwnedBaitStock("umpan-ikan"));
  }

  function getDesiredRodCount(): number {
    return desiredRodCount(mancingConfig.strategiUmpan, pancingProfile.joranMaks, mancingConfig.rodCountMode);
  }

  function getActiveSelectedBait(): string {

    if (mancingConfig.strategiUmpan === "ternak-ikan") return "umpan-cacing";
    if (mancingConfig.strategiUmpan === "cumi") return "umpan-cumi";
    if (usesIkanCumiBait()) return getLautLepasBait();
    if (mancingConfig.strategiUmpan === "just-go") {
      return VALID_JUSTGO_UMPAN.has(mancingConfig.justGoUmpan)
        ? mancingConfig.justGoUmpan
        : "umpan-cumi";
    }
    return mancingConfig.preferredUmpan || "umpan-cumi";
  }

  function loadMancingSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) applySavedSettings(mancingConfig, JSON.parse(raw));
    } catch (_) {}
  }

  function saveMancingSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(serializeSettings(mancingConfig)));
    } catch (_) {}
  }

  loadMancingSettings();


  const mancingStats: MancingStats = {
    catches: 0,
    released: 0,
    losses: 0,
    totalLoss: 0,
    jaringUsed: 0,
    totalProfit: 0,
    lastFish: null,
    history: [],
    umpanDibeli: 0,
    upgradeTerpasang: []
  };




  function loadDailyMancingStats(): void {
    let raw: string | null = null;
    try { raw = localStorage.getItem(DAILY_STATS_KEY); } catch (_) { return; }
    const parsed = parseDailyStats(raw, getTodayWibKey());
    if (!parsed) return;
    Object.assign(mancingStats, parsed.stats);
    if (parsed.migrated) saveDailyMancingStats();
  }

  function saveDailyMancingStats() {
    try {
      localStorage.setItem(DAILY_STATS_KEY, JSON.stringify({
        date: getTodayWibKey(),
        catches: mancingStats.catches,
        losses: mancingStats.losses,
        totalLoss: roundCoin(mancingStats.totalLoss),
        totalProfit: roundCoin(mancingStats.totalProfit),
        lastFish: mancingStats.lastFish,
        history: mancingStats.history
      }));
    } catch (_) {}
  }

  loadDailyMancingStats();

  let isGulungActive = false;
  let reelCoolingDown = false;
  let reelTargetMax = mancingConfig.baseMaxTension;
  let reelTargetMin = mancingConfig.baseMinTension;
  let redDangerSince = 0;
  let isNavigating = false;
  // Fase Host untuk lobby (dibaca penumpang agar tidak melempar sebelum kapal sampai spot):
  // "jemput" saat menjemput/menunggu kru, "menuju-spot" saat berlayar, "mancing" setelah kail Host benar-benar turun.
  let hostPickupActive = false;
  let hostLastCastPhaseAt = 0;
  const HOST_CAST_FRESH_MS = 90000;
  function getHostLobbyStatus() {
    if (!mancingConfig.autoMancing) return "standby";
    if (hostPickupActive) return "jemput";
    if (isNavigating) return "menuju-spot";
    if (hostLastCastPhaseAt && performance.now() - hostLastCastPhaseAt < HOST_CAST_FRESH_MS) return "mancing";
    return "menuju-spot";
  }
  let navStartTime = 0;
  let lastLootClosedTime = 0;
  let postLootCooldownMs = 0;
  let castButtonDisabledSince = 0;
  let lastCastRecoveryAttempt = 0;
  let pendingBlockedSince = 0;
  let lemparPhaseSince = 0;
  let lastCatchId: string | null = null;
  let strikePending = false;
  let lootPending = false;
  let autoUmpanPending = false;
  let autoUpgradePending = false;
  let ternakRodSwitchPending = false;
  let lastTernakRodSwitchTime = 0;
  let ternakRodSwitchNotice = "";
  let smartTasPending = false;
  let lastSmartTasAttempt = 0;
  let stopAfterCatch = false;
  let stopAfterCatchSawCast = false;
  let pendingPlanChange: PlanChange | null = null;
  let lastUpgradeCheckTime = 0;
  const upgradeFailedMap: Record<string, boolean> = {};

  // Helper: Jeda aksi per langkah dengan human jitter alami (tanpa delay kaku 1 detik, refleks manusia 140ms - 280ms)
  function getActionDelay(baseMs = 0) {
    if (mancingConfig.modeNatural) {
      return baseMs + humanJitter(140, 280);
    }
    return baseMs || 30;
  }

  function holdGulung() {
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="pancing-gulung"]');
    const isHolding = !!(btn && btn.hasAttribute("data-tahan"));
    if (isHolding && isGulungActive) return;
    isGulungActive = true;
    // Gunakan keyboard Space langsung di window (native handler game: "Space" === t.code && "tarik" === R.current).
    // Hindari synthetic PointerEvent pada pancing-gulung karena onPointerDown memanggil setPointerCapture()
    // di MAIN world yang melempar NotFoundError sebelum a5.current = true.
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
  }

  function releaseGulung() {
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="pancing-gulung"]');
    const isHoldingDom = !!(btn && btn.hasAttribute("data-tahan"));
    if (!isGulungActive && !isHoldingDom) return;
    isGulungActive = false;
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true }));
  }

  function rollReelMax() {
    if (!mancingConfig.modeNatural) return mancingConfig.baseMaxTension;
    const [lo = 70, hi = 85] = mancingConfig.reelMaxRange || [70, 85];
    return humanJitter(lo, hi);
  }

  function rollReelMin() {
    if (!mancingConfig.modeNatural) return mancingConfig.baseMinTension;
    const [lo = 29, hi = 45] = mancingConfig.reelMinRange || [29, 45];
    return humanJitter(lo, hi);
  }

  function resetReelCycle() {
    reelCoolingDown = false;
    redDangerSince = 0;
    reelTargetMax = rollReelMax();
    reelTargetMin = rollReelMin();
  }

  function getSentakRemainingSec(btnSentak: Element | null): number | null {
    if (!btnSentak) return null;
    const m = (btnSentak.textContent || "").match(/([\d.,]+)\s*dtk/i);
    if (!m?.[1]) return null;
    const val = parseFloat(m[1].replace(",", "."));
    return Number.isFinite(val) ? val : null;
  }

  // Sentak Sambaran Alami: refleks manusia 220ms - 380ms (segera tanpa delay bila sisa waktu <= 3 detik).
  // JANGAN kirim keyup Space setelah sentak karena fase langsung pindah ke "tarik" dan keyup Space
  // akan membatalkan gulungan (a5.current = false). Gunakan klik tombol atau fallback Enter.
  function scheduleNaturalSentak() {
    if (strikePending) return;
    strikePending = true;

    const initialBtn = document.querySelector<HTMLButtonElement>('[data-testid="pancing-sentak"]');
    const remSec = getSentakRemainingSec(initialBtn);
    const urgent = remSec !== null && remSec <= 3.0;
    const delay = urgent ? 0 : (mancingConfig.modeNatural ? humanJitter(220, 380) : 40);

    const doStrike = () => {
      const btnSentak = document.querySelector<HTMLButtonElement>('[data-testid="pancing-sentak"]');
      if (btnSentak && !btnSentak.disabled) {
        naturalClick(btnSentak, () => {
          strikePending = false;
        });
      } else {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Enter", key: "Enter", bubbles: true }));
        life.timeout(() => {
          window.dispatchEvent(new KeyboardEvent("keyup", { code: "Enter", key: "Enter", bubbles: true }));
          strikePending = false;
        }, mancingConfig.modeNatural ? humanJitter(50, 90) : 30);
      }
    };

    if (delay <= 0) {
      doStrike();
    } else {
      life.timeout(doStrike, delay);
    }
  }

  function canAutoCast() {
    return mancingConfig.autoMancing && mancingConfig.autoCelup && isMancingPage() && !document.hidden;
  }

  // Celup / Lempar kail alami (jeda 2.2s - 3.8s + jeda aman pasca-tutup kartu ikan).
  // State lemparan (antre & waktu terakhir) dimiliki ./cast.ts.
  const castScheduler = createCastScheduler({
    canAutoCast,
    modeNatural: () => mancingConfig.modeNatural,
    findButton: (kind) => findCastButton(kind),
    inLootCooldown: (now) =>
      (lastLootClosedTime > 0 && now - lastLootClosedTime < postLootCooldownMs) ||
      (Boolean(liveShipData.hasIkanAnim) && lastLootClosedTime > 0 && now - lastLootClosedTime < 3000),
    now: () => performance.now()
  });

  function getEquippedUmpanType() {
    const btnUmpan = document.querySelector<HTMLButtonElement>('[data-testid="pancing-umpan"]');
    const label = [
      btnUmpan?.textContent || "",
      btnUmpan?.getAttribute("aria-label") || "",
      btnUmpan?.getAttribute("title") || ""
    ].join(" ");
    const normalized = normalizeUmpanType(label);
    if (normalized) return normalized;
    return mancingConfig.preferredUmpan;
  }

  // Harga umpan per butir: harga live dari profil (/api/pancing) bila ada (./gear.ts).
  function getUmpanCostByType(active: string) {
    return umpanCostByType(active, pancingProfile.umpanList);
  }

  function getOwnedBaitStock(baitId: string): number {
    if (getEquippedUmpanType() === baitId) {
      const domStok = readUmpanStok();
      if (domStok >= 0) return domStok;
    }
    return pancingProfile.umpanList?.find(u => u.id === baitId)?.stok ?? 0;
  }

  function getTernakBatchTarget() {
    return ternakBatchTarget(mancingConfig.ternakTarget, mancingConfig.stopRule, pancingProfile);
  }


  let activeCastState: ActiveCast | null = null;
  let lastApiCastBait: ApiCastBait | null = null;
  let lastRecordedLossKey: string | null = null;
  let lastRecordedLossTime = 0;
  let wasHiddenDuringCast = false;

  life.listen(document, "visibilitychange", () => {
    if (document.hidden && activeCastState && !activeCastState.closed) {
      wasHiddenDuringCast = true;
    }
  });

  function readGameNoticeText(): NoticeHint {
    const scope = document.querySelector<HTMLElement>('[data-testid="pancing"]');
    if (!scope) return "";
    return noticeHintFromText(scope.textContent || "");
  }

  function recordBaitLoss({ id = "", reason = "dimakan", message = "", umpan = "", source = "", berhasil = undefined, castState = null }: BaitLossEvent = {}): void {
    const now = performance.now();
    const dedupKey = id ? `${id}:${reason}` : `${reason}:${Math.floor(now / 2500)}`;
    if (dedupKey === lastRecordedLossKey || (now - lastRecordedLossTime < 2200)) {
      return;
    }
    lastRecordedLossKey = dedupKey;
    lastRecordedLossTime = now;

    const timingCast = castState || activeCastState;
    if (activeCastState) {
      activeCastState.lossRecorded = true;
    }
    if (timingCast) {
      timingCast.lossRecorded = true;
      if (!timingCast.finishedAt) timingCast.finishedAt = Date.now();
    }

    const castSource = castState || activeCastState;
    const baitType = normalizeUmpanType(umpan) || castSource?.baitType || getEquippedUmpanType();
    const castRods = castRodCount(castSource);
    const baitCost = roundCoin(getUmpanCostByType(baitType) * castRods);
    const baitLabel = formatBaitWithRods(baitType, castRods);
    if (lastApiCastBait) lastApiCastBait.consumed = true;
    const { name, action } = classifyBaitLoss({
      reason,
      noticeHint: readGameNoticeText(),
      source,
      berhasil,
      hiddenHint: wasHiddenDuringCast || document.hidden,
      message
    });

    wasHiddenDuringCast = false;

    const lossProfit = -baitCost;
    const timing = extractCastTiming(timingCast);
    mancingStats.losses++;
    mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
    mancingStats.totalProfit = roundCoin(mancingStats.totalProfit + lossProfit);
    mancingStats.lastFish = `${name} (${baitLabel}) ➔ Profit: ${lossProfit.toFixed(2)} koin`;
    mancingStats.history.unshift({
      name,
      bait: baitLabel,
      weight: baitLabel,
      sellPrice: 0,
      profit: lossProfit,
      action,
      isLoss: true,
      caughtAt: timing.caughtAt,
      waitMs: timing.waitMs,
      durationMs: timing.durationMs
    });
    saveDailyMancingStats();
    updateMancingUI();
  }

  life.listen<CustomEvent<unknown>>(window, "ks_mancing_cast_started", (e) => {
    if (!isMancingPage()) return;
    const detail = parseCastStartedDetail(e.detail);
    const norm = normalizeUmpanType(detail.umpan);
    if (!norm) return;
    // Simpan jenis umpan lemparan terbaru tanpa membuka activeCastState sebelum DOM masuk fase tunggu/sambar/tarik
    // (mencegah false positive "Umpan Dimakan" bila tick 40ms berjalan sebelum React mengubah data-fase)
    const nowWall = Date.now();
    const kail = castRodCount(detail);
    const consumed = Boolean(activeCastState && !activeCastState.closed);
    lastApiCastBait = { baitType: norm, kail, at: performance.now(), wallAt: nowWall, consumed };
    if (activeCastState && consumed) {
      activeCastState.baitType = norm;
      activeCastState.kail = kail;
    }
  });

  life.listen<CustomEvent<unknown>>(window, "ks_mancing_bait_lost", (e) => {
    if (!isMancingPage()) return;
    recordBaitLoss(parseBaitLostDetail(e.detail));
  });

  // Harga & aturan loot murni ada di ./loot.ts; fungsi ini hanya membaca kartu hasil dari DOM.
  function calcFishPrice(hasilCard: HTMLElement | null, fishName: string, fishClass: string, fishWeight: string): number {
    if (hasilCard) {
      const btnJual = hasilCard.querySelector<HTMLButtonElement>('[data-testid="pancing-jual"]');
      const listed = parseListedPrice(hasilCard.textContent || "", btnJual ? btnJual.textContent || "" : null);
      if (listed !== null) return listed;
    }
    return estimateFishPrice(fishName, fishClass, fishWeight);
  }

  function findCatchButton(hasilCard: HTMLElement | null, testIds: string[], textRegex: RegExp): HTMLButtonElement | null {
    const roots: ParentNode[] = hasilCard ? [hasilCard, document] : [document];
    for (const root of roots) {
      for (const sel of testIds) {
        const el = root.querySelector<HTMLButtonElement>(sel);
        if (el && !el.closest("#ks-mancing-hud")) return el;
      }
    }
    for (const root of roots) {
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
      const match = buttons.find((b) => {
        if (b.closest("#ks-mancing-hud")) return false;
        return textRegex.test((b.textContent || "").trim());
      });
      if (match) return match;
    }
    return null;
  }

  function isTrashCatch(hasilCard: HTMLElement | null, fishName: string, fishClass: string): boolean {
    const hasBuangInCard = !!(
      hasilCard &&
      (hasilCard.querySelector<HTMLButtonElement>('[data-testid="pancing-buang"], [data-testid="pancing-buang-sampah"]') ||
        Array.from(hasilCard.querySelectorAll("button")).some(b => /\bbuang\b/i.test((b.textContent || "").trim())))
    );
    return isTrashLabel(fishName, fishClass, hasilCard?.textContent || "") || hasBuangInCard;
  }


  // Penanganan Hasil Tangkapan (Zero-Loss & Max Cuan Selective 40+ Slot)
  function handleCatch(card: HTMLElement | null): void {
    if (lootPending || !card || card.dataset?.ksHandled === "1") return;
    const hasilCard: HTMLElement = card;

    // Tunggu kartu hasil siap (data-siap) agar tidak mengklik tombol yang masih disabled
    const btnBuangInit = findCatchButton(hasilCard, ['[data-testid="pancing-buang"]', '[data-testid="pancing-buang-sampah"]'], /\bbuang\b/i);
    const btnSimpanInit = findCatchButton(hasilCard, ['[data-testid="pancing-simpan"]'], /\bsimpan\b/i);
    const btnJualInit = findCatchButton(hasilCard, ['[data-testid="pancing-jual"]'], /\bjual\b/i);
    const btnLepasInit = findCatchButton(hasilCard, ['[data-testid="pancing-lepas"]'], /\blepas\b/i);
    const anyReadyBtn = [btnBuangInit, btnSimpanInit, btnJualInit, btnLepasInit].some(b => b && !b.disabled);
    if (!hasilCard.hasAttribute("data-siap") && !anyReadyBtn) {
      return;
    }

    const fishNameEl = hasilCard.querySelector('[class*="judulBesar"], .O26Avq_judulBesar');
    const fishWeightEl = hasilCard.querySelector('[class*="berat"], .O26Avq_berat');
    const fishClassEl = hasilCard.querySelector('[class*="kelas"], .O26Avq_kelas');
    const fishName = fishNameEl ? (fishNameEl.textContent || "").trim() : "Ikan";
    const fishWeight = fishWeightEl ? (fishWeightEl.textContent || "").trim() : "";
    const fishClass = fishClassEl ? (fishClassEl.textContent || "").trim().toLowerCase() : "";
    const key = `${fishName}-${fishWeight}`;

    const isTrash = isTrashCatch(hasilCard, fishName, fishClass);
    const sellPrice = isTrash ? 0 : calcFishPrice(hasilCard, fishName, fishClass, fishWeight);
    const unconsumedApiCast =
      lastApiCastBait && !lastApiCastBait.consumed && performance.now() - lastApiCastBait.at < 180000
        ? lastApiCastBait
        : null;
    const activeBaitType =
      activeCastState?.baitType ||
      unconsumedApiCast?.baitType ||
      getEquippedUmpanType();
    const castRods = castRodCount(activeCastState || unconsumedApiCast);
    if (unconsumedApiCast) unconsumedApiCast.consumed = true;
    const baitCost = roundCoin(getUmpanCostByType(activeBaitType) * castRods);
    const profit = roundCoin(sellPrice - baitCost);
    const profitSign = profit >= 0 ? "+" : "";
    const profitText = `${profitSign}${profit.toFixed(2)} koin`;

    // Pasang badge profit langsung di sebelah/dalam kartu ikan
    let profitBadge = hasilCard.querySelector<HTMLElement>('#ks-hasil-profit-badge');

    if (!profitBadge) {
      profitBadge = document.createElement('div');
      profitBadge.id = 'ks-hasil-profit-badge';
      profitBadge.style.cssText = `
        margin-top: 6px;
        margin-bottom: 6px;
        padding: 6px 10px;
        border-radius: 8px;
        font-size: 11px;
        font-weight: bold;
        text-align: center;
        background: ${profit >= 0 ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.22)'};
        border: 1px solid ${profit >= 0 ? '#22c55e' : '#ef4444'};
        color: ${profit >= 0 ? '#4ade80' : '#f87171'};
      `;
      const anchor = hasilCard.querySelector('[class*="kecil"]') || hasilCard.firstChild;
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(profitBadge, anchor.nextSibling);
      } else {
        hasilCard.appendChild(profitBadge);
      }
    }
    const baitRodSuffix = castRods > 1 ? ` (${castRods}×)` : "";
    profitBadge.innerHTML = `💰 Jual: <b>${sellPrice.toFixed(2)} koin</b> | Umpan: <b>${baitCost.toFixed(2)}</b>${baitRodSuffix} ➔ Laba: <b style="color: ${profit >= 0 ? '#86efac' : '#fca5a5'};">${profitText}</b>`;

    // Tandai kartu DOM ini agar tidak pernah tercatat 2x saat POST /api/pancing { aksi: "habiskan" } sedang in-flight
    if (hasilCard.dataset) hasilCard.dataset.ksHandled = "1";

    if (hasilCard.dataset?.ksRecorded !== "1" && lastCatchId !== key) {
      if (hasilCard.dataset) hasilCard.dataset.ksRecorded = "1";
      lastCatchId = key;
      if (activeCastState) {
        activeCastState.caught = true;
        if (!activeCastState.finishedAt) activeCastState.finishedAt = Date.now();
      }
      const timing = extractCastTiming(activeCastState);
      if (!isTrash) {
        mancingStats.catches++;
      } else {
        mancingStats.losses++;
        mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
      }
      mancingStats.totalProfit = roundCoin(mancingStats.totalProfit + profit);
      mancingStats.lastFish = `${fishName} (${fishWeight}) ➔ Profit: ${profitText} (Jual: ${sellPrice.toFixed(2)} koin)`;
      mancingStats.history.unshift({
        name: fishName,
        bait: formatBaitWithRods(activeBaitType, castRods),
        weight: fishWeight,
        sellPrice,
        profit,
        action: "",
        isLoss: isTrash || profit < 0,
        caughtAt: timing.caughtAt,
        waitMs: timing.waitMs,
        durationMs: timing.durationMs
      });
      saveDailyMancingStats();
      updateMancingUI();
    }

    lootPending = true;
    // Jeda observasi manusiawi membaca kartu ikan: 1.4s - 2.5s
    const readDelay = mancingConfig.modeNatural ? humanJitter(1400, 2500) : 500;

    function releaseLootLockWhenCardCloses(cardEl: HTMLElement, clickedOk: boolean) {
      if (!clickedOk) {
        if (cardEl.dataset) delete cardEl.dataset.ksHandled;
        lootPending = false;
        return;
      }
      const startedWait = performance.now();
      const pollDismiss = () => {
        const curCard = document.querySelector<HTMLElement>('[data-testid="pancing-hasil"]');
        const cardGone = !cardEl.isConnected || curCard !== cardEl;
        if (cardGone || performance.now() - startedWait >= 1800) {
          lastCatchId = null;
          lastLootClosedTime = performance.now();
          postLootCooldownMs = mancingConfig.modeNatural ? humanJitter(1600, 2600) : 1100;
          lootPending = false;
          if (stopAfterCatch && mancingConfig.autoMancing) {
            toggleAutoMancing(false, {
              title: "Selesai (Last One)",
              detail: "Tangkapan terakhir selesai diproses. Auto-Mancing berhenti otomatis.",
              color: "#2dd4bf"
            });
          }
          return;
        }
        life.timeout(pollDismiss, 100);
      };
      life.timeout(pollDismiss, 120);
    }

    function executeLootClick(btn: HTMLButtonElement | null, actionType: LootClickAction, statusTitle: string, statusDetail: string, color: string, actionBadge = "") {
      if (statusTitle) updateStatusMsg(statusTitle, statusDetail, color || "#38bdf8");
      naturalClick(btn, (clicked) => {
        if (clicked) {
          const latest = mancingStats.history[0];
          const labelMap: Record<LootClickAction, string> = {
            jual: "Jual",
            simpan: "Simpan",
            lepas: "Lepas",
            buang: "Buang",
            makan: "Makan",
            umpan: "Umpan"
          };
          const resolvedBadge = actionBadge || labelMap[actionType] || "";
          if (actionType === "jual") {
            pancingProfile.jualHariIni = Math.min(pancingProfile.jualMaks, pancingProfile.jualHariIni + 1);
          } else if (actionType === "simpan") {
            pancingProfile.tasIkan = Math.min(pancingProfile.tasMaks, pancingProfile.tasIkan + 1);
            lastAutoKulkasAttempt = 0;
            // Ikan disimpan ke tas (belum dijual): tidak dihitung ke laba (+), jadikan 0
            const prevProfit =
              latest && typeof latest === "object" && typeof latest.profit === "number"
                ? latest.profit
                : profit;
            mancingStats.totalProfit = roundCoin(mancingStats.totalProfit - prevProfit);
            if (latest && typeof latest === "object") {
              latest.profit = 0;
              latest.isLoss = false;
            }
          } else if (actionType === "lepas" || actionType === "makan") {
            if (actionType === "lepas") mancingStats.released++;
            // Karena tidak dijual/disimpan (dilepas, dimakan, atau jadi umpan), koreksi laba menjadi -baitCost saja
            mancingStats.totalProfit = roundCoin(mancingStats.totalProfit - sellPrice);
            if (resolvedBadge !== "Umpan" && baitCost > 0) {
              mancingStats.losses++;
              mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
            }
            if (latest && typeof latest === "object") {
              latest.profit = -baitCost;
              if (resolvedBadge !== "Umpan") latest.isLoss = true;
            }
            if (resolvedBadge === "Umpan" && Array.isArray(pancingProfile.umpanList)) {
              const entryIkan = pancingProfile.umpanList.find(u => u.id === "umpan-ikan");
              if (entryIkan) entryIkan.stok = (entryIkan.stok || 0) + 1;
            }
          }
          if (latest && typeof latest === "object" && resolvedBadge) {
            latest.action = resolvedBadge;
          }
          saveDailyMancingStats();
          updateMancingUI();
        }
        releaseLootLockWhenCardCloses(hasilCard, clicked);
        life.timeout(() => fetchPancingData(true), 1200);
      });
    }

    life.timeout(() => {
      const btnBuang = findCatchButton(hasilCard, ['[data-testid="pancing-buang"]', '[data-testid="pancing-buang-sampah"]'], /\bbuang\b/i);
      const btnSimpan = findCatchButton(hasilCard, ['[data-testid="pancing-simpan"]'], /\bsimpan\b/i);
      const btnJual = findCatchButton(hasilCard, ['[data-testid="pancing-jual"]'], /\bjual\b/i);
      const btnMakan = findCatchButton(hasilCard, ['[data-testid="pancing-makan"]'], /\bmakan\b/i);
      const btnLepas = findCatchButton(hasilCard, ['[data-testid="pancing-lepas"]'], /\blepas\b/i);
      const btnUmpanIkan = findCatchButton(
        hasilCard,
        ['[data-testid="pancing-umpan-ikan"]', '[data-testid="pancing-jadikan-umpan"]'],
        /jadikan\s*umpan|buat\s*umpan|umpan\s*hidup/i
      );

      const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
      const sisaTas = Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan);
      const nameLower = fishName.toLowerCase();
      const isBigClass =
        fishClass.includes("besar") ||
        fishClass.includes("raksasa") ||
        ["kerapu", "tongkol", "tenggiri", "cakalang", "lemadang", "barakuda", "kuwe", "tuna", "layaran", "marlin"].some(k => nameLower.includes(k));
      const isSmallFish = !isTrash && !isBigClass && (fishClass.includes("kecil") || sellPrice < 0.70);

      const minTasFishPrice = mancingConfig.smartTas ? getCheapestTasPriceCoin(getInventoryTasIkan()) : null;

      const decision = decideSmartLootAction({
        isTrash,
        isSmallFish,
        isBigClass,
        sellPrice,
        baitCost,
        sisaJual,
        sisaTas,
        minTasFishPrice,
        config: mancingConfig,
        availableButtons: {
          buang: !!(btnBuang && !btnBuang.disabled),
          jual: !!(btnJual && !btnJual.disabled),
          simpan: !!(btnSimpan && !btnSimpan.disabled),
          makan: !!(btnMakan && !btnMakan.disabled),
          lepas: !!(btnLepas && !btnLepas.disabled),
          umpanIkan: !!(btnUmpanIkan && !btnUmpanIkan.disabled)
        }
      });

      if (decision === "JADIKAN_UMPAN") {
        executeLootClick(
          btnUmpanIkan,
          "lepas",
          "🐟 Jadi Umpan Hidup!",
          `${fishName} dijadikan umpan-ikan (2.3× ikan besar)`,
          "#22c55e",
          "Umpan"
        );
        return;
      }

      if (decision === "BUANG") {
        executeLootClick(btnBuang, "buang", "🗑️ Sampah Laut", `Membuang ${fishName} ke tempat sampah`, "#94a3b8");
        return;
      }
      if (decision === "JUAL_SAMPAH") {
        executeLootClick(btnJual, "buang", "🗑️ Sampah Laut", `Menjual ${fishName} otomatis`, "#94a3b8");
        return;
      }
      if (decision === "LEPAS") {
        const isAgresif = mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
        executeLootClick(
          btnLepas,
          "lepas",
          isAgresif ? "🗑️ Ternak Agresif" : "💎 Selektif Max Cuan",
          isAgresif
            ? `Buang ${fishName} (bukan ikan umpan)`
            : `Lepas ${fishName} (${sellPrice.toFixed(2)} koin) agar slot diisi ikan mahal`,
          isAgresif ? "#94a3b8" : "#c084fc",
          isAgresif ? "Buang" : ""
        );
        return;
      }
      if (decision === "JUAL") {
        executeLootClick(
          btnJual,
          "jual",
          "💰 Jual Ikan Mahal",
          `${fishName} (${sellPrice.toFixed(2)} koin) · Sisa jual ${Math.max(0, sisaJual - 1)}/${pancingProfile.jualMaks}`,
          "#22c55e"
        );
        return;
      }
      if (decision === "SIMPAN") {
        const reason = sisaJual === 0 ? "Jatah jual habis, simpan untuk besok" : "Hemat kuota jual untuk ikan besar";
        executeLootClick(btnSimpan, "simpan", "🎒 Simpan ke Tas", `${fishName} · ${reason}`, "#38bdf8");
        return;
      }
      if (decision === "JUAL_TAS_PENUH") {
        executeLootClick(btnJual, "jual", "🎒 Tas Penuh!", `Menjual ${fishName} (Zero-Loss)`, "#eab308");
        return;
      }
      if (decision === "MAKAN") {
        executeLootClick(btnMakan, "makan", "🍽️ Makan Ikan", `Memakan ${fishName} (+Makan)`, "#38bdf8");
        return;
      }

      // Jika semua tombol aksi nonaktif/tidak ditemukan -> tunggu dengan jeda aman agar tidak spam klik
      updateStatusMsg("⚠️ Aksi Tangkapan Tertahan", "Tombol buang/simpan/jual tidak tersedia", "#ef4444");
      life.timeout(() => {
        lootPending = false;
      }, 3000);
    }, readDelay);
  }

  // Keyboard cancel
  life.listen<KeyboardEvent>(window, "keydown", (e) => {
    if (e.key === "Escape" && mancingConfig.autoMancing) {
      toggleAutoMancing(false);
    }
  });

  // Helper: Cek apakah ada jendela modal/sheet game yang benar-benar terbuka dan terlihat
  // Panel penghalang, stok umpan, dan Sonar dibaca dari DOM game oleh ./game-dom.ts.
  function isSheetOpen() {
    return !!getOpenSheetElement();
  }

  // Target kedalaman & ikan sesuai joran, kapal, dan umpan aktif (aturan di ./gear.ts).
  function getTargetDepth() {
    return targetDepthFor({
      activeUmpan: getEquippedUmpanType(),
      strategi: mancingConfig.strategiUmpan,
      justGoCastMode: mancingConfig.justGoCastMode,
      lepasM: pancingProfile.lepasM || 0,
      joranId: pancingProfile.joranId || "",
      installedRods: mancingStats.upgradeTerpasang
    });
  }

  let liveShipData: LiveShip = createLiveShip();
  life.listen<CustomEvent<unknown>>(window, "ks_mancing_data_update", (e) => {
    const update = mergeShipUpdate(liveShipData, e.detail, performance.now());
    if (!update) return;
    const prevTitik = liveShipData.titik;
    liveShipData = update.ship;
    if (liveShipData.titik !== prevTitik && liveShipData.titik.length > 0) {

      cachedTitik = liveShipData.titik;
      renderSonarRamaiSpots();
    }
    if (update.hasCoords) {
      const nowMotion = performance.now();
      shipMotionSamples.push({ t: nowMotion, x: liveShipData.x, z: liveShipData.z, h: liveShipData.h });
      updateCompanionTrack(liveShipData.others, liveShipData.x, liveShipData.z, nowMotion, companionTrack);
      while (shipMotionSamples.length && nowMotion - (shipMotionSamples[0]?.t ?? nowMotion) > 10000) shipMotionSamples.shift();
    }
  });
  const shipMotionSamples: MotionSample[] = [];

  let cachedTitik: SeaSpot[] = [];
  let lastTitikFetchTime = 0;
  let currentTargetSpot: NavSpot | null = null;

  // Profil Statistik Harian Mancing (Lemparan, Ikan di Tas, Jatah Jual BUMDes, Koin); penguraian di ./profile.ts
  const pancingProfile: PancingProfile = createPancingProfile();

  async function fetchPancingData(force = false): Promise<PancingProfile> {
    if (!force && pancingProfile.loaded && (performance.now() - pancingProfile.lastSync < 20000)) {
      return pancingProfile;
    }
    pancingProfile.loading = true;
    pancingProfile.loadError = null;
    updateMancingUI();
    try {
      const res = await fetch("/api/pancing");
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: unknown = await res.json();
      let savedJoran: string | null = null;
      try {
        savedJoran = localStorage.getItem("ks-pancing-joran");
      } catch (_) {}
      const snapshot = parsePancingResponse(data, pancingProfile, savedJoran);
      if (snapshot) {
        Object.assign(pancingProfile, snapshot.profile);
        if (pancingProfile.joranId && !mancingStats.upgradeTerpasang.includes(pancingProfile.joranId)) {
          mancingStats.upgradeTerpasang.push(pancingProfile.joranId);
        }
        if (snapshot.titik) {
          cachedTitik = snapshot.titik;
          lastTitikFetchTime = performance.now();
        }
        pancingProfile.lastSync = performance.now();
        pancingProfile.loaded = true;
        pancingProfile.loading = false;
        pancingProfile.loadError = null;
        updateMancingUI();
        if (
          mancingConfig.activeTab === "ikan" &&
          !kulkasState.busy &&
          !kulkasState.dailyLoading &&
          (!kulkasState.dailyLoaded || (kulkasState.hasDailyIkanLaut && kulkasState.ikanLaut.length !== pancingProfile.tasIkan))
        ) {
          fetchKulkasData(false, true);
        }
      }
    } catch (e) {
      pancingProfile.loading = false;
      pancingProfile.loadError = errorMessage(e, "Gagal mengambil status mancing");
      console.warn("[AutoMancing] Gagal sinkronisasi data profil pancing:", e);
      updateMancingUI();
    }
    return pancingProfile;
  }

  // Inventory Kulkas & Aksi Tas/Kulkas (GET/POST /api/rumah/kulkas, POST /api/pancing, GET /api/daily)
  const kulkasStore = createKulkasStore({
    fetch: (url, init) => fetch(url, init),
    profile: () => pancingProfile,
    now: () => performance.now(),
    render: () => { if (typeof renderIkanPanel === "function") renderIkanPanel(); },
    fetchPancingData: (force) => fetchPancingData(force),
    sleep: (ms) => new Promise((r) => life.timeout(r, ms)),
    requestId: () => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
  });
  const kulkasState = kulkasStore.state;
  const { getInventoryTasIkan, fetchKulkasData, moveTasToKulkas, runTasBatchAction, runKulkasAction, sellDailyBagIkan } = kulkasStore;
  let autoKulkasPending = false;
  let lastAutoKulkasAttempt = 0;
  let renderIkanPanel: (() => void) | null = null;

  function getCheapestTasPriceCoin(items: TasFish[]): number | null {
    const cheapest = getCheapestTasFish(items);
    if (!cheapest) return null;
    return roundCoin((Number(cheapest.hargaMilli) || 0) / 1000);
  }

  function maybeAutoMoveTasToKulkas() {
    if (
      !mancingConfig.autoPindahKulkas ||
      autoKulkasPending ||
      kulkasState.busy ||
      kulkasState.noFridge ||
      pancingProfile.tasIkan <= 0
    ) {
      return false;
    }
    const now = performance.now();
    if (now - lastAutoKulkasAttempt < 12000) return false;
    lastAutoKulkasAttempt = now;
    autoKulkasPending = true;
    (async () => {
      try {
        const r = await moveTasToKulkas();
        if (r.ok && r.moved && r.moved > 0) {
          updateStatusMsg(
            "🧊 Pindah ke Kulkas",
            `${r.moved} ikan laut dipindah otomatis ke Kulkas (Tas kosong kembali).`,
            "#67e8f9"
          );
        } else if (!r.ok && kulkasState.noFridge) {
          updateStatusMsg("⚠️ Kulkas Belum Ada", "Pasang kulkas di rumah agar Auto Pindah Kulkas bekerja.", "#f59e0b");
        }
      } finally {
        autoKulkasPending = false;
      }
    })();
    return true;
  }

  // Smart Tas: jika punya Kulkas yang masih muat, pindahkan isi Tas ke Kulkas dulu.
  // Jika belum punya Kulkas atau Kulkas penuh, makan (BUKAN menjual) ikan termurah agar 1 slot Tas selalu tersisa untuk ikan termahal.
  function maybeSmartTasTrim() {
    if (
      !mancingConfig.smartTas ||
      smartTasPending ||
      kulkasState.busy ||
      pancingProfile.tasMaks <= 1 ||
      pancingProfile.tasIkan < pancingProfile.tasMaks
    ) {
      return false;
    }
    const now = performance.now();
    if (now - lastSmartTasAttempt < 12000) return false;
    lastSmartTasAttempt = now;
    smartTasPending = true;
    (async () => {
      try {
        if (!kulkasState.noFridge) {
          const kRes = await moveTasToKulkas();
          if (kRes?.ok && kRes.moved && kRes.moved > 0) {
            lastSmartTasAttempt = 0;
            updateStatusMsg(
              "🧊 Smart Tas → Kulkas",
              `${kRes.moved} ikan dipindah ke Kulkas (Tas lega kembali).`,
              "#67e8f9"
            );
            return;
          }
        }
        if (!kulkasState.hasDailyIkanLaut || kulkasState.ikanLaut.length !== pancingProfile.tasIkan) {
          await fetchKulkasData(true, true);
        }
        const cheapest = getCheapestTasFish(kulkasState.ikanLaut);
        const fishId = getTasFishId(cheapest);
        if (!cheapest || !fishId) return;
        const res = await fetch("/api/pancing", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aksi: "habiskan", id: cheapest.lemparId, pilihan: "makan" })
        });
        if (res.ok) {
          lastSmartTasAttempt = 0;
          kulkasState.ikanLaut = (kulkasState.ikanLaut || []).filter(f => getTasFishId(f) !== fishId);
          pancingProfile.tasIkan = Math.max(0, pancingProfile.tasIkan - 1);
          const koinStr = (Number(cheapest.hargaMilli || 0) / 1000).toFixed(2);
          updateStatusMsg(
            "🔥 Smart Tas",
            `Makan ${cheapest.nama} (${koinStr} koin) — sisakan 1 slot tas untuk ikan lebih mahal.`,
            "#fbbf24"
          );
          await fetchPancingData(true);
        }
      } finally {
        smartTasPending = false;
      }
    })();
    return true;
  }

  async function fetchSpots(forceRefresh = false) {
    const age = performance.now() - lastTitikFetchTime;
    const ttl = forceRefresh ? 15000 : 180000;
    if (cachedTitik.length > 0 && age < ttl) {
      return cachedTitik;
    }
    await fetchPancingData(true);
    return cachedTitik;
  }


  let lastRamaiSpotsSig = "";

  function renderSonarRamaiSpots() {
    const el = document.getElementById("ks-mancing-ramai-spots");
    if (!el) return;

    const spots = cachedTitik.length > 0 ? cachedTitik : liveShipData.titik;
    if (!pancingProfile.loaded && (!spots || spots.length === 0)) {
      el.innerHTML = `<span style="color: #9ca3af;">Ramai: Memuat peta...</span>`;
      lastRamaiSpotsSig = "";
      return;
    }

    const ramaiSpots = getReachableRamaiSpots(spots, pancingProfile.lepasM || 0);
    // Tampilkan hanya spot dalam ≥25m (maks 4 teratas) agar rapi 1 baris; bila rotasi ini tidak punya ≥25m, tampilkan maks 3 terdalam
    const deepSpots = ramaiSpots.filter((s) => s.depthM >= 25);
    const displaySpots = (deepSpots.length > 0 ? deepSpots : ramaiSpots).slice(0, deepSpots.length > 0 ? 4 : 3);
    const sig = displaySpots.map((s) => `${s.depthM}:${s.bars}:${Math.round(s.kaya * 100)}`).join("|") + `@${pancingProfile.lepasM || 0}`;
    if (sig === lastRamaiSpotsSig && el.dataset?.ksRendered === "1") return;
    lastRamaiSpotsSig = sig;
    if (el.dataset) el.dataset.ksRendered = "1";

    if (displaySpots.length === 0) {
      el.innerHTML = `<span style="color: #9ca3af;">Ramai: <b style="color: #fbbf24;">Tidak ada di jangkauan kapal</b></span>`;
      return;
    }

    const chipsHtml = displaySpots.map((s) => {
      const isDeep30 = s.depthM >= 30;
      const isDeep25 = s.depthM >= 25;
      const distTxt = liveShipData.synced
        ? ` · jarak ${Math.round(Math.hypot(s.x - liveShipData.x, s.z - liveShipData.z))}m`
        : "";
      const tierTxt = isDeep30 ? "≥30m (Kuwe GT)" : isDeep25 ? "25–29m (Barakuda)" : "<25m";
      const tip = `${s.depthM}m · ${s.bars}/5 bar · ${tierTxt} (${Math.round(s.kaya * 100)}% kaya)${distTxt}`;
      const bg = isDeep30
        ? "rgba(74, 222, 128, 0.16)"
        : isDeep25
        ? "rgba(45, 212, 191, 0.15)"
        : "rgba(255, 255, 255, 0.06)";
      const border = isDeep30
        ? "rgba(74, 222, 128, 0.42)"
        : isDeep25
        ? "rgba(45, 212, 191, 0.38)"
        : "rgba(255, 255, 255, 0.14)";
      const color = isDeep30
        ? "#86efac"
        : isDeep25
        ? "#5eead4"
        : "#d1d5db";
      return `<span title="${escapeHtml(tip)}" style="display:inline-flex;align-items:center;padding:1px 6px;border-radius:5px;background:${bg};border:1px solid ${border};color:${color};font-size:9.5px;font-weight:700;line-height:1.35;white-space:nowrap;">${s.depthM}m · ${s.bars}/5</span>`;
    }).join("");

    el.innerHTML =
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;" title="Hijau: ≥30m (Kuwe GT) · Teal: 25–29m (Barakuda) · Abu: <25m">` +
        `<span style="color:#9ca3af;font-size:9.5px;font-weight:700;flex-shrink:0;">Ramai</span>` +
        `<div style="display:flex;flex-wrap:wrap;gap:4px;flex:1;min-width:0;">${chipsHtml}</div>` +
      `</div>`;
  }


  // ---- Pemilihan spot & anti-dempet: logika murni di ./spots.ts; state (jejak penumpang, kunci titik) di sini ----
  const companionTrack: CompanionTrack = new Map(); // id -> { startX, startZ, startAt, companionUntil }
  let spotOffsetLock: SpotLock | null = null; // { key, x, z, pickedAt }
  let lastPlayerNudgeAt = 0;

  function getForeignOtherBoats() {
    return filterCrewFromOthers(liveShipData.others || [], getBoatmateNames(crewState.kru), companionTrack, performance.now());
  }

  function pickOffsetPointInSpot(spot: PickSpot | null | undefined, spots: unknown, otherBoats: unknown, target: DepthTarget | null | undefined, bounds: SafeBounds, { forceRepick = false } = {}) {
    const picked = pickOffsetPointInSpotFor(spot, spots, otherBoats, target, bounds, {
      lock: spotOffsetLock,
      lepasM: pancingProfile.lepasM || 0,
      now: performance.now(),
      forceRepick
    });
    if (picked) spotOffsetLock = picked.lock;
    return picked;
  }

  function findBestCrowdedSpot(spots: SeaSpot[] | null | undefined, shipX: number, shipZ: number, target: DepthTarget | null = null) {
    const ranked = rankFishingAreas(spots, shipX, shipZ, target || getTargetDepth(), pancingProfile.lepasM || 0);
    // Spot Lock (histeresis) hanya saat sedang menuju spot.
    return pickBestCrowdedSpot(ranked, isNavigating ? currentTargetSpot : null);
  }

  let activeTurnPulseTimer: Disposer | null = null;
  // State kemudi autopilot (haluan macet, polaritas belok) dimiliki ./autopilot.ts.
  const steer = createSteerState();
  let kbGasDown = false;
  let navBestDist = Infinity;
  let navLastProgressTime = 0;

  function releaseKeyboardSteer() {
    if (activeTurnPulseTimer) {
      activeTurnPulseTimer();
      activeTurnPulseTimer = null;
    }
    if (kbGasDown) {
      kbGasDown = false;
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
    }
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyA", key: "a", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowLeft", key: "ArrowLeft", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight", key: "ArrowRight", bubbles: true }));
  }

  function steerShip(gas: number, belok: number) {
    const g = clampUnit(gas);
    const b = clampUnit(belok);
    steer.lastCommandedBelok = b;

    // 1. Direct analog engine steering via game-bridge/page.ts (halus & presisi tanpa konflik keyboard)
    window.dispatchEvent(new CustomEvent("ks_mancing_steer", {
      detail: { gas: g, belok: b }
    }));

    if (liveShipData.hasSetInput) {
      if (kbGasDown || activeTurnPulseTimer) {
        releaseKeyboardSteer();
      }
      return;
    }

    // 2. Fallback keyboard jika setInput belum tersedia
    if (g > 0.1) {
      if (!kbGasDown) {
        kbGasDown = true;
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w", bubbles: true }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
      }
    } else if (kbGasDown) {
      kbGasDown = false;
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
    }

    if (activeTurnPulseTimer) {
      activeTurnPulseTimer();
      activeTurnPulseTimer = null;
    }

    if (Math.abs(b) < 0.05) {
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyA", key: "a", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d", bubbles: true }));
    } else {
      const pulseMs = turnPulseMs(b);
      const activeKey = b > 0 ? { code: "KeyA", key: "a" } : { code: "KeyD", key: "d" };
      const otherKey = b > 0 ? { code: "KeyD", key: "d" } : { code: "KeyA", key: "a" };
      window.dispatchEvent(new KeyboardEvent("keyup", { ...otherKey, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { ...activeKey, bubbles: true }));
      activeTurnPulseTimer = life.timeout(() => {
        window.dispatchEvent(new KeyboardEvent("keyup", { ...activeKey, bubbles: true }));
        window.dispatchEvent(new CustomEvent("ks_mancing_steer", {
          detail: { gas: g, belok: 0 }
        }));
        activeTurnPulseTimer = null;
      }, pulseMs);
    }
  }

  function readBoundaryToastState() {
    const scope = document.querySelector<HTMLElement>('[data-testid="pancing"]');
    if (!scope) return "";
    const text = (scope.textContent || "").toLowerCase();
    if (text.includes("batas kapalmu")) return "north_ship_limit";
    if (text.includes("batas area mancing") || text.includes("putar balik")) return "area_limit";
    return "";
  }

  function startAutopilotToSpot(spot: NavSpot, shipX: number, shipZ: number, shipH: number, shipLaju = liveShipData.laju || 0) {
    if (!isNavigating) {
      isNavigating = true;
      navStartTime = performance.now();
      navBestDist = Infinity;
      navLastProgressTime = navStartTime;
      beginSteer(steer, shipH);
    }
    currentTargetSpot = spot._origSpot || spot;

    const step = planAutopilotStep(steer, {
      target: { x: spot.x, z: spot.z },
      shipX,
      shipZ,
      shipH,
      shipLaju,
      lepasM: pancingProfile.lepasM || 0,
      synced: Boolean(liveShipData.synced)
    });
    steerShip(step.gas, step.belok);

    const degOff = Math.round((step.absDiff * 180) / Math.PI);
    const apLive = formatAutopilotLiveStatus(spot, step.dist, degOff, {
      detouringPier: step.detouringPier,
      avoidingWall: step.avoidingWall
    });
    updateStatusMsg(apLive.title, apLive.detail, "#2dd4bf");
  }

  // ---- Titik jemput Naik bareng (kapten & penumpang berkumpul agar saling terlihat di realtime) ----
  let pickupArrived = false;
  // Host yang sedang menjemput & sudah dekat: tamu cukup diam di tempat (Host yang datang ke posisinya)
  const GUEST_WAIT_FOR_HOST_M = 400;
  function guestShouldWaitForHost() {
    const lob = lobbyState.active && lobbyState.role === "guest" ? lobbyState.lobby : null;
    if (!lob || lob.status !== "jemput" || !lob.spot || !liveShipData.synced) return false;
    return Math.hypot(lob.spot.x - liveShipData.x, lob.spot.z - liveShipData.z) <= GUEST_WAIT_FOR_HOST_M;
  }

  // Target jemput Host: posisi tamu terdekat yang dilaporkan ke lobby (dijepit ke perairan aman, menjauhi dermaga);
  // tanpa posisi tamu -> titik jemput tetap.
  function getHostPickupTarget(guests: LobbyMemberView[]): { x: number; z: number; name: string | null } {
    let best: { d: number; x: number; z: number; name: string } | null = null;
    for (const m of guests) {
      const pos = m?.pos;
      if (!pos || typeof pos.x !== "number" || typeof pos.z !== "number") continue;
      const d = Math.hypot(pos.x - liveShipData.x, pos.z - liveShipData.z);
      if (!best || d < best.d) best = { d, x: pos.x, z: pos.z, name: m.name };
    }
    if (!best) return { ...PICKUP_POINT, name: null };
    const b = getBoatSafeBounds(pancingProfile.lepasM || 0);
    let x = Math.max(b.safeX0, Math.min(b.safeX1, best.x));
    let z = Math.max(b.safeZ0, Math.min(b.safeZ1, best.z));
    if (x > PIER_OBSTACLE.xMin && x < PIER_OBSTACLE.xMax && z > PIER_OBSTACLE.zMin) z = PIER_OBSTACLE.clearZ;
    return { x, z, name: best.name };
  }

  function sailToPickup(detail: string, target: { x: number; z: number } = PICKUP_POINT) {
    if (!liveShipData.synced) return "nodata";
    const d = Math.hypot(target.x - liveShipData.x, target.z - liveShipData.z);
    if (d <= PICKUP_ARRIVE_M || (pickupArrived && d <= PICKUP_ARRIVE_M * 2)) {
      pickupArrived = true;
      stopAutopilot();
      return "arrived";
    }
    pickupArrived = false;
    startAutopilotToSpot(
      { id: "titik-jemput", x: target.x, z: target.z, r: PICKUP_ARRIVE_M, kaya: 0, isRamai: false, depth: 0 },
      liveShipData.x, liveShipData.z, liveShipData.h, liveShipData.laju || 0
    );
    updateStatusMsg(`🚏 Menuju Titik Jemput · ${Math.round(d)}m`, detail, "#38bdf8");
    return "sailing";
  }

  const pilotPickup = { arrivedAt: 0, cooldownUntil: 0, logged: false, timedOutNames: new Set() };
  function pilotPickupStep() {
    const active = pilotPickupStepInner();
    hostPickupActive = active;
    return active;
  }
  function pilotPickupStepInner() {
    if (mancingConfig.crewMode !== "pilot" || !mancingConfig.autoNavigasi) return false;
    // Cek tamu dari Host Lobby yang sudah di-ACC di extension tapi belum naik ke kapal: kembali ke titik penjemputan!
    const lowerName = (v: unknown) => String(v || "").trim().toLowerCase();
    const penumpangKapal = new Set((crewState.kru?.penumpang || []).map(p => lowerName(p?.nama)));
    const terkirimKapal = new Set((crewState.kru?.terkirim || []).map(p => lowerName(p?.nama)));
    const kursiKapal = Number(crewState.kru?.kursi) || 0;
    const kapalPenuhInGame = kursiKapal > 0 && penumpangKapal.size >= kursiKapal;
    const pendingLobbyGuests = (lobbyState.active && lobbyState.role === "host" && Array.isArray(lobbyState.lobby?.members))
      ? lobbyState.lobby.members.filter(m => {
          if (!m.accepted || m.aboard) return false;
          const key = lowerName(m.name);
          if (penumpangKapal.has(key)) return false; // sudah naik in-game, status lobby belum sinkron
          // Kursi in-game sudah habis: tamu tanpa ajakan terkirim tidak mungkin naik, jangan ditunggu
          if (kapalPenuhInGame && !terkirimKapal.has(key)) return false;
          return true;
        })
      : [];
    if (pendingLobbyGuests.length === 0) {
      pilotPickup.arrivedAt = 0;
      pilotPickup.logged = false;
      pilotPickup.cooldownUntil = 0;
      pilotPickup.timedOutNames.clear();
      pickupArrived = false;
      return false;
    }
    const nowP = performance.now();
    const pendingKeys = pendingLobbyGuests.map(m => lowerName(m.name));
    // Ajakan in-game sudah terkirim ke tamu lobby & belum dijawab: tahan posisi (jangan berangkat ke spot ramai)
    const awaitingInGame = pendingLobbyGuests.filter(m => terkirimKapal.has(lowerName(m.name)));
    if (awaitingInGame.length) {
      stopAutopilot();
      pilotPickup.arrivedAt = 0;
      updateStatusMsg(
        `📨 Menunggu ACC In-Game · ${awaitingInGame.map(m => m.name).join(", ")}`,
        "Ajakan naik sudah terkirim · tahan posisi sampai tamu naik atau ajakan kedaluwarsa",
        "#38bdf8"
      );
      return true;
    }
    // Tamu baru di-ACC setelah jemputan sebelumnya timeout: cooldown lama tidak berlaku untuknya
    if (pilotPickup.cooldownUntil && pendingKeys.some(k => !pilotPickup.timedOutNames.has(k))) {
      pilotPickup.cooldownUntil = 0;
      pilotPickup.timedOutNames.clear();
      pilotPickup.arrivedAt = 0;
      pilotPickup.logged = false;
    }
    if (nowP < pilotPickup.cooldownUntil) return false;
    const visibleNow = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    const names = pendingLobbyGuests.map(m => m.name).join(", ");
    if (!pilotPickup.logged) {
      pilotPickup.logged = true;
      extKruLogPush("jemput-mulai", { kru: names });
    }
    const nearLobbyGuests = pendingLobbyGuests.filter(m => visibleNow.has(String(m.name || "").trim().toLowerCase()));
    let res = "arrived";
    if (nearLobbyGuests.length) {
      // Kru terlihat di dekat: diam di sini & kirim ajakan in-game (tidak perlu ke titik jemput)
      stopAutopilot();
      autoInviteLobbyGuests(lobbyState.lobby);
    } else {
      const target = getHostPickupTarget(pendingLobbyGuests);
      res = sailToPickup(
        target.name
          ? `Menuju posisi ${target.name} (kapal harus saling terlihat agar bisa diajak in-game)`
          : `Menjemput kru lobby ${names} di titik jemput (posisi tamu belum diketahui)`,
        target
      );
    }
    if (res === "arrived") {
      if (!pilotPickup.arrivedAt) pilotPickup.arrivedAt = nowP;
      const left = Math.max(0, Math.ceil((PICKUP_WAIT_MS - (nowP - pilotPickup.arrivedAt)) / 1000));
      if (nowP - pilotPickup.arrivedAt > PICKUP_WAIT_MS) {
        extKruLogPush("jemput-timeout", { kru: names });
        pilotPickup.cooldownUntil = nowP + PICKUP_RETRY_MS;
        pilotPickup.timedOutNames = new Set(pendingKeys);
        pilotPickup.arrivedAt = 0;
        pilotPickup.logged = false;
        pickupArrived = false;
        return false;
      }
      updateStatusMsg(
        nearLobbyGuests.length ? `📨 Mengajak Kru · ${nearLobbyGuests.map(m => m.name).join(", ")}` : "🚏 Menunggu Kru di Titik Jemput",
        nearLobbyGuests.length ? `Kru terlihat dekat · menunggu naik in-game (${left}s)` : `${names} belum terlihat · tunggu ${left}s lalu lanjut mancing`,
        "#38bdf8"
      );
    }
    return true;
  }

  function stopAutopilot(reasonMsg?: string) {
    if (isNavigating) {
      isNavigating = false;
      currentTargetSpot = null;
      endSteer(steer);
      releaseKeyboardSteer();
      steerShip(0, 0);
      if (reasonMsg) {
        updateStatusMsg("🎯 Tiba di Spot Ramai!", reasonMsg, "#22c55e");
      }
    }
  }

  // 1. Ganti Umpan Milik Sendiri & (Opt-in) Auto Beli Umpan saat habis
  function scheduleBaitShopAction({ preferredBaitId = null, allowBuy = false }: { preferredBaitId?: string | null; allowBuy?: boolean } = {}) {
    if (autoUmpanPending) return;
    autoUmpanPending = true;

    updateStatusMsg(
      allowBuy ? "🛒 Cek / Beli Umpan..." : "🪱 Ganti Umpan...",
      allowBuy ? "Membuka toko umpan..." : "Membuka daftar umpan milikmu...",
      "#38bdf8"
    );

    function proceedInShop(sheetToko: HTMLElement) {
      function readShopBaitStok(id: string) {
        const shortId = id.replace("umpan-", "");
        const btnPilih = sheetToko.querySelector<HTMLButtonElement>(`[data-testid=\"pancing-pilih-${id}"], [data-testid="pancing-pilih-${shortId}"]`);
        const txt = (btnPilih?.textContent || "").toLowerCase();
        const m = txt.match(/punya\s*(\d+)/i);
        const apiStok = pancingProfile.umpanList?.find(u => u.id === id)?.stok ?? 0;
        const stok = m?.[1] ? parseInt(m[1], 10) : apiStok;
        return { btnPilih, stok, shortId };
      }

      function equipExistingBait(btnPilih: HTMLButtonElement, label: string) {
        updateStatusMsg("🪱 Pakai Umpan Tersedia!", `Memasang ${label} tanpa beli baru...`, "#22c55e");
        naturalClick(btnPilih);
        life.timeout(() => {
          const btnTutup = sheetToko.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          life.timeout(() => {
            autoUmpanPending = false;
            fetchPancingData(true);
            updateMancingUI();
          }, getActionDelay(0));
        }, getActionDelay(0));
      }

      const isTernakMode = mancingConfig.strategiUmpan === "ternak-ikan";
      const isJustGoMode = mancingConfig.strategiUmpan === "just-go";
      const isLautLepasMode = usesIkanCumiBait();
      const labelMap: Record<string, string> = {
        "umpan-ikan": "Ikan Kecil Hidup",
        "umpan-cacing": "Cacing Laut",
        "umpan-cumi": "Potongan Cumi",
        "umpan-udang": "Udang Hidup"
      };

      // Prioritaskan umpan terpilih yang sudah dimiliki sebelum membeli baru
      const selectedBait = preferredBaitId || getActiveSelectedBait();
      const defaultOwnedOrder = isJustGoMode
        ? [selectedBait]
        : isLautLepasMode
        ? ["umpan-ikan", "umpan-cumi"]
        : isTernakMode
        ? (allowBuy || mancingConfig.ternakMode === "agresif" ? ["umpan-cacing"] : ["umpan-ikan", "umpan-cacing"])
        : [selectedBait];
      const checkOrder = [
        ...(preferredBaitId ? [preferredBaitId] : []),
        ...defaultOwnedOrder
      ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

      for (const baitId of checkOrder) {
        const info = readShopBaitStok(baitId);
        if (info.btnPilih && !info.btnPilih.disabled && info.stok > 0) {
          equipExistingBait(info.btnPilih, `${labelMap[baitId] || baitId} (${info.stok})`);
          return;
        }
      }

      // Jika auto-beli dimatikan -> tutup toko & berhenti aman (TIDAK pernah membeli)
      if (!allowBuy || !mancingConfig.autoUmpan) {
        life.timeout(() => {
          const btnTutup = sheetToko.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          life.timeout(() => {
            autoUmpanPending = false;
            toggleAutoMancing(false, {
              title: "⚠️ Umpan Habis!",
              detail: `Stok ${labelMap[selectedBait] || "umpan"} habis & Auto Umpan mati. Aktifkan Auto Umpan atau beli manual di toko.`,
              color: "#f59e0b"
            });
          }, getActionDelay(0));
        }, getActionDelay(0));
        return;
      }

      // Umpan ikan tidak tersedia dibeli di toko (hanya dari hasil ternak)
      const targetPref = isTernakMode ? "umpan-cacing" : isLautLepasMode ? "umpan-cumi" : selectedBait;
      if (targetPref === "umpan-ikan") {
        life.timeout(() => {
          const btnTutup = sheetToko.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          life.timeout(() => {
            autoUmpanPending = false;
            toggleAutoMancing(false, {
              title: "⚠️ Stok Umpan Ikan Habis!",
              detail: "Ikan Kecil Hidup tidak bisa dibeli di toko. Pilih Cacing/Udang/Cumi di Gas Aja atau gunakan template Ternak.",
              color: "#f59e0b"
            });
          }, getActionDelay(0));
        }, getActionDelay(0));
        return;
      }

      // Step 2 (Opt-in Auto Beli Umpan): Pilih paket jumlah (5 jika sisa slot <= 5 atau saldo < 5, selain itu 10)
      life.timeout(() => {
        const qtyButtons = Array.from(sheetToko.querySelectorAll<HTMLButtonElement>('button[role="radio"]'));
        const btn10 = qtyButtons.find(b => (b.textContent || "").trim() === "10");
        const btn5 = qtyButtons.find(b => (b.textContent || "").trim() === "5");
        const sisaJual = pancingProfile.loaded ? Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni) : 30;
        const sisaSlot = pancingProfile.loaded
          ? sisaJual + Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan)
          : 50;
        const remainingTargetSlots = mancingConfig.stopRule === "sell-full" ? sisaJual : sisaSlot;
        const lowCoinPack5 = pancingProfile.loaded && pancingProfile.saldoKoin < 5.0;
        const preferPack5 = (mancingConfig.stopRule !== "bait-empty" && remainingTargetSlots > 0 && remainingTargetSlots <= 5) || lowCoinPack5;
        if (preferPack5 && btn5) naturalClick(btn5);
        else if (btn10) naturalClick(btn10);
        else if (btn5) naturalClick(btn5);

        // Step 3: Klik tombol beli umpan yang dipilih (kecuali Ternak selalu beli Cacing Laut)
        life.timeout(() => {
          const btnBeliCumi = sheetToko.querySelector<HTMLButtonElement>('[data-testid="pancing-beli-cumi"], [data-testid="pancing-beli-umpan-cumi"]');
          const btnBeliUdang = sheetToko.querySelector<HTMLButtonElement>('[data-testid="pancing-beli-udang"], [data-testid="pancing-beli-umpan-udang"]');
          const btnBeliCacing = sheetToko.querySelector<HTMLButtonElement>('[data-testid="pancing-beli-cacing"], [data-testid="pancing-beli-umpan-cacing"]');

          let targetBeli: HTMLButtonElement | null = null;
          let namaUmpan = labelMap[targetPref] || "Umpan";
          let targetPilihId = targetPref.replace("umpan-", "");

          if (targetPref === "umpan-cacing" && btnBeliCacing && !btnBeliCacing.disabled) {
            targetBeli = btnBeliCacing;
            namaUmpan = isTernakMode ? "Cacing Laut (Ternak Umpan Ikan)" : "Cacing Laut";
            targetPilihId = "cacing";
          } else if (targetPref === "umpan-udang" && btnBeliUdang && !btnBeliUdang.disabled) {
            targetBeli = btnBeliUdang;
            namaUmpan = "Udang Hidup";
            targetPilihId = "udang";
          } else if (targetPref === "umpan-cumi" && btnBeliCumi && !btnBeliCumi.disabled) {
            targetBeli = btnBeliCumi;
            namaUmpan = "Potongan Cumi";
            targetPilihId = "cumi";
          }

          if (targetBeli) {
            updateStatusMsg("🛒 Beli Umpan...", `Membeli ${namaUmpan}...`, "#22c55e");
            naturalClick(targetBeli);
            mancingStats.umpanDibeli += preferPack5 ? 5 : 10;

            // Step 4: Klik tombol pakai/pilih umpan tersebut
            life.timeout(() => {
              const btnPilih = sheetToko.querySelector<HTMLButtonElement>(`[data-testid=\"pancing-pilih-${targetPilihId}"], [data-testid="pancing-pilih-umpan-${targetPilihId}"]`);
              if (btnPilih) naturalClick(btnPilih);
              updateStatusMsg("✅ Umpan Terpasang!", `${namaUmpan} siap digunakan`, "#22c55e");

              // Step 5: Tutup sheet toko umpan
              life.timeout(() => {
                const btnTutup = sheetToko.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
                if (btnTutup) naturalClick(btnTutup);

                // Step 6: Jeda alami setelah sheet tertutup sebelum lempar kail
                life.timeout(() => {
                  autoUmpanPending = false;
                  fetchPancingData(true);
                  updateMancingUI();
                }, getActionDelay(0));
              }, getActionDelay(0));
            }, getActionDelay(0));
          } else {
            // Saldo koin tidak cukup untuk beli umpan
            life.timeout(() => {
              const btnTutup = sheetToko.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              life.timeout(() => {
                autoUmpanPending = false;
                toggleAutoMancing(false, {
                  title: "⚠️ Saldo Koin Kurang!",
                  detail: "Tidak cukup koin untuk beli umpan otomatis.",
                  color: "#ef4444"
                });
              }, getActionDelay(0));
            }, getActionDelay(0));
          }
        }, getActionDelay(0));
      }, getActionDelay(0));
    }

    // Step 1: Jika toko sudah terbuka, langsung proses. Jika belum, klik tombol buka toko.
    const existingSheet = document.querySelector<HTMLElement>('[data-testid="pancing-toko"]');
    if (existingSheet) {
      proceedInShop(existingSheet);
      return;
    }

    const btnBukaToko = document.querySelector<HTMLButtonElement>('[data-testid="pancing-umpan"]');
    if (!btnBukaToko) {
      autoUmpanPending = false;
      return;
    }

    naturalClick(btnBukaToko);
    life.timeout(() => {
      const sheetToko = document.querySelector<HTMLElement>('[data-testid="pancing-toko"]');
      if (sheetToko) {
        proceedInShop(sheetToko);
      } else {
        autoUmpanPending = false;
      }
    }, getActionDelay(0));
  }

  function scheduleSwitchOwnedBait(preferredBaitId: string | null = null) {
    scheduleBaitShopAction({ preferredBaitId, allowBuy: false });
  }

  function scheduleAutoBuyUmpan(preferredBaitId: string | null = null) {
    scheduleBaitShopAction({ preferredBaitId, allowBuy: true });
  }

  // 1b. Auto-ganti Joran Karang ke joran terbaik non-karang saat Mode Ternak (dengan notif)
  function scheduleSwitchTernakRod() {
    if (
      ternakRodSwitchPending ||
      autoUmpanPending ||
      autoUpgradePending ||
      isSheetOpen() ||
      mancingConfig.strategiUmpan !== "ternak-ikan"
    ) {
      return false;
    }
    const curJoran = String(pancingProfile.joranId || "").toLowerCase();
    if (!curJoran.includes("karang")) return false;
    const now = performance.now();
    if (now - lastTernakRodSwitchTime < 15000) return false;
    lastTernakRodSwitchTime = now;

    const btnBukaKapal = document.querySelector<HTMLButtonElement>('[data-testid="pancing-buka-kapal"]');
    if (!btnBukaKapal) return false;

    ternakRodSwitchPending = true;
    updateStatusMsg("🎣 Ganti Joran Ternak...", "Mengganti Joran karang ke joran terbaik non-karang...", "#22c55e");
    naturalClick(btnBukaKapal);

    life.timeout(() => {
      const sheetKapal = document.querySelector<HTMLElement>('[data-testid="pancing-kapal"]');
      if (!sheetKapal) {
        ternakRodSwitchPending = false;
        return;
      }
      const tabJoran = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-tab-joran"]');
      if (!tabJoran) {
        const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
        if (btnTutup) naturalClick(btnTutup);
        life.timeout(() => { ternakRodSwitchPending = false; }, getActionDelay(0));
        return;
      }
      naturalClick(tabJoran);

      life.timeout(() => {
        let chosen = null;
        for (const cand of NON_KARANG_ROD_PRIORITY) {
          const btn = sheetKapal.querySelector<HTMLButtonElement>(`[data-testid=\"pancing-joran-pilih-${cand.id}"]`);
          if (btn && !btn.disabled) {
            chosen = { ...cand, btn };
            break;
          }
        }
        if (chosen) {
          naturalClick(chosen.btn);
          pancingProfile.joranId = chosen.id;
          pancingProfile.joranNama = chosen.nama;
          try {
            localStorage.setItem("ks-pancing-joran", chosen.id);
          } catch (_) {}
          ternakRodSwitchNotice = `✓ Joran karang diganti ke ${chosen.nama} (terbaik non-karang).`;
          updateStatusMsg("🎣 Joran Ternak Diganti", `Joran karang diganti ke ${chosen.nama} (terbaik non-karang).`, "#22c55e");
        }
        life.timeout(() => {
          const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          life.timeout(() => {
            ternakRodSwitchPending = false;
            updateMancingUI();
          }, getActionDelay(0));
        }, getActionDelay(0));
      }, getActionDelay(0));
    }, getActionDelay(0));
    return true;
  }

  // 2. Auto Upgrade Peralatan Paling Worth It (Joran & Pendingin) dengan Natural Human Jitter
  function scheduleAutoUpgrade() {
    if (autoUpgradePending || isSheetOpen()) return;
    const now = performance.now();
    // Cek upgrade berkala tiap 60 detik agar tidak mengganggu lemparan
    if (now - lastUpgradeCheckTime < 60000) return;
    lastUpgradeCheckTime = now;
    autoUpgradePending = true;

    const btnBukaKapal = document.querySelector<HTMLButtonElement>('[data-testid="pancing-buka-kapal"]');
    if (!btnBukaKapal) {
      autoUpgradePending = false;
      return;
    }

    updateStatusMsg("⚓ Cek Upgrade...", "Membuka katalog joran...", "#a855f7");
    naturalClick(btnBukaKapal);

    // Step 1: Tunggu natural jitter hingga sheet kapal terbuka
    life.timeout(() => {
      const sheetKapal = document.querySelector<HTMLElement>('[data-testid="pancing-kapal"]');
      if (!sheetKapal) {
        autoUpgradePending = false;
        return;
      }

      // Step 2: Buka Tab Joran
      const tabJoran = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-tab-joran"]');
      if (!tabJoran) {
        const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
        if (btnTutup) naturalClick(btnTutup);
        life.timeout(() => { autoUpgradePending = false; }, getActionDelay(0));
        return;
      }

      naturalClick(tabJoran);

      life.timeout(() => {
        // Step 3: Cari joran bernilai tinggi: Samudra (120k) -> Tonda (60k) -> Karang (30k)
        const btnBeliSamudra = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-beli-joran-samudra"]');
        const btnBeliTonda = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-beli-joran-tonda"]');
        const btnBeliKarang = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-beli-joran-karang"]');

        let targetJoran: HTMLButtonElement | null = null;
        let namaJoran = "";
        let idJoran = "";

        const isTernakMode = mancingConfig.strategiUmpan === "ternak-ikan";
        if (btnBeliSamudra && !btnBeliSamudra.disabled && !upgradeFailedMap["joran-samudra"]) {
          targetJoran = btnBeliSamudra;
          namaJoran = "Joran Samudra (2x Ikan Raksasa)";
          idJoran = "joran-samudra";
        } else if (btnBeliTonda && !btnBeliTonda.disabled && !upgradeFailedMap["joran-tonda"]) {
          targetJoran = btnBeliTonda;
          namaJoran = "Joran Tonda (1.8x Ikan Cepat)";
          idJoran = "joran-tonda";
        } else if (!isTernakMode && btnBeliKarang && !btnBeliKarang.disabled && !upgradeFailedMap["joran-karang"]) {
          targetJoran = btnBeliKarang;
          namaJoran = "Joran Karang (1.8x Ikan Karang)";
          idJoran = "joran-karang";
        }

        if (targetJoran) {
          updateStatusMsg("✨ Auto-Upgrade!", `Membeli ${namaJoran}...`, "#a855f7");
          naturalClick(targetJoran);

          // Step 4: Pilih joran yang baru dibeli
          life.timeout(() => {
            const btnPilih = sheetKapal.querySelector<HTMLButtonElement>(`[data-testid=\"pancing-joran-pilih-${idJoran}"]`);
            if (btnPilih && !btnPilih.disabled) {
              naturalClick(btnPilih);
              mancingStats.upgradeTerpasang.push(namaJoran);
            } else {
              // Pembelian gagal (misal koin belum cukup) -> tandai agar tidak spam coba lagi dan pakai joran terbaik
              upgradeFailedMap[idJoran] = true;
              const pilihSamudra = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-samudra"]');
              const pilihTonda = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-tonda"]');
              const pilihKarang = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-karang"]');

              if (pilihSamudra && !pilihSamudra.disabled) naturalClick(pilihSamudra);
              else if (pilihTonda && !pilihTonda.disabled) naturalClick(pilihTonda);
              else if (pilihKarang && !pilihKarang.disabled) naturalClick(pilihKarang);
            }

            // Step 5: Tutup sheet kapal
            life.timeout(() => {
              const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              life.timeout(() => {
                autoUpgradePending = false;
                updateMancingUI();
              }, getActionDelay(0));
            }, getActionDelay(0));
          }, getActionDelay(0));
        } else {
          // Jika joran sudah dibeli, pastikan joran terbaik yang dimiliki aktif dipakai
          const pilihSamudra = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-samudra"]');
          const pilihTonda = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-tonda"]');
          const pilihKarang = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-joran-pilih-joran-karang"]');

          if (pilihSamudra && !pilihSamudra.disabled && !pilihSamudra.getAttribute("aria-pressed")) {
            naturalClick(pilihSamudra);
          } else if (pilihTonda && !pilihTonda.disabled && !pilihTonda.getAttribute("aria-pressed")) {
            naturalClick(pilihTonda);
          } else if (!isTernakMode && pilihKarang && !pilihKarang.disabled && !pilihKarang.getAttribute("aria-pressed")) {
            naturalClick(pilihKarang);
          }

          // Cek Tab Tambahan (Pendingin: tambah kapasitas tas ikan untuk Max Cuan, sisakan minimal 10 koin untuk Umpan Cumi)
          const tabTambahan = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-tab-tambahan"]');
          const hasGoodRod = !!(
            (pilihSamudra && !pilihSamudra.disabled) ||
            (pilihTonda && !pilihTonda.disabled)
          );
          if (tabTambahan && hasGoodRod && pancingProfile.saldoKoin >= 10 && !upgradeFailedMap["pendingin"]) {
            life.timeout(() => {
              naturalClick(tabTambahan);
              life.timeout(() => {
                const btnPendingin = sheetKapal.querySelector<HTMLButtonElement>('[data-testid="pancing-tambahan-beli-pendingin"]');
                if (btnPendingin && !btnPendingin.disabled) {
                  updateStatusMsg("❄️ Upgrade Pendingin!", "Menambah kapasitas tas ikan...", "#a855f7");
                  naturalClick(btnPendingin);
                  mancingStats.upgradeTerpasang.push("pendingin");
                }
                life.timeout(() => {
                  const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
                  if (btnTutup) naturalClick(btnTutup);
                  life.timeout(() => {
                    autoUpgradePending = false;
                    fetchPancingData(true);
                  }, getActionDelay(0));
                }, getActionDelay(0));
              }, getActionDelay(0));
            }, getActionDelay(0));
          } else {
            // Tutup sheet kapal
            life.timeout(() => {
              const btnTutup = sheetKapal.querySelector<HTMLButtonElement>('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              life.timeout(() => {
                autoUpgradePending = false;
              }, getActionDelay(0));
            }, getActionDelay(0));
          }
        }
      }, getActionDelay(0));
    }, getActionDelay(0));
  }

  let stopStatusOverride: StopStatus | null = null;

  async function toggleAutoMancing(forceState?: boolean, customStopStatus: StopStatus | null = null) {
    const nextState = typeof forceState === "boolean" ? forceState : !mancingConfig.autoMancing;
    stopAfterCatch = false;
    stopAfterCatchSawCast = false;
    pendingPlanChange = null;
    boatTools.resetRodAdjust();
    if (nextState) {
      stopStatusOverride = null;
      strikePending = false;
      castScheduler.cancel();
      lootPending = false;
      autoUmpanPending = false;
      autoUpgradePending = false;
      autoKulkasPending = false;
      pendingBlockedSince = 0;
      lemparPhaseSince = 0;
      updateStatusMsg("🔄 Sinkronisasi Data...", "Mengambil data mancing hari ini...", "#38bdf8");
      await fetchPancingData(true);

      if (!pancingProfile.loaded) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "⚠️ Status Mancing Belum Siap",
          detail: pancingProfile.loadError || "Gagal mengambil data /api/pancing. Muat ulang sebelum menyalakan fitur.",
          color: "#f59e0b"
        };
        updateMancingUI();
        return;
      }

      if (!mancingConfig.strategiUmpan) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "⚠️ Pilih Strategi Dulu",
          detail: "Pilih strategi umpan di dropdown sebelum mulai memancing.",
          color: "#f59e0b"
        };
        updateMancingUI();
        return;
      }

      if (mancingConfig.strategiUmpan === "laut-lepas") {
        const readiness = getLautLepasReadiness();
        if (!readiness.ready) {
          mancingConfig.autoMancing = false;
          const missing = [
            !readiness.kapalOk ? `${LAUT_LEPAS_KAPAL_LABEL} (laut lepas ≥${LAUT_LEPAS_MIN_LEPAS_M}m, sekarang ${readiness.kapalNama || "kapal"} ${readiness.lepasM}m)` : "",
            !readiness.joranOk ? "Joran samudra terpasang" : ""
          ].filter(Boolean).join(" & ");
          stopStatusOverride = {
            title: "⚠️ Syarat Laut Lepas Belum Lengkap",
            detail: `Butuh ${missing}. Pakai kapal & joran itu di game lalu muat ulang status.`,
            color: "#f59e0b"
          };
          updateMancingUI();
          return;
        }
      }

      const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
      const sisaTas = Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan);
      const isTernakAgresif =
        mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
      if (isTernakAgresif) {
        const targetVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
        const umpanIkanStokNow = getOwnedBaitStock("umpan-ikan");
        if (targetVal > 0 && umpanIkanStokNow >= targetVal) {
          toggleAutoMancing(false, {
            title: `🏆 Target ${umpanIkanStokNow}/${targetVal} Umpan Ikan Tercapai!`,
            detail: `Stok Ikan Kecil Hidup sudah mencapai target (${umpanIkanStokNow}). Auto-Mancing berhenti otomatis.`,
            color: "#22c55e"
          });
          return;
        }
      }
      const stopReason = isTernakAgresif ? null : evaluateStopRule(mancingConfig.stopRule, pancingProfile);

      if (stopReason) {
        stopStatusOverride = { ...stopReason, color: "#f59e0b" };
        mancingConfig.autoMancing = false;
        updateMancingUI();
        return;
      }

      if (sisaJual === 0) {
        updateStatusMsg(`ℹ️ Jatah Jual Habis (${pancingProfile.jualMaks}/${pancingProfile.jualMaks})`, `Tas: ${pancingProfile.tasIkan}/${pancingProfile.tasMaks}. Sisa ikan disimpan di tas untuk besok.`, "#f59e0b");
      } else if (sisaTas === 0) {
        updateStatusMsg(`⚠️ Tas Penuh (${pancingProfile.tasMaks}/${pancingProfile.tasMaks})!`, `Sisa kuota jual BUMDes: ${sisaJual} ekor. Ikan akan langsung dijual.`, "#eab308");
      } else {
        updateStatusMsg("✅ Siap Memancing!", `Hari ini: ${pancingProfile.lempar} celup. Sisa jual: ${sisaJual}, sisa tas: ${sisaTas}.`, "#22c55e");
      }
    } else {
      stopStatusOverride = customStopStatus;
      stopAutopilot();
      releaseGulung();
      resetReelCycle();
      strikePending = false;
      castScheduler.cancel();
      lootPending = false;
      autoUmpanPending = false;
      autoUpgradePending = false;
    }
    mancingConfig.autoMancing = nextState;
    protection.sync(nextState && isMancingPage());
    updateMancingUI();
  }

  function createMancingHUD() {
    if (document.getElementById("ks-mancing-hud")) return;
    ensureMancingHudStyles();

    const hud = document.createElement("div");
    hud.id = "ks-mancing-hud";
    hud.className = "ks-hud";
    hud.role = "region";
    hud.setAttribute("aria-labelledby", "ks-mancing-title");

    hud.innerHTML = renderMancingHudMarkup(lobbyState.serverUrl);

    document.body.appendChild(hud);
    protection.render();

    life.add(makeDraggable(hud, {
      handle: byId("ks-mancing-header") ?? undefined,
      storageKey: "ks_hud_pos_mancing"
    }));
    makeResizable(hud, {
      storageKey: "ks_hud_size_mancing",
      posStorageKey: "ks_hud_pos_mancing",
      minWidth: 320,
      minHeight: 280
    });

    const hudTabs = MANCING_HUD_TABS;

    function setActiveHudTab(tabKey: string, persist = true) {
      const nextTab = VALID_TABS.has(tabKey) ? tabKey : "main";
      mancingConfig.activeTab = nextTab;
      hudTabs.forEach((key) => {
        const tabBtn = document.getElementById(`ks-tab-${key}`);
        const panel = document.getElementById(`ks-panel-${key}`);
        const isActive = key === nextTab;
        if (tabBtn) {
          tabBtn.ariaSelected = String(isActive);
          tabBtn.tabIndex = isActive ? 0 : -1;
        }
        if (panel) panel.style.display = isActive ? (key === "history" ? "flex" : "block") : "none";
      });
      if (nextTab === "lobby") {
        scanServerLobbies();
      } else if (nextTab === "ikan") {
        if (typeof renderIkanPanel === "function") renderIkanPanel();
        fetchKulkasData(false, true);
      }
      if (persist) saveMancingSettings();
    }

    hudTabs.forEach((key) => {
      const tabBtn = document.getElementById(`ks-tab-${key}`);
      if (!tabBtn) return;
      tabBtn.onclick = () => setActiveHudTab(key);
      tabBtn.onkeydown = (event) => {
        const index = hudTabs.indexOf(key);
        const last = hudTabs.length - 1;
        const nextIndex = {
          ArrowLeft: (index + last) % hudTabs.length,
          ArrowRight: (index + 1) % hudTabs.length,
          Home: 0,
          End: last
        }[event.key];
        if (nextIndex === undefined) return;
        event.preventDefault();
        const nextKey = hudTabs[nextIndex] ?? "main";
        setActiveHudTab(nextKey);
        hudEl(`ks-tab-${nextKey}`).focus();
      };
    });

    const mainProfitRow = document.getElementById("ks-main-profit-row");
    if (mainProfitRow) {
      mainProfitRow.onclick = () => {
        setActiveHudTab("history");
        document.getElementById("ks-tab-history")?.focus();
      };
    }

    let minimized = false;
    hudEl("ks-mancing-toggle").onclick = () => {
      minimized = !minimized;
      hudEl("ks-mancing-content").style.display = minimized ? "none" : "flex";
      hudEl("ks-mancing-toggle").ariaExpanded = String(!minimized);
      if (minimized) {
        hud.style.height = "auto";
      } else if (hud.dataset.ksSavedHeight) {
        hud.style.height = hud.dataset.ksSavedHeight;
      }
    };

    const btnMiniWin = document.getElementById("ks-mancing-mini-win");
    if (btnMiniWin) {
      btnMiniWin.onclick = () => {
        const popupWin = window.open(
          window.location.href,
          "ks-mancing-mini",
          "popup=yes,width=460,height=680,left=40,top=40"
        );
        if (!popupWin) {
          updateStatusMsg("⚠️ Popup Diblokir", "Izinkan pop-up atau klik 'Mancing Mini Window' di icon ekstensi.", "#f59e0b");
        }
      };
    }

    hudEl("ks-mancing-start-btn").onclick = () => {
      if (!pancingProfile.loaded) {
        if (!pancingProfile.loading) {
          fetchPancingData(true);
        }
        return;
      }
      toggleAutoMancing();
    };

    const btnLastOne = document.getElementById("ks-mancing-lastone-btn");
    if (btnLastOne) {
      btnLastOne.onclick = () => {
        if (!mancingConfig.autoMancing) return;
        stopAfterCatch = !stopAfterCatch;
        if (stopAfterCatch) {
          const curFase = document.querySelector<HTMLElement>('[data-testid="pancing"]')?.getAttribute("data-fase") || "";
          const hasHasil = Boolean(document.querySelector<HTMLElement>('[data-testid="pancing-hasil"]'));
          stopAfterCatchSawCast = Boolean(
            curFase === "tunggu" ||
            curFase === "sambar" ||
            curFase === "tarik" ||
            curFase === "dapat" ||
            hasHasil ||
            lootPending ||
            castScheduler.isPending() ||
            (activeCastState && !activeCastState.closed)
          );
          updateStatusMsg(
            "Last One Aktif",
            stopAfterCatchSawCast
              ? "Menyelesaikan tangkapan ini lalu berhenti otomatis..."
              : "Menyelesaikan 1 tangkapan lagi lalu berhenti otomatis...",
            "#fbbf24"
          );
        } else {
          stopAfterCatchSawCast = false;
        }
        updateMancingUI();
      };
    }

    function syncHudControlsFromConfig() {
      const setVal = (id: string, val: unknown) => { const el = byId<HTMLInputElement | HTMLSelectElement>(id); if (el) el.value = String(val); };
      const setChk = (id: string, val: unknown) => { const el = byId<HTMLInputElement>(id); if (el) el.checked = Boolean(val); };

      setVal("ks-opt-stop-rule", mancingConfig.stopRule);
      setVal("ks-opt-rod-count", mancingConfig.rodCountMode);
      setVal("ks-opt-sell-method", mancingConfig.sellMethod);
      setVal("ks-opt-sell-min-price", roundCoin(mancingConfig.sellMinPrice).toFixed(2));
      setVal("ks-justgo-umpan", mancingConfig.justGoUmpan);
      setVal("ks-ternak-target", Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0)));

      setChk("ks-opt-natural", mancingConfig.modeNatural);
      setChk("ks-opt-auto-umpan", mancingConfig.autoUmpan);
      setChk("ks-opt-auto-upgrade", mancingConfig.autoUpgrade);
      setChk("ks-opt-jaring-lampu", mancingConfig.autoJaring || mancingConfig.autoLampu);
      setChk("ks-opt-auto-kulkas", mancingConfig.autoPindahKulkas);
      setChk("ks-opt-smart-tas", mancingConfig.smartTas);
      setChk("ks-opt-auto-navigasi", mancingConfig.autoNavigasi);
      setChk("ks-opt-celup", mancingConfig.autoCelup);
      setChk("ks-opt-sentak", mancingConfig.autoSentak);
      setChk("ks-opt-gulung", mancingConfig.autoGulung);
      setChk("ks-opt-simpan", mancingConfig.autoSimpan);
      setChk("ks-opt-jual-penuh", mancingConfig.autoJualTasPenuh || mancingConfig.autoJualSampah);

      const modePill = document.getElementById("ks-mode-pill");
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
      setActiveHudTab(mancingConfig.activeTab, false);
    }

    function applyTemplatePreset(templateKey: string) {
      const preset = MANCING_TEMPLATES[templateKey];
      if (!preset) return;
      Object.assign(mancingConfig, preset);
      if (templateKey === "just-go") {
        if (!VALID_JUSTGO_UMPAN.has(mancingConfig.justGoUmpan)) {
          mancingConfig.justGoUmpan = getEquippedUmpanType() || "umpan-cumi";
        }
        mancingConfig.preferredUmpan = mancingConfig.justGoUmpan;
      }
      mancingConfig.lootMode = "jual-semua";
      mancingConfig.zeroLossGuard = true;
      mancingConfig.selectiveRelease = false;
      mancingConfig.templateCustom = false;
      if (mancingConfig.crewMode === "numpang") {
        mancingConfig.autoNavigasi = false;
      }
      if (isTernakAgresifMode()) {
        mancingConfig.autoUmpan = true;
      }
      stopStatusOverride = null;
      syncHudControlsFromConfig();
      saveMancingSettings();
      updateMancingUI();
    }

    function markSettingsCustomized() {
      if (mancingConfig.strategiUmpan) {
        mancingConfig.templateCustom = true;
      }
      mancingConfig.zeroLossGuard = true;
      mancingConfig.lootMode = "jual-semua";
      const modePill = document.getElementById("ks-mode-pill");
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
      saveMancingSettings();
      updateMancingUI();
    }

    function requestPlanChange(pending: PlanChange | null) {
      if (!pending) return;
      const isNoop =
        (pending.type === "template" && mancingConfig.strategiUmpan === pending.value && !mancingConfig.templateCustom) ||
        (pending.type === "bait" && mancingConfig.justGoUmpan === pending.value) ||
        (pending.type === "castMode" && mancingConfig.justGoCastMode === pending.value) ||
        (pending.type === "ternakMode" && mancingConfig.ternakMode === pending.value);
      if (isNoop) return;

      if (mancingConfig.autoMancing) {
        pendingPlanChange = pending;
        // Kembalikan dropdown umpan ke nilai aktif sampai dikonfirmasi agar tidak memutus sesi berjalan
        const sel = byId<HTMLSelectElement>("ks-justgo-umpan");
        if (sel) sel.value = mancingConfig.justGoUmpan;
        updateMancingUI();
        return;
      }
      commitPlanChange(pending);
    }

    function commitPlanChange(pending: PlanChange | null) {
      if (!pending) return;
      pendingPlanChange = null;
      if (pending.type === "template") {
        applyTemplatePreset(pending.value);
      } else if (pending.type === "bait" && VALID_JUSTGO_UMPAN.has(pending.value)) {
        mancingConfig.justGoUmpan = pending.value;
        mancingConfig.preferredUmpan = pending.value;
        stopStatusOverride = null;
        syncHudControlsFromConfig();
        saveMancingSettings();
        updateMancingUI();
      } else if (pending.type === "castMode" && VALID_CAST_MODES.has(pending.value)) {
        mancingConfig.justGoCastMode = pending.value;
        saveMancingSettings();
        updateMancingUI();
      } else if (pending.type === "ternakMode" && VALID_TERNAK_MODES.has(pending.value)) {
        mancingConfig.ternakMode = pending.value;
        mancingConfig.autoUmpan = pending.value === "agresif";
        stopStatusOverride = null;
        syncHudControlsFromConfig();
        saveMancingSettings();
        updateMancingUI();
      }
    }

    syncHudControlsFromConfig();

    hudEl("ks-tpl-just-go").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "just-go" });
    };
    hudEl("ks-tpl-cumi").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "cumi" });
    };
    hudEl("ks-tpl-ternak").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "ternak-ikan" });
    };
    hudEl("ks-tpl-laut-lepas").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "laut-lepas" });
    };

    hudEl("ks-crew-log-copy").onclick = () => {
      const btnLog = document.getElementById("ks-crew-log-copy");
      const finish = (pageEntries: JsonRecord[]) => {
        const all = [...pageEntries.map((e): JsonRecord => ({ src: "game", ...e })), ...extKruLog]
          .sort((a, b) => String(a.t).localeCompare(String(b.t)));
        const text = `KS Kru log | ${new Date().toISOString()} | mode ${mancingConfig.crewMode}\n` + all.map(e => JSON.stringify(e)).join("\n");
        const done = (ok: boolean) => { if (btnLog) { btnLog.textContent = ok ? `✅ ${all.length} baris disalin` : "⚠️ Gagal menyalin"; life.timeout(() => { btnLog.textContent = "📋 Salin log kru"; }, 2500); } };
        try {
          navigator.clipboard.writeText(text).then(() => done(true), () => { console.log(text); done(false); });
        } catch (_) { console.log(text); done(false); }
      };
      let answered = false;
      const releaseResult = life.listen<CustomEvent<unknown>>(window, "ks_kru_log_dump_result", (e) => { answered = true; releaseResult(); finish(parseKruLogEntries(e.detail)); });
      window.dispatchEvent(new CustomEvent("ks_kru_log_dump"));
      life.timeout(() => { if (!answered) { releaseResult(); finish([]); } }, 800);
    };
    hudEl("ks-crew-card").addEventListener("click", (e) => {
      const btn = closestFrom<HTMLButtonElement>(e, "[data-crew-action]");
      if (!btn || btn.disabled) return;
      const action = btn.dataset.crewAction;
      const id = btn.dataset.crewId;
      if (action === "pin" && id) togglePinCrew(id, btn.dataset.crewNama || "");
      else if (action === "ajak" && id) crewAction(`ajak:${id}`, { aksi: "ajak", teman: id });
      else if ((action === "turunkan" || action === "batal") && id) {
        // Turunkan/Batal manual = sengaja, jadi lepas pin agar tidak langsung diajak ulang
        unpinCrewByName(btn.dataset.crewNama || "");
        crewAction(`${action}:${id}`, { aksi: "turun", id });
      }
      else if (action === "turun-self") crewAction("turun-self", { aksi: "turun" });
    });
    fetchCrewState(true);

    const lobbyUrlInput = byId<HTMLInputElement>("ks-lobby-server-url");
    if (lobbyUrlInput) {
      lobbyUrlInput.onchange = () => {
        lobbyState.serverUrl = lobbyUrlInput.value.trim() || DEFAULT_LOBBY_SERVER;
        try { localStorage.setItem(LOBBY_SERVER_KEY, lobbyState.serverUrl); } catch (_) {}
      };
    }
    const lobbyHostBtn = document.getElementById("ks-lobby-host-btn");
    if (lobbyHostBtn) {
      lobbyHostBtn.onclick = () => {
        if (lobbyState.active && lobbyState.role === "host") stopServerLobby();
        else startHostLobby();
      };
    }
    const lobbyJoinBtn = document.getElementById("ks-lobby-join-btn");
    const lobbyCodeInput = byId<HTMLInputElement>("ks-lobby-code-input");
    if (lobbyJoinBtn) {
      lobbyJoinBtn.onclick = () => {
        if (lobbyState.active && lobbyState.role === "guest") stopServerLobby();
        else joinServerLobby(lobbyCodeInput ? lobbyCodeInput.value : "");
      };
    }
    const lobbyScanBtn = document.getElementById("ks-lobby-scan-btn");
    if (lobbyScanBtn) {
      lobbyScanBtn.onclick = () => scanServerLobbies();
    }
    const lobbyHostInfo = document.getElementById("ks-lobby-host-info");
    if (lobbyHostInfo) {
      lobbyHostInfo.addEventListener("click", (e) => {
        const invBtn = closestFrom(e, "#ks-lobby-invite-btn");
        if (invBtn) {
          const sel = byId<HTMLSelectElement>("ks-lobby-invite-select");
          if (sel && sel.value) inviteFriendToLobby(sel.value);
          return;
        }
        const decideBtn = closestFrom(e, "[data-lobby-decide]");
        if (decideBtn && lobbyState.code) {
          const name = decideBtn.dataset.lobbyName;
          const accept = decideBtn.dataset.lobbyDecide === "accept";
          if (name) decideLobbyMember(lobbyState.code, name, accept);
        }
      });
    }
    const handleGuestLobbyClick = async (e: Event) => {
      const acceptInv = closestFrom(e, "[data-lobby-accept-invite]");
      if (acceptInv) {
        const code = acceptInv.dataset.lobbyAcceptInvite;
        if (!code) return;
        if (lobbyCodeInput) lobbyCodeInput.value = code;
        if (!lobbyState.active) joinServerLobby(code); // terima undangan = join (dapat kursi / antre)
        return;
      }
      const rejectInv = closestFrom(e, "[data-lobby-reject-invite]");
      if (rejectInv) {
        const code = rejectInv.dataset.lobbyRejectInvite;
        if (code) {
          await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(code)}/leave`, "POST", { role: "guest", name: getMyCrewName() });
          scanServerLobbies();
        }
        return;
      }
      const pick = closestFrom(e, "[data-lobby-pick]");
      if (!pick) return;
      const code = pick.dataset.lobbyPick ?? "";
      if (lobbyCodeInput) lobbyCodeInput.value = code;
      joinServerLobby(code);
    };
    const lobbyInvitesEl = document.getElementById("ks-lobby-invites");
    if (lobbyInvitesEl) lobbyInvitesEl.addEventListener("click", handleGuestLobbyClick);
    const lobbyGuestInfo = document.getElementById("ks-lobby-guest-info");
    if (lobbyGuestInfo) lobbyGuestInfo.addEventListener("click", handleGuestLobbyClick);
    renderLobbyPanel();
    restoreLobbySession();

    const justGoUmpanSel = document.getElementById("ks-justgo-umpan");
    if (justGoUmpanSel) {
      justGoUmpanSel.onchange = (e) => {
        if (VALID_JUSTGO_UMPAN.has(formField(e).value)) {
          requestPlanChange({ type: "bait", value: formField(e).value });
        }
      };
    }
    const btnJustGoCelup = document.getElementById("ks-justgo-mode-celup");
    if (btnJustGoCelup) {
      btnJustGoCelup.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "castMode", value: "celup" });
      };
    }
    const btnJustGoLempar = document.getElementById("ks-justgo-mode-lempar");
    if (btnJustGoLempar) {
      btnJustGoLempar.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "castMode", value: "lempar" });
      };
    }
    const btnTernakNormal = document.getElementById("ks-ternak-mode-normal");
    if (btnTernakNormal) {
      btnTernakNormal.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "ternakMode", value: "normal" });
      };
    }
    const btnTernakAgresif = document.getElementById("ks-ternak-mode-agresif");
    if (btnTernakAgresif) {
      btnTernakAgresif.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "ternakMode", value: "agresif" });
      };
    }
    const ternakTargetInput = byId<HTMLInputElement>("ks-ternak-target");
    if (ternakTargetInput) {
      const commitTernakTarget = () => {
        const parsed = Math.round(Number(ternakTargetInput.value));
        const nextVal = Number.isFinite(parsed) && parsed >= 0 ? Math.min(999, parsed) : 5;
        mancingConfig.ternakTarget = nextVal;
        ternakTargetInput.value = String(nextVal);
        saveMancingSettings();
        updateMancingUI();
      };
      ternakTargetInput.onchange = commitTernakTarget;
      ternakTargetInput.onblur = commitTernakTarget;
    }

    const btnPlanCancel = document.getElementById("ks-plan-alert-cancel");
    if (btnPlanCancel) {
      btnPlanCancel.onclick = () => {
        pendingPlanChange = null;
        syncHudControlsFromConfig();
        updateMancingUI();
      };
    }
    const btnPlanConfirm = document.getElementById("ks-plan-alert-confirm");
    if (btnPlanConfirm) {
      btnPlanConfirm.onclick = () => {
        const next = pendingPlanChange;
        pendingPlanChange = null;
        if (next) commitPlanChange(next);
        else updateMancingUI();
      };
    }

    hudEl("ks-opt-natural").onchange = (e) => {
      mancingConfig.modeNatural = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-stop-rule").onchange = (e) => {
      if (VALID_STOP_RULES.has(formField(e).value)) {
        mancingConfig.stopRule = formField(e).value;
        stopStatusOverride = null;
        markSettingsCustomized();
      }
    };
    const rodCountSel = document.getElementById("ks-opt-rod-count");
    if (rodCountSel) {
      rodCountSel.onchange = (e) => {
        if (VALID_ROD_MODES.has(formField(e).value)) {
          mancingConfig.rodCountMode = formField(e).value;
          markSettingsCustomized();
        }
      };
    }
    const sellMethodSel = document.getElementById("ks-opt-sell-method");
    if (sellMethodSel) {
      sellMethodSel.onchange = (e) => {
        if (VALID_SELL_METHODS.has(formField(e).value)) {
          mancingConfig.sellMethod = formField(e).value;
          markSettingsCustomized();
        }
      };
    }
    const sellMinInput = document.getElementById("ks-opt-sell-min-price");
    if (sellMinInput) {
      const applyMinPrice = (raw: unknown) => {
        const parsed = parseFloat(String(raw ?? "").replace(",", "."));
        if (Number.isFinite(parsed) && parsed >= 0) {
          mancingConfig.sellMinPrice = roundCoin(Math.min(100, parsed));
          markSettingsCustomized();
        }
      };
      sellMinInput.onchange = (e) => applyMinPrice(formField(e).value);
      sellMinInput.oninput = (e) => applyMinPrice(formField(e).value);
    }
    hudEl("ks-opt-auto-umpan").onchange = (e) => {
      if (isTernakAgresifMode()) {
        formField(e).checked = true;
        mancingConfig.autoUmpan = true;
        return;
      }
      mancingConfig.autoUmpan = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-auto-upgrade").onchange = (e) => {
      mancingConfig.autoUpgrade = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-jaring-lampu").onchange = (e) => {
      mancingConfig.autoJaring = formField(e).checked;
      mancingConfig.autoLampu = formField(e).checked;
      markSettingsCustomized();
    };
    const autoKulkasChk = document.getElementById("ks-opt-auto-kulkas");
    if (autoKulkasChk) {
      autoKulkasChk.onchange = (e) => {
        mancingConfig.autoPindahKulkas = formField(e).checked;
        if (mancingConfig.autoPindahKulkas) {
          kulkasState.noFridge = false;
          lastAutoKulkasAttempt = 0;
          if (pancingProfile.tasIkan > 0) maybeAutoMoveTasToKulkas();
        }
        saveMancingSettings();
        updateMancingUI();
      };
    }
    const smartTasChk = document.getElementById("ks-opt-smart-tas");
    if (smartTasChk) {
      smartTasChk.onchange = (e) => {
        mancingConfig.smartTas = formField(e).checked;
        if (mancingConfig.smartTas) {
          lastSmartTasAttempt = 0;
          if (pancingProfile.tasIkan >= pancingProfile.tasMaks) maybeSmartTasTrim();
        }
        saveMancingSettings();
        updateMancingUI();
      };
    }

    const ikanPanelRoot = { getElementById: (id: string) => document.getElementById(id) };
    const ikanPanelView = { state: kulkasState, profile: pancingProfile, inventory: getInventoryTasIkan };
    renderIkanPanel = () => renderIkanPanelView(ikanPanelRoot, ikanPanelView);
    bindIkanPanel(ikanPanelRoot, {
      ...ikanPanelView,
      render: () => renderIkanPanel?.(),
      refresh: () => {
        fetchPancingData(true);
        fetchKulkasData(true, true);
      },
      runTasBatchAction,
      moveTasToKulkas,
      runKulkasAction,
      sellDailyBagIkan
    });
    hudEl("ks-opt-auto-navigasi").onchange = (e) => {
      mancingConfig.autoNavigasi = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-celup").onchange = (e) => {
      mancingConfig.autoCelup = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-sentak").onchange = (e) => {
      mancingConfig.autoSentak = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-gulung").onchange = (e) => {
      mancingConfig.autoGulung = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-simpan").onchange = (e) => {
      mancingConfig.autoSimpan = formField(e).checked;
      markSettingsCustomized();
    };
    hudEl("ks-opt-jual-penuh").onchange = (e) => {
      mancingConfig.autoJualTasPenuh = formField(e).checked;
      mancingConfig.autoJualSampah = formField(e).checked;
      markSettingsCustomized();
    };

    // Ambil data profil harian awal begitu HUD terpasang
    fetchPancingData(false);
  }

  function updateMancingUI() {
    const btn = byId<HTMLButtonElement>("ks-mancing-start-btn");
    const countEl = document.getElementById("ks-mancing-count");
    const lastEl = document.getElementById("ks-mancing-last");
    const statusEl = document.getElementById("ks-mancing-status");
    const sonarInfoEl = document.getElementById("ks-mancing-sonar-info");

    const statHariIniEl = document.getElementById("ks-stat-hari-ini");
    const statTasEl = document.getElementById("ks-stat-tas");
    const statJualEl = document.getElementById("ks-stat-jual");
    const statSaldoEl = document.getElementById("ks-stat-saldo");
    const statKapalEl = document.getElementById("ks-stat-kapal");
    const statFiturKapalEl = document.getElementById("ks-stat-fitur-kapal");
    const statJoranEl = document.getElementById("ks-stat-joran");
    const statUmpanEl = document.getElementById("ks-stat-umpan");

    if (pancingProfile.loaded) {
      if (statHariIniEl) {
        statHariIniEl.textContent = `${pancingProfile.lempar}`;
      }
      if (statTasEl) {
        statTasEl.textContent = `${pancingProfile.tasIkan}/${pancingProfile.tasMaks}`;
        statTasEl.style.color = pancingProfile.tasIkan >= pancingProfile.tasMaks ? "#ef4444" : "#4ade80";
      }
      if (statJualEl) {
        const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
        statJualEl.textContent = `${pancingProfile.jualHariIni}/${pancingProfile.jualMaks}`;
        statJualEl.style.color = sisaJual === 0 ? "#f59e0b" : "#fbbf24";
      }
      if (statSaldoEl) {
        statSaldoEl.textContent = `${pancingProfile.saldoKoin.toFixed(2)} koin`;
      }
      if (statKapalEl) {
        const jarakText = pancingProfile.lepasM > 0 ? `+${pancingProfile.lepasM}m lepas` : "Teluk (0m lepas)";
        statKapalEl.textContent = `${pancingProfile.kapalNama} · ${jarakText}`;
      }
      if (statFiturKapalEl) {
        const fiturRow = document.getElementById("ks-stat-fitur-row");
        const hasAnyFeature = Boolean(pancingProfile.hasJaring || pancingProfile.hasLampu);
        if (fiturRow) fiturRow.style.display = hasAnyFeature ? "flex" : "none";
        const jaringText = pancingProfile.hasJaring
          ? `Jaring ${pancingProfile.jaringSisa}/${pancingProfile.jaringHarian}`
          : "";
        const lampuText = pancingProfile.hasLampu ? "Lampu Ada" : "";
        statFiturKapalEl.textContent = [jaringText, lampuText].filter(Boolean).join(" · ") || "Tanpa Fitur";
        statFiturKapalEl.style.color = hasAnyFeature ? "#4ade80" : "#94a3b8";
      }
      if (statJoranEl) {
        statJoranEl.textContent = pancingProfile.joranNama || pancingProfile.joranId;
      }
      if (statUmpanEl) {
        const activeType = getEquippedUmpanType();
        const labelMap: Record<string, string> = {
          "umpan-ikan": "Ikan Kecil Hidup",
          "umpan-cumi": "Potongan Cumi",
          "umpan-udang": "Udang Hidup",
          "umpan-cacing": "Cacing Laut"
        };
        const apiEntry = Array.isArray(pancingProfile.umpanList)
          ? pancingProfile.umpanList.find(u => u.id === activeType)
          : null;
        const domStok = readUmpanStok();
        const stok = domStok >= 0 ? domStok : (apiEntry?.stok ?? 0);
        const nama = apiEntry?.nama || labelMap[activeType] || activeType;
        statUmpanEl.textContent = `${nama} (${stok})`;
        statUmpanEl.style.color = stok <= 0 ? "#f87171" : "#f3f4f6";
      }
    }

    if (sonarInfoEl) {
      const sonar = readSonar();
      sonarInfoEl.textContent = formatSonarText(sonar);
    }
    renderSonarRamaiSpots();

    renderMancingPlan();
    renderCrewPanel();

    const hud = document.getElementById("ks-mancing-hud");
    if (hud) {
      const jaringWrap = document.getElementById("ks-opt-jaring-lampu-wrap");
      const noBoatExtras = pancingProfile.loaded && !pancingProfile.hasJaring && !pancingProfile.hasLampu;
      if (jaringWrap) {
        jaringWrap.style.display = noBoatExtras ? "none" : "flex";
      }

      const featureInputs = hud.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="number"], select');
      featureInputs.forEach((input) => {
        const noBoatSupport = input.id === "ks-opt-jaring-lampu" && noBoatExtras;
        const lockAutoUmpan = input.id === "ks-opt-auto-umpan" && isTernakAgresifMode();
        const locked = !pancingProfile.loaded || noBoatSupport || lockAutoUmpan;
        input.disabled = locked;
        if (noBoatSupport) input.checked = false;
        if (lockAutoUmpan) {
          mancingConfig.autoUmpan = true;
          input.checked = true;
        }
        if (input.parentElement) {
          if (input.tagName === "SELECT" || input.type === "number") {
            input.style.opacity = locked ? "0.55" : "1";
            input.style.cursor = locked ? "not-allowed" : (input.type === "number" ? "text" : "pointer");
          } else {
            input.parentElement.style.opacity = locked ? "0.55" : "1";
            input.parentElement.style.cursor = locked ? "not-allowed" : "pointer";
          }
        }
      });

      const sellMinWrap = document.getElementById("ks-sell-min-wrap");
      if (sellMinWrap) {
        sellMinWrap.style.display = mancingConfig.sellMethod === "above-min" ? "flex" : "none";
      }

      const rodWrap = document.getElementById("ks-rod-count-wrap");
      const rodSel = byId<HTMLSelectElement>("ks-opt-rod-count");
      if (rodWrap) {
        const boatMax = Math.max(1, Math.min(3, Math.round(Number(pancingProfile.joranMaks)) || 1));
        const showRodSetting = pancingProfile.loaded && boatMax > 1 && mancingConfig.strategiUmpan !== "numpang";
        rodWrap.style.display = showRodSetting ? "block" : "none";
        if (rodSel) {
          const opt2 = rodSel.querySelector<HTMLOptionElement>('option[value="2"]');
          const opt3 = rodSel.querySelector<HTMLOptionElement>('option[value="3"]');
          if (opt2) opt2.disabled = boatMax < 2;
          if (opt3) {
            opt3.disabled = boatMax < 3;
            opt3.style.display = boatMax >= 3 ? "" : "none";
          }
          if (mancingConfig.rodCountMode === "3" && boatMax < 3) {
            rodSel.value = "2";
          }
        }
      }

      const justGoOpts = document.getElementById("ks-just-go-opts");
      if (justGoOpts) {
        justGoOpts.style.display = mancingConfig.strategiUmpan === "just-go" ? "flex" : "none";
      }
      const justGoCastButtons = [
        { el: byId<HTMLButtonElement>("ks-justgo-mode-celup"), key: "celup" },
        { el: byId<HTMLButtonElement>("ks-justgo-mode-lempar"), key: "lempar" }
      ];
      justGoCastButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.justGoCastMode === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const ternakOpts = document.getElementById("ks-ternak-opts");
      if (ternakOpts) {
        ternakOpts.style.display = mancingConfig.strategiUmpan === "ternak-ikan" ? "flex" : "none";
      }
      const ternakModeButtons = [
        { el: byId<HTMLButtonElement>("ks-ternak-mode-normal"), key: "normal" },
        { el: byId<HTMLButtonElement>("ks-ternak-mode-agresif"), key: "agresif" }
      ];
      ternakModeButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.ternakMode === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const tplButtons = [
        { el: byId<HTMLButtonElement>("ks-tpl-just-go"), key: "just-go" },
        { el: byId<HTMLButtonElement>("ks-tpl-cumi"), key: "cumi" },
        { el: byId<HTMLButtonElement>("ks-tpl-ternak"), key: "ternak-ikan" },
        { el: byId<HTMLButtonElement>("ks-tpl-laut-lepas"), key: "laut-lepas" }
      ];
      tplButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.strategiUmpan === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const tplBadge = document.getElementById("ks-tpl-badge");
      const tplDesc = document.getElementById("ks-tpl-desc");
      if (tplBadge) {
        if (!mancingConfig.strategiUmpan) {
          tplBadge.textContent = "Wajib pilih";
          tplBadge.style.color = "#f59e0b";
        } else {
          const baseName = mancingConfig.strategiUmpan === "just-go"
            ? "Gas Aja"
            : mancingConfig.strategiUmpan === "cumi"
            ? "Cumi"
            : mancingConfig.strategiUmpan === "laut-lepas"
            ? "Laut Lepas"
            : mancingConfig.strategiUmpan === "numpang"
            ? "Numpang"
            : mancingConfig.ternakMode === "agresif"
            ? "Ternak Agresif"
            : "Ternak Umpan";
          tplBadge.textContent = mancingConfig.templateCustom ? `${baseName} · Custom` : `${baseName} ✓`;
          tplBadge.style.color = mancingConfig.templateCustom ? "#fbbf24" : "#4ade80";
        }
      }
      if (tplDesc) {
        if (mancingConfig.strategiUmpan === "just-go") {
          const baitLabel = umpanShortName(mancingConfig.justGoUmpan);
          const castLabel = mancingConfig.justGoCastMode === "lempar" ? "Lempar" : "Celup";
          tplDesc.textContent = `↳ ${baitLabel} · ${castLabel} · Jual Semua (> modal umpan).`;
        } else if (mancingConfig.strategiUmpan === "cumi") {
          tplDesc.textContent = "↳ Langsung pakai Cumi ke ≥25m (Celup · Jual Semua).";
        } else if (mancingConfig.strategiUmpan === "ternak-ikan") {
          const tVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
          tplDesc.textContent = mancingConfig.ternakMode === "agresif"
            ? (tVal > 0
              ? `↳ Cacing dangkal (2–10m) ➔ kumpul ${tVal} umpan-ikan lalu stop; non-umpan jual (> modal)/simpan agar tak rugi.`
              : "↳ Cacing dangkal (2–10m) ➔ terus kumpul umpan-ikan; non-umpan jual (> modal)/simpan agar tak rugi.")
            : `↳ Cacing dangkal (2–10m) ➔ kumpul ${getTernakBatchTarget()} umpan-ikan ➔ ≥25m (2.3×).`;
        } else if (mancingConfig.strategiUmpan === "numpang") {
          const st = readNumpangState();
          tplDesc.textContent = st.aboard
            ? `↳ Ikut kapal ${st.kaptenNama || "teman"} · Umpan-ikan/Cumi · Celup · kemudi oleh kapten.`
            : "↳ Tunggu ajakan teman ➔ auto Naik ➔ Celup di kapalnya (tidak melempar dari perahu sendiri).";
        } else if (mancingConfig.strategiUmpan === "laut-lepas") {
          const ready = getLautLepasReadiness();
          const syarat = ready.isNumpang
            ? "Numpang kapal kapten"
            : ready.ready
            ? `${ready.kapalNama || "Kapal"} & Joran Samudra siap`
            : `Kurang: ${[!ready.kapalOk ? LAUT_LEPAS_KAPAL_LABEL : "", !ready.joranOk ? "Joran samudra" : ""].filter(Boolean).join(" + ")}`;
          tplDesc.textContent = `↳ Umpan-ikan ➔ fallback Cumi · laut lepas ≥${LAUT_LEPAS_TARGET_DEPTH}m (marlin/layaran/tuna) · ${syarat}.`;
        } else {
          tplDesc.textContent = "Pilih template di atas untuk langsung mengisi Settings.";
        }
      }

      const stopRuleSel = document.getElementById("ks-opt-stop-rule");
      const maxSell = pancingProfile.jualMaks || 30;
      const maxTotal = maxSell + (pancingProfile.tasMaks || 20);
      if (stopRuleSel) {
        const optAll = stopRuleSel.querySelector('option[value="all-full"]');
        const optSell = stopRuleSel.querySelector('option[value="sell-full"]');
        if (optAll) optAll.textContent = `Jual + Tas Penuh (${maxTotal}/${maxTotal})`;
        if (optSell) optSell.textContent = `Jatah Jual Habis (${maxSell}/${maxSell})`;
      }

      const summaryEl = document.getElementById("ks-settings-summary");
      if (summaryEl) {
        const minStr = roundCoin(mancingConfig.sellMinPrice).toFixed(2);
        const lootText = mancingConfig.sellMethod === "above-min"
          ? `Jual ikan >= ${minStr} koin, sisanya Simpan`
          : "Jadikan umpan bila ada, selain itu Jual semua";
        const stopText = mancingConfig.stopRule === "sell-full"
          ? `stop ${maxSell}/${maxSell} jual`
          : mancingConfig.stopRule === "bait-empty"
          ? "lanjut sampai umpan habis"
          : `stop ${maxTotal}/${maxTotal} penuh`;
        summaryEl.textContent = `${lootText} · ${stopText}.`;
      }

      const autoUmpanWrap = document.getElementById("ks-opt-auto-umpan-wrap");
      if (autoUmpanWrap) {
        const buyBaitName = mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Cacing Laut"
          : umpanShortName(getActiveSelectedBait());
        autoUmpanWrap.title = isTernakAgresifMode()
          ? "Terkunci Aktif: mode Ternak Agresif selalu mengaktifkan Auto Umpan untuk membeli Cacing Laut saat stok habis."
          : mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Opt-in (default mati): khusus mode Ternak selalu membeli Cacing Laut saat stok habis."
          : `Opt-in (default mati): otomatis membeli umpan terpilih (${buyBaitName}) saat stok habis.`;
      }
    }

    if (btn) {
      btn.dataset.action = mancingConfig.autoMancing ? "stop" : "";
      if (!pancingProfile.loaded) {
        if (pancingProfile.loading) {
          btn.disabled = true;
          btn.textContent = "Memuat...";



          updateStatusMsg("Mengambil Status...", "Membaca data /api/pancing sebelum fitur aktif...", "#2dd4bf");
        } else if (pancingProfile.loadError) {
          btn.disabled = false;
          btn.textContent = "Muat Ulang";



          updateStatusMsg("Gagal Memuat Status", pancingProfile.loadError, "#fbbf24");
        } else {
          btn.disabled = true;
          btn.textContent = "Menunggu...";



        }
      } else if (!mancingConfig.strategiUmpan && !mancingConfig.autoMancing) {
        btn.disabled = true;
        btn.textContent = "Pilih Preset";



        updateStatusMsg("Pilih Template Mancing", "Klik template Gas Aja, Cumi, atau Ternak sebelum mulai.", "#fbbf24");
      } else if (mancingConfig.autoMancing) {
        btn.disabled = false;

        btn.textContent = "Stop";



      } else {
        btn.disabled = false;

        btn.textContent = "Mulai";



        if (stopStatusOverride) {
          updateStatusMsg(stopStatusOverride.title, stopStatusOverride.detail, stopStatusOverride.color);
        } else if (statusEl) {
          updateStatusMsg("Siap Memancing", "Status terhubung. Tekan Mulai untuk otomatisasi.", "#2dd4bf");
        }
      }
    }

    const lastOneBtn = document.getElementById("ks-mancing-lastone-btn");
    if (lastOneBtn) {
      lastOneBtn.style.display = mancingConfig.autoMancing ? "inline-flex" : "none";
      lastOneBtn.setAttribute("data-armed", stopAfterCatch ? "true" : "false");
      lastOneBtn.textContent = stopAfterCatch ? "Last One ✓" : "Last One";
    }

    const planAlertEl = document.getElementById("ks-plan-change-alert");
    const planAlertMsgEl = document.getElementById("ks-plan-alert-msg");
    if (planAlertEl && planAlertMsgEl) {
      if (pendingPlanChange && mancingConfig.autoMancing) {
        const preview = describePlanChange(
          pendingPlanChange,
          mancingConfig,
          pendingPlanChange.type === "bait"
            ? getOwnedBaitStock(pendingPlanChange.value)
            : pendingPlanChange.type === "template"
            ? getOwnedBaitStock(
                pendingPlanChange.value === "ternak-ikan"
                  ? "umpan-cacing"
                  : pendingPlanChange.value === "cumi" || usesIkanCumiBait(pendingPlanChange.value)
                  ? "umpan-cumi"
                  : mancingConfig.justGoUmpan
              )
            : getOwnedBaitStock(mancingConfig.justGoUmpan)
        );
        planAlertMsgEl.textContent = preview ? preview.detail : "";
        planAlertEl.style.display = preview ? "block" : "none";
      } else {
        planAlertEl.style.display = "none";
      }
    }

    const liveBadge = document.getElementById("ks-mancing-live-badge");
    if (liveBadge) {
      const isLastOne = Boolean(mancingConfig.autoMancing && stopAfterCatch);
      liveBadge.textContent = isLastOne ? "● LAST ONE" : mancingConfig.autoMancing ? "● LIVE" : "IDLE";
      liveBadge.setAttribute("data-live", mancingConfig.autoMancing && !isLastOne ? "true" : "false");
      liveBadge.setAttribute("data-last-one", isLastOne ? "true" : "false");
    }

    const modePill = document.getElementById("ks-mode-pill");
    if (modePill) {
      modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
    }

    const tabHistBtn = document.getElementById("ks-tab-history");
    if (tabHistBtn) {
      tabHistBtn.textContent = mancingStats.history.length > 0
        ? `Riwayat (${mancingStats.history.length})`
        : "Riwayat";
    }
    const tabIkanBtn = document.getElementById("ks-tab-ikan");
    if (tabIkanBtn) {
      tabIkanBtn.textContent = pancingProfile.tasIkan > 0
        ? `Ikan (${pancingProfile.tasIkan})`
        : "Ikan";
    }
    if (mancingConfig.activeTab === "ikan" && typeof renderIkanPanel === "function") {
      renderIkanPanel();
    }
    const tabSetBtn = document.getElementById("ks-tab-settings");
    if (tabSetBtn) {
      tabSetBtn.textContent = mancingConfig.templateCustom ? "Pengaturan •" : "Pengaturan";
    }

    const todayCatches = pancingProfile.loaded
      ? Math.max(pancingProfile.dapat || 0, mancingStats.catches)
      : mancingStats.catches;
    if (countEl) {
      countEl.textContent = `${todayCatches} ekor`;
    }
    const histCatchesEl = document.getElementById("ks-hist-catches");
    if (histCatchesEl) histCatchesEl.textContent = `${todayCatches}`;
    const histLossesEl = document.getElementById("ks-hist-losses");
    if (histLossesEl) histLossesEl.textContent = `${mancingStats.losses}`;

    const timeStats = computeMancingTimeStats(mancingStats.history);
    const primaryAvgMs = timeStats.avgWaitMs !== null ? timeStats.avgWaitMs : timeStats.avgDurationMs;
    const avgWaitMmSs = primaryAvgMs !== null ? formatWaitMmSs(primaryAvgMs) : "-";
    const avgTotalMmSs = timeStats.avgDurationMs !== null ? formatWaitMmSs(timeStats.avgDurationMs) : "-";
    const totalTimeLabel = timeStats.totalDurationMs > 0 ? formatDurationCompact(timeStats.totalDurationMs) : "";
    const avgTooltip = timeStats.sampleCount > 0
      ? `Rata-rata durasi tunggu: ${avgWaitMmSs} · Rata-rata total (+ adu tarik): ${avgTotalMmSs} · Total aktif hari ini: ${totalTimeLabel} (${timeStats.sampleCount} sampel)`
      : "Rata-rata durasi mancing akan muncul setelah tangkapan tercatat.";

    const mainAvgEl = document.getElementById("ks-main-avg-time");
    if (mainAvgEl) {
      mainAvgEl.textContent = avgWaitMmSs;
      mainAvgEl.title = avgTooltip;
    }
    const histAvgEl = document.getElementById("ks-hist-avg-time");
    if (histAvgEl) histAvgEl.textContent = avgWaitMmSs;
    const histAvgWaitEl = document.getElementById("ks-hist-avg-wait");
    if (histAvgWaitEl) {
      histAvgWaitEl.textContent = "";
    }
    const histAvgCard = document.getElementById("ks-hist-avg-card");
    if (histAvgCard) histAvgCard.title = avgTooltip;

    if (lastEl) {
      if (mancingStats.history.length > 0) {
        const itemsHtml = mancingStats.history.map((entry) => {
          if (typeof entry === "string") {
            return `<tr class="ks-hist-item"><td colspan="8" style="color:#e5e7eb;">${escapeHtml(entry)}</td></tr>`;
          }
          if (entry && entry.text) {
            return `<tr class="ks-hist-item"><td colspan="8" style="color:#e5e7eb;">${escapeHtml(entry.text)}</td></tr>`;
          }
          const row = formatHistoryRowData(entry);
          const isNeutralZero = row.profitVal === 0 && (entry.action === "Simpan" || !entry.isLoss);
          const profitColor = isNeutralZero ? "#9ca3af" : row.profitVal > 0 ? "#4ade80" : "#f87171";
          const actionColor = getHistoryActionColor(row.actionText, Boolean(entry.isLoss));

          const catchClockFull = formatCatchClockFull(entry.caughtAt);
          const waitMinText = formatWaitMinutes(entry.waitMs);
          const durCompact = typeof entry.durationMs === "number" ? formatDurationCompact(entry.durationMs) : "";
          const tipParts = [row.lineText];
          if (catchClockFull) tipParts.push(`Waktu: ${catchClockFull}`);
          if (waitMinText) tipParts.push(`Durasi: ${waitMinText}`);
          if (durCompact) tipParts.push(`Total: ${durCompact}`);
          const rowTip = tipParts.join(" · ");

          return `<tr class="ks-hist-item" data-loss="${entry.isLoss ? "true" : "false"}" title="${escapeHtml(rowTip)}">` +
            `<td class="ks-h-time">${escapeHtml(row.timeText)}</td>` +
            `<td class="ks-h-wait">${escapeHtml(row.waitText)}</td>` +
            `<td class="ks-h-bait">${escapeHtml(row.baitText)}</td>` +
            `<td class="ks-h-name">${escapeHtml(row.nameText)}</td>` +
            `<td class="ks-h-weight">${escapeHtml(row.weightText)}</td>` +
            `<td class="ks-h-sell">${row.sellText}</td>` +
            `<td class="ks-h-profit" style="color:${profitColor};">${row.profitText}</td>` +
            `<td class="ks-h-act" style="color:${actionColor};">${escapeHtml(row.actionText)}</td>` +
          `</tr>`;
        }).join("");
        const totalBadge = totalTimeLabel
          ? `<span title="Total waktu aktif mancing hari ini (menunggu + adu tarik)" style="color:#fde68a;font-size:9.5px;font-weight:700;">Total aktif ${escapeHtml(totalTimeLabel)}</span>`
          : "";
        const histHeadHtml =
          `<thead class="ks-hist-head"><tr>` +
            `<th class="ks-h-time">Jam</th>` +
            `<th class="ks-h-wait">Durasi</th>` +
            `<th class="ks-h-bait">Umpan</th>` +
            `<th class="ks-h-name">Hasil</th>` +
            `<th class="ks-h-weight">Berat</th>` +
            `<th class="ks-h-sell">Jual</th>` +
            `<th class="ks-h-profit">Laba</th>` +
            `<th class="ks-h-act">Aksi</th>` +
          `</tr></thead>`;
        lastEl.innerHTML =
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-shrink:0;">` +
            `<span style="color: #9ca3af; font-weight: 800; font-size: 10px;">Riwayat Hari Ini (${mancingStats.history.length})</span>` +
            totalBadge +
          `</div>` +
          `<div class="ks-hist-scroll ks-scroll">` +
            `<table class="ks-hist-table">${histHeadHtml}<tbody>${itemsHtml}</tbody></table>` +
          `</div>`;
      } else {
        lastEl.innerHTML = `<div style="color: #9ca3af; font-weight: 600; font-size: 10.5px; text-align: center; padding: 14px 0;">Belum ada riwayat tangkapan hari ini</div>`;
      }
    }

    const profitEl = document.getElementById("ks-mancing-profit");
    const histProfitEl = document.getElementById("ks-hist-profit");
    const p = mancingStats.totalProfit;
    const sign = p >= 0 ? "+" : "";
    const pColor = p >= 0 ? "#4ade80" : "#f87171";
    if (profitEl) {
      profitEl.textContent = `${sign}${p.toFixed(2)}`;
      profitEl.style.color = pColor;
    }
    if (histProfitEl) {
      histProfitEl.textContent = `${sign}${p.toFixed(2)}`;
      histProfitEl.style.color = pColor;
    }
  }

  function renderMancingPlan() {
    const planEl = document.getElementById("ks-mancing-plan");
    if (!planEl) return;
    const pendingPlan = renderPlanPendingHtml(pancingProfile.loaded, mancingConfig.strategiUmpan);
    if (pendingPlan !== null) {
      planEl.innerHTML = pendingPlan;
      return;
    }
    const selectedBait = getActiveSelectedBait();
    planEl.innerHTML = renderPlanHtml({
      loaded: true,
      strategi: mancingConfig.strategiUmpan,
      ternakMode: mancingConfig.ternakMode,
      justGoCastMode: mancingConfig.justGoCastMode,
      sellMethod: mancingConfig.sellMethod,
      sellMinPrice: mancingConfig.sellMinPrice,
      autoUmpan: mancingConfig.autoUmpan,
      ternakTarget: mancingConfig.ternakTarget,
      equipped: getEquippedUmpanType(),
      stok: readUmpanStok(),
      sonar: readSonar(),
      target: getTargetDepth(),
      umpanIkanStok: getOwnedBaitStock("umpan-ikan"),
      batchTarget: getTernakBatchTarget(),
      selectedBait,
      selectedBaitStock: getOwnedBaitStock(selectedBait),
      desiredRods: getDesiredRodCount(),
      ternakNotice: ternakRodSwitchNotice,
      numpang: () => readNumpangState(),
      readiness: () => getLautLepasReadiness()
    });
  }

  function updateReelMiniBars(reelState: ReelState | null = null) {
    const wrap = document.getElementById("ks-mancing-reel-bars");
    if (!wrap) return;
    if (!reelState) {
      if (wrap.style.display !== "none") wrap.style.display = "none";
      return;
    }
    if (wrap.style.display !== "block") wrap.style.display = "block";
    const tVal = Math.max(0, Math.min(100, Number(reelState.tension) || 0));
    const pVal = Math.max(0, Math.min(100, Number(reelState.progress) || 0));
    const tColor = reelState.color || "#22c55e";
    const tBar = document.getElementById("ks-reel-tension-bar");
    const tTxt = document.getElementById("ks-reel-tension-val");
    const pBar = document.getElementById("ks-reel-progress-bar");
    const pTxt = document.getElementById("ks-reel-progress-val");
    if (tBar) { tBar.style.width = `${tVal.toFixed(0)}%`; tBar.style.backgroundColor = tColor; }
    if (tTxt) { tTxt.textContent = `${tVal.toFixed(0)}%`; tTxt.style.color = tColor; }
    if (pBar) { pBar.style.width = `${pVal.toFixed(0)}%`; }
    if (pTxt) { pTxt.textContent = `${pVal.toFixed(0)}%`; }
  }

  function updateStatusMsg(title: string, detail: string, color = "#2dd4bf", reelState: ReelState | null = null) {
    const statusEl = document.getElementById("ks-mancing-status");
    const detailEl = document.getElementById("ks-mancing-detail");
    if (statusEl) {
      statusEl.textContent = title;
      statusEl.style.color = color;
    }
    if (detailEl && detail) {
      detailEl.textContent = detail;
    }
    updateReelMiniBars(reelState);
    renderMancingPlan();
  }

  // Jaring, lampu malam, dan guard jumlah joran (state cooldown dimiliki ./boat-tools.ts).
  const boatTools = createBoatToolsGuard({
    config: () => mancingConfig,
    profile: () => pancingProfile,
    button: (testId) => document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`),
    sonar: () => readSonar(),
    targetMinDepth: () => getTargetDepth()?.minDepth || 0,
    isNight: () => isNightFromJamText(document.querySelector<HTMLElement>('[data-testid="pancing-jam"]')?.textContent),
    equippedBait: () => getEquippedUmpanType(),
    desiredRods: () => getDesiredRodCount(),
    readActiveRods: (btn) => readActiveRodCount(btn),
    readBoatMaxRods: (btn, fallback) => readBoatMaxRodCount(btn, fallback),
    status: (title, detail, color) => updateStatusMsg(title, detail, color),
    click: (btn) => naturalClick(btn),
    onJaringUsed: () => { mancingStats.jaringUsed++; },
    now: () => performance.now()
  });

  life.add(() => {
    // Urutan: hentikan input yang sedang ditahan & koneksi lobby, lalu proteksi tab dan HUD.
    releaseGulung();
    stopAutopilot();
    stopLobbyHeartbeat();
    lobbySocket.dispose();
    protection.sync(false);
    document.getElementById("ks-mancing-hud")?.remove();
  });

  // Loop Eksekusi Auto-Mancing (40ms)
  life.interval(() => {
    const onMancingPage = isMancingPage();
    protection.sync(onMancingPage && mancingConfig.autoMancing);
    if (!onMancingPage) {
      const hud = document.getElementById("ks-mancing-hud");
      if (hud) hud.remove();
      return;
    }

    createMancingHUD();

    const layar = document.querySelector<HTMLElement>('[data-testid="pancing"]');
    if (!layar) return;

    const fase = layar.getAttribute("data-fase") || "jalan";
    if (mancingConfig.autoMancing && (fase === "lempar" || fase === "tunggu" || fase === "sambar" || fase === "tarik" || fase === "dapat")) {
      hostLastCastPhaseAt = performance.now();
    }

    // Mode Kapal: segarkan status kru (10 dtk) & mode Numpang terima ajakan otomatis walau Auto-Mancing belum Start
    if (!document.hidden) fetchCrewState(false);
    maybeLobbyInstantHeartbeat();
    if (mancingConfig.crewMode === "numpang" && !mancingConfig.autoMancing && (fase === "jalan" || fase === "diam")) {
      const numpang = readNumpangState();
      if (!numpang.aboard) {
        const acceptedGuest = lobbyState.active && lobbyState.role === "guest" && lobbyState.lobby && (() => {
          const myName = String(getMyCrewName() || "").trim().toLowerCase();
          const mem = (lobbyState.lobby.members || []).find(m => String(m.name || "").trim().toLowerCase() === myName);
          return Boolean(mem?.accepted);
        })();
        const naikOtomatis = autoAcceptAjakan();
        if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi && guestShouldWaitForHost()) {
          stopAutopilot();
          updateStatusMsg("🛟 Host Menuju Posisimu", "Host sedang menjemput & sudah dekat · diam di tempat sampai ajakan in-game muncul...", "#38bdf8");
        } else if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi) {
          const res = sailToPickup("Dapat kursi: menuju titik jemput (tepi utara teluk) supaya kapal Host terlihat.");
          if (res === "arrived") {
            updateStatusMsg("🚏 Menunggu Host di Titik Jemput", "Sudah di titik jemput · menunggu kapal Host & ajakan in-game...", "#38bdf8");
          }
        }
      }
    }
    if (mancingConfig.crewMode === "pilot" && !mancingConfig.autoMancing && lobbyState.active && lobbyState.role === "host" && (fase === "jalan" || fase === "diam")) {
      pilotPickupStep();
    }
    const hasilCard = document.querySelector<HTMLElement>('[data-testid="pancing-hasil"]');

    // Passive tracker fase lemparan (fallback bila umpan dimakan / ikan lepas tanpa memunculkan kartu hasil)
    if (fase === "tunggu" || fase === "sambar" || fase === "tarik") {
      if (stopAfterCatch) stopAfterCatchSawCast = true;
      if (!activeCastState || activeCastState.closed) {
        const nowPerf = performance.now();
        const nowWall = Date.now();
        const recentApiCast = lastApiCastBait && !lastApiCastBait.consumed && nowPerf - lastApiCastBait.at < 30000 ? lastApiCastBait : null;
        const resolvedCastBait = (recentApiCast ? recentApiCast.baitType : "") || getEquippedUmpanType();
        const domRods = readActiveRodCount(document.querySelector<HTMLButtonElement>('[data-testid="pancing-kail"]'));
        const resolvedCastRods = recentApiCast ? castRodCount(recentApiCast) : (domRods || 1);
        const startedAt =
          recentApiCast && typeof recentApiCast.wallAt === "number"
            ? Math.min(nowWall, recentApiCast.wallAt)
            : nowWall;
        if (recentApiCast) recentApiCast.consumed = true;
        boatTools.resetRodAdjust();
        wasHiddenDuringCast = Boolean(document.hidden);
        activeCastState = {
          baitType: resolvedCastBait,
          kail: resolvedCastRods,
          startedAt,
          biteAt: fase === "sambar" || fase === "tarik" ? nowWall : null,
          finishedAt: null,
          lastPhase: fase,
          seenInWater: true,
          caught: false,
          lossRecorded: false,
          closed: false
        };
      } else {
        if ((fase === "sambar" || fase === "tarik") && !activeCastState.biteAt) {
          activeCastState.biteAt = Date.now();
        }
        activeCastState.lastPhase = fase;
        activeCastState.seenInWater = true;
        if (document.hidden) wasHiddenDuringCast = true;
      }
    } else if (hasilCard || fase === "dapat") {
      if (activeCastState) {
        if (!activeCastState.finishedAt) activeCastState.finishedAt = Date.now();
        if (!activeCastState.biteAt) activeCastState.biteAt = activeCastState.finishedAt;
        activeCastState.caught = true;
        activeCastState.closed = true;
      }
      wasHiddenDuringCast = false;
    } else if ((fase === "jalan" || fase === "diam") && activeCastState && !activeCastState.closed) {
      const endedCast = activeCastState;
      if (!endedCast.finishedAt) endedCast.finishedAt = Date.now();
      endedCast.closed = true;
      if (endedCast.seenInWater && !endedCast.caught && !endedCast.lossRecorded) {
        life.timeout(() => {
          if (endedCast.caught || endedCast.lossRecorded) return;
          if (document.querySelector<HTMLElement>('[data-testid="pancing-hasil"]')) return;
          const curFase = document.querySelector<HTMLElement>('[data-testid="pancing"]')?.getAttribute("data-fase") || "";
          if (curFase === "tunggu" || curFase === "sambar" || curFase === "tarik" || curFase === "dapat") return;
          const reason =
            endedCast.lastPhase === "tarik"
              ? "lepas"
              : endedCast.lastPhase === "sambar"
              ? "telat_sentak"
              : "dimakan";
          recordBaitLoss({ reason, umpan: endedCast.baitType, castState: endedCast });
        }, 450);
      }
    }

    if (!mancingConfig.autoMancing) return;

    // 1. Fase Tangkapan Selesai (Hasil Ikan)
    if (hasilCard || fase === "dapat") {
      strikePending = false;
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      updateStatusMsg("🎉 Ikan Tertangkap!", "Menyimpan ke tas atau menjual...", "#22c55e");
      if (hasilCard) {
        handleCatch(hasilCard);
      }
      return;
    }

    // 2. Fase Sambar (Ikan Menyambar Umpan!)
    if (fase === "sambar") {
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      updateStatusMsg("⚡ DISAMBAR!", "Menyentak kail alami...", "#f59e0b");
      if (mancingConfig.autoSentak) {
        scheduleNaturalSentak();
      }
      return;
    }

    // 3. Fase Tarik (Adu Tarik / Reel Battle)
    if (fase === "tarik") {
      strikePending = false;
      stopAutopilot();
      // Lepas fokus dari checkbox/select HUD agar focusin tidak memicu a5.current = false di game
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && activeEl.closest && activeEl.closest("#ks-mancing-hud") && typeof activeEl.blur === "function") {
        activeEl.blur();
      }
      if (mancingConfig.autoGulung) {
        const barTali = document.querySelector<HTMLElement>('[data-testid="pancing-bar-tali"]');
        const barIkan = document.querySelector<HTMLElement>('[data-testid="pancing-bar-ikan"]');
        const btnGulung = document.querySelector<HTMLButtonElement>('[data-testid="pancing-gulung"]');
        const isRed = barTali ? barTali.hasAttribute("data-merah") : false;
        const isYellow = barTali ? barTali.hasAttribute("data-kuning") : false;
        const isHolding = !!(btnGulung && btnGulung.hasAttribute("data-tahan"));
        const tension = barTali ? parseFloat(barTali.style.width) || 0 : 0;
        const progress = barIkan ? parseFloat(barIkan.style.width) || 0 : 0;

        // Hysteresis Long-Hold + Proteksi Anti-Putus (segera lepas di >=82% / zona merah tanpa tunggu 160ms,
        // karena surge 1.9x pada ikan sulit 5 naik 85%->100% dalam 135ms) + Proteksi Anti-Kendur (<=15% paksa gulung
        // jauh di atas batas lepas 4% selama 3.2s) + Auto-Recovery bila window.blur melepas a5.current.
        const nowReel = performance.now();
        if (isRed) {
          if (!redDangerSince) redDangerSince = nowReel;
        } else {
          redDangerSince = 0;
        }
        const effectiveMax = mancingConfig.zeroLossGuard ? Math.min(reelTargetMax, 82) : reelTargetMax;
        const redGuardTriggered = mancingConfig.zeroLossGuard && (isRed || tension >= 82);
        const slackGuardTriggered = !isRed && tension <= 15;
        const hitCeiling = tension >= effectiveMax || redGuardTriggered;

        if (hitCeiling) {
          if (!reelCoolingDown) {
            reelCoolingDown = true;
            reelTargetMin = rollReelMin();
          }
          releaseGulung();
        } else if (slackGuardTriggered) {
          // Anti-Kendur: paksa gulung ulang segera agar tidak pernah mendekati zona lepas (<4%)
          if (reelCoolingDown) {
            reelCoolingDown = false;
            reelTargetMax = rollReelMax();
          }
          if (!isGulungActive || !isHolding) {
            isGulungActive = false;
            holdGulung();
          }
        } else if (reelCoolingDown) {
          const safeToHold = !(mancingConfig.zeroLossGuard && isRed);
          if (safeToHold && tension <= reelTargetMin) {
            reelCoolingDown = false;
            reelTargetMax = rollReelMax();
            holdGulung();
          } else {
            releaseGulung();
          }
        } else {
          // Sedang dalam fase tahan panjang (menuju effectiveMax): pulihkan segera bila blur/focusin melepas data-tahan
          if (!isGulungActive || !isHolding) {
            isGulungActive = false;
            holdGulung();
          }
        }

        const color = isRed ? "#ef4444" : isYellow ? "#eab308" : "#22c55e";
        const stateText = isRed
          ? "(BAHAYA: Melepas)"
          : slackGuardTriggered
          ? "(ANTI-KENDUR: Gulung!)"
          : reelCoolingDown
          ? `(Melepas ➔ ${reelTargetMin}%)`
          : `(Tahan Panjang ➔ ${effectiveMax}%)`;
        updateStatusMsg(
          `🔄 Adu Tarik: Ikan ${progress.toFixed(0)}%`,
          `Tegangan: ${tension.toFixed(0)}% ${stateText}`,
          color,
          { tension, progress, color }
        );
      }
      return;
    }

    // 4. Fase Jalan / Diam (Siap Menurunkan Kail / Celup)
    const isUnknownIdlePhase =
      fase !== "jalan" &&
      fase !== "diam" &&
      fase !== "lempar" &&
      fase !== "tunggu" &&
      fase !== "sambar" &&
      fase !== "tarik" &&
      fase !== "dapat" &&
      (isCastButtonReady(findCastButton("celup")) || isCastButtonReady(findCastButton("lempar")));

    if (fase === "jalan" || fase === "diam" || isUnknownIdlePhase) {
      lemparPhaseSince = 0;
      strikePending = false;
      releaseGulung();
      resetReelCycle();

      // 4a. Jika ada jendela modal/sheet game (toko / kapal / tas / kru) yang benar-benar terbuka, JANGAN CELUP KAIL!
      const openSheetEl = getOpenSheetElement();
      if (openSheetEl) {
        stopAutopilot();
        const sheetToko = document.querySelector<HTMLElement>('[data-testid="pancing-toko"]');
        if (sheetToko && isVisibleModalElement(sheetToko) && !autoUmpanPending && mancingConfig.autoUmpan && readUmpanStok() <= 0) {
          scheduleAutoBuyUmpan();
        } else if (!autoUmpanPending && !autoUpgradePending && !autoKulkasPending && !ternakRodSwitchPending) {
          const sheetName =
            openSheetEl.getAttribute?.("aria-label") ||
            openSheetEl.getAttribute?.("data-testid") ||
            "panel game";
          updateStatusMsg("⏸ Menunggu Panel Game...", `Tutup ${sheetName} untuk lanjut memancing otomatis.`, "#f59e0b");
        }
        return;
      }

      // 4b. Cek jika proses loot hasil, lempar kail, auto umpan, upgrade, atau pindah kulkas sedang berlangsung
      if (lootPending || castScheduler.isPending() || autoUmpanPending || autoUpgradePending || autoKulkasPending || smartTasPending || ternakRodSwitchPending) {
        stopAutopilot();
        const nowPending = performance.now();
        if (!pendingBlockedSince) pendingBlockedSince = nowPending;
        const blockedMs = nowPending - pendingBlockedSince;
        if (blockedMs > 15000 && castScheduler.isPending() && !lootPending && !autoUmpanPending && !autoUpgradePending && !autoKulkasPending && !smartTasPending && !ternakRodSwitchPending) {
          castScheduler.cancel();
          pendingBlockedSince = 0;
        } else if (blockedMs > 20000) {
          lootPending = false;
          castScheduler.cancel();
          autoUmpanPending = false;
          autoUpgradePending = false;
          autoKulkasPending = false;
          smartTasPending = false;
          ternakRodSwitchPending = false;
          pendingBlockedSince = 0;
        } else if (blockedMs > 3000) {
          const activeOp = lootPending
            ? "proses hasil ikan"
            : castScheduler.isPending()
            ? "melempar kail"
            : autoUmpanPending
            ? "mengatur umpan"
            : autoUpgradePending
            ? "cek upgrade"
            : ternakRodSwitchPending
            ? "mengganti joran ternak"
            : smartTasPending
            ? "merapikan Smart Tas"
            : "pindah ke kulkas";
          updateStatusMsg("⏳ Menunggu Aksi...", `Menyelesaikan ${activeOp}...`, "#38bdf8");
        }
        return;
      }
      pendingBlockedSince = 0;

      if (mancingConfig.autoPindahKulkas && pancingProfile.tasIkan > 0 && !kulkasState.noFridge) {
        if (maybeAutoMoveTasToKulkas()) {
          stopAutopilot();
          return;
        }
      }

      if (maybeSmartTasTrim()) {
        stopAutopilot();
        return;
      }

      // 4b-1. Last One Guard: selesai 1 tangkapan/lemparan terakhir -> berhenti otomatis sebelum celup lagi
      if (stopAfterCatch && stopAfterCatchSawCast) {
        toggleAutoMancing(false, {
          title: "Selesai (Last One)",
          detail: "Tangkapan terakhir selesai. Auto-Mancing berhenti otomatis.",
          color: "#2dd4bf"
        });
        return;
      }

      // 4b-2. Stop Rule Guard: berhenti otomatis sesuai aturan pilihan (40/40, 20/20 Jual, atau lanjut sampai umpan habis)
      const isTernakAgresif =
        mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
      if (isTernakAgresif) {
        const targetVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
        const umpanIkanStokNow = getOwnedBaitStock("umpan-ikan");
        if (targetVal > 0 && umpanIkanStokNow >= targetVal) {
          toggleAutoMancing(false, {
            title: `🏆 Target ${umpanIkanStokNow}/${targetVal} Umpan Ikan Tercapai!`,
            detail: `Stok Ikan Kecil Hidup sudah mencapai target (${umpanIkanStokNow}). Auto-Mancing berhenti otomatis.`,
            color: "#22c55e"
          });
          return;
        }
      }
      const stopReason = isTernakAgresif ? null : evaluateStopRule(mancingConfig.stopRule, pancingProfile);
      if (stopReason) {
        toggleAutoMancing(false, stopReason);
        return;
      }

      if (document.hidden) {
        stopAutopilot();
        updateStatusMsg("⏸ Menunggu Tab Mancing", "Buka kembali tab untuk melanjutkan lemparan otomatis.", "#f59e0b");
        return;
      }

      // 4b-2b. Mode Ternak: otomatis ganti Joran Karang ke joran terbaik non-karang (dengan notif)
      if (mancingConfig.strategiUmpan === "ternak-ikan" && scheduleSwitchTernakRod()) {
        stopAutopilot();
        return;
      }

      // 4b-3. Alat Profit Kapal (Jaring Umpan Gratis, Lampu Malam, 1-Joran Hemat)
      if (boatTools.check()) {
        stopAutopilot();
        return;
      }

      // 4b-4. Profil Numpang: hanya mancing saat sudah ikut kapal teman; terima ajakan otomatis
      if (mancingConfig.crewMode === "numpang" || mancingConfig.strategiUmpan === "numpang") {
        const numpang = readNumpangState();
        if (numpang.aboard) {
          stopAutopilot(); // kapten yang mengemudi
          pickupArrived = false;
          // Tunggu Host lobby sampai di spot & mulai mancing (kapal bisa diam saat Host masih menjemput kru lain)
          const lob = lobbyState.active && lobbyState.role === "guest" ? lobbyState.lobby : null;
          const kaptenKey = String(numpang.kaptenNama || "").trim().toLowerCase();
          const hostKey = String(lob?.hostName || "").trim().toLowerCase();
          // Host lama (status "berlayar") / Host manual ("standby"): pakai cek kapal stabil saja di bawah.
          const hostPhaseAware = lob && (lob.status === "jemput" || lob.status === "menuju-spot" || lob.status === "mancing");
          if (hostPhaseAware && (!kaptenKey || kaptenKey === hostKey) && lob.status !== "mancing") {
            const why = lob.status === "jemput"
              ? `Kapten ${lob.hostName} masih menjemput kru lain`
              : `Kapten ${lob.hostName} masih menuju spot`;
            updateStatusMsg("⛵ Ikut Kapal · Belum Sampai", `${why} · lempar setelah kapten mulai mancing.`, "#38bdf8");
            return;
          }
          const stab = evaluateBoatStability(shipMotionSamples, performance.now());
          if (!stab.stable) {
            const waitSec = Math.max(0, Math.ceil((NUMPANG_STABLE_WINDOW_MS - stab.stillMs) / 1000));
            updateStatusMsg(
              "⏳ Menunggu Kapal Stabil...",
              stab.reason === "no-data"
                ? `Ikut kapal ${numpang.kaptenNama || "teman"} · menunggu data posisi kapal...`
                : stab.stillMs < 500
                ? `Kapten ${numpang.kaptenNama || ""} masih berlayar · lempar setelah kapal diam ${NUMPANG_STABLE_WINDOW_MS / 1000} dtk.`
                : `Kapal mulai diam · lempar dalam ${waitSec} dtk...`,
              "#38bdf8"
            );
            return;
          }
        }
        if (!numpang.aboard) {
          if (lobbyState.active && lobbyState.role === "guest" && lobbyState.lobby && !numpang.hasAjakan) {
            const myName = String(getMyCrewName() || "").trim().toLowerCase();
            const myMem = (lobbyState.lobby.members || []).find(m => String(m.name || "").trim().toLowerCase() === myName);
            if (!myMem?.accepted) {
              stopAutopilot();
              if (myMem?.waiting) {
                updateStatusMsg(`⏳ Antre Kursi #${Number(myMem.queuePos) || "?"}`, "Kapal Host penuh · otomatis dapat kursi saat ada tamu yang turun.", "#fbbf24");
              } else {
                updateStatusMsg("⏳ Mengambil Kursi Lobby", "Menunggu konfirmasi kursi dari server lobby...", "#fbbf24");
              }
              return;
            }
          }
          if (autoAcceptAjakan()) return;
          if (guestShouldWaitForHost()) {
            stopAutopilot();
            updateStatusMsg("🛟 Host Menuju Posisimu", "Host sedang menjemput & sudah dekat · diam di tempat sampai ajakan in-game muncul...", "#38bdf8");
            return;
          }
          const pengajakJauh = numpang.hasAjakan
            ? `Ajakan ${numpang.pengajak || "kapten"} ada, tapi kapalnya belum terlihat · `
            : "";
          const res = sailToPickup(`${pengajakJauh}Numpang: kumpul di titik jemput (tepi utara teluk) supaya kapal kapten terlihat.`);
          if (res === "sailing") return;
          if (res === "arrived") {
            updateStatusMsg(
              numpang.hasAjakan ? "🚏 Menunggu Kapal Kapten Mendekat" : "🚏 Menunggu Ajakan di Titik Jemput",
              numpang.hasAjakan
                ? `${numpang.pengajak || "Kapten"} belum terlihat · ajakan diterima otomatis begitu kapalnya dekat.`
                : "Profil Numpang: menunggu kapten menjemput & mengajak. Tidak melempar dari perahu sendiri.",
              "#38bdf8"
            );
            return;
          }
          updateStatusMsg(
            "🚣 Menunggu Ajakan Kapal...",
            "Profil Numpang: minta teman mengajakmu naik kapalnya. Tidak melempar dari perahu sendiri.",
            "#38bdf8"
          );
          return;
        }
      }

      // 4c. Cek stok umpan aktif sebelum berlayar: kalau sudah ada umpan (> 0), jangan beli lagi!
      const stokUmpan = readUmpanStok();
      const bodyText = document.body ? document.body.innerText : "";
      const isUmpanHabis = stokUmpan === 0 || (stokUmpan < 0 && bodyText.includes("habis. Beli dulu"));

      if (isUmpanHabis) {
        // Jika umpan terakhir baru saja dilempar (<3 detik), tunggu fase berpindah ke 'tunggu' dulu
        // supaya ikan terakhir tetap diselesaikan sampai selesai (sentak -> gulung -> jual/simpan) baru berhenti.
        if (castScheduler.lastCastAt() > 0 && performance.now() - castScheduler.lastCastAt() < 3000) {
          stopAutopilot();
          updateStatusMsg("🎣 Umpan Terakhir...", "Menunggu lemparan terakhir masuk ke air...", "#38bdf8");
          return;
        }
        stopAutopilot();

        // Prioritaskan ganti gratis ke umpan terpilih yang masih dimiliki:
        const umpanIkanStok = getOwnedBaitStock("umpan-ikan");
        const cacingStok = getOwnedBaitStock("umpan-cacing");
        const selectedBait = getActiveSelectedBait();
        if (mancingConfig.strategiUmpan === "just-go") {
          if (getOwnedBaitStock(selectedBait) > 0) {
            scheduleSwitchOwnedBait(selectedBait);
            return;
          }
          if (selectedBait === "umpan-ikan") {
            toggleAutoMancing(false, {
              title: "⚠️ Stok Umpan Ikan Habis!",
              detail: "Ikan Kecil Hidup tidak bisa dibeli di toko. Pilih Cacing/Udang/Cumi di Gas Aja atau pakai template Ternak.",
              color: "#f59e0b"
            });
            return;
          }
        } else if (mancingConfig.strategiUmpan === "ternak-ikan") {
          if (mancingConfig.ternakMode === "agresif") {
            if (cacingStok > 0) {
              scheduleSwitchOwnedBait("umpan-cacing");
              return;
            }
          } else {
            if (umpanIkanStok > 0) {
              scheduleSwitchOwnedBait("umpan-ikan");
              return;
            }
            if (cacingStok > 0) {
              scheduleSwitchOwnedBait("umpan-cacing");
              return;
            }
          }
        } else if (usesIkanCumiBait()) {
          if (umpanIkanStok > 0) {
            scheduleSwitchOwnedBait("umpan-ikan");
            return;
          }
          if (getOwnedBaitStock("umpan-cumi") > 0) {
            scheduleSwitchOwnedBait("umpan-cumi");
            return;
          }
        } else if (getOwnedBaitStock(selectedBait) > 0) {
          scheduleSwitchOwnedBait(selectedBait);
          return;
        }

        if (mancingConfig.autoUmpan) {
          scheduleAutoBuyUmpan(selectedBait);
          return;
        }

        toggleAutoMancing(false, {
          title: "⚠️ Umpan Habis!",
          detail: `Umpan terakhir selesai & stok ${umpanShortName(selectedBait)} 0. Aktifkan Auto Umpan atau beli manual di toko.`,
          color: "#f59e0b"
        });
        return;
      }

      // 4c-1. Sinkronisasi Umpan untuk Just Go & Cumi: pastikan umpan yang dipasang sesuai pilihan pengguna
      if (mancingConfig.strategiUmpan === "just-go" || mancingConfig.strategiUmpan === "cumi" || usesIkanCumiBait()) {
        const desiredBait = getActiveSelectedBait();
        const equippedNow = getEquippedUmpanType();
        if (desiredBait && equippedNow !== desiredBait) {
          stopAutopilot();
          const desiredStok = getOwnedBaitStock(desiredBait);
          if (desiredStok > 0) {
            updateStatusMsg("🪱 Ganti Umpan Terpilih...", `Memasang ${umpanShortName(desiredBait)} (${desiredStok})...`, "#22c55e");
            scheduleSwitchOwnedBait(desiredBait);
          } else if (mancingConfig.autoUmpan && desiredBait !== "umpan-ikan") {
            updateStatusMsg("🛒 Beli Umpan Terpilih...", `Membeli ${umpanShortName(desiredBait)}...`, "#22c55e");
            scheduleAutoBuyUmpan(desiredBait);
          } else {
            toggleAutoMancing(false, {
              title: `⚠️ Stok ${umpanShortName(desiredBait)} Kosong!`,
              detail: desiredBait === "umpan-ikan"
                ? "Ikan Kecil Hidup kosong & tidak dijual di toko. Pilih umpan lain atau pakai template Ternak."
                : `Aktifkan Auto Umpan atau beli ${umpanShortName(desiredBait)} manual di toko.`,
              color: "#f59e0b"
            });
          }
          return;
        }
      }

      // 4c-2. Sinkronisasi Umpan Mode Ternak Ikan (ganti antar stok milik sendiri; beli cacing hanya jika Auto Beli Umpan aktif):
      // - Jika sedang pakai cumi/udang pada mode ternak-ikan, pindah ke umpan-ikan (jika >= batch / cacing 0) atau cacing
      // - Jika sedang pakai cacing di dangkal dan umpan-ikan sudah terkumpul >= batchTarget (5 / sisaSlot), pindah ke umpan-ikan & berlayar ke >=30m
      if (mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.autoUmpanIkan) {
        const equippedNow = getEquippedUmpanType();
        const umpanIkanStok = getOwnedBaitStock("umpan-ikan");
        const cacingStok = getOwnedBaitStock("umpan-cacing");
        const batchTarget = getTernakBatchTarget();

        if (mancingConfig.ternakMode === "agresif") {
          if (equippedNow !== "umpan-cacing") {
            stopAutopilot();
            if (cacingStok > 0) {
              updateStatusMsg("🪱 Mode Ternak Agresif...", `Memasang Cacing Laut (${cacingStok}) untuk ternak umpan-ikan...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("🛒 Mode Ternak Agresif...", "Membeli Cacing Laut untuk ternak umpan-ikan...", "#22c55e");
              scheduleAutoBuyUmpan("umpan-cacing");
            } else {
              toggleAutoMancing(false, {
                title: "⚠️ Stok Cacing Kosong!",
                detail: "Mode Ternak Agresif memakai Cacing Laut. Aktifkan Auto Umpan atau beli Cacing manual di toko.",
                color: "#f59e0b"
              });
            }
            return;
          }
        } else {
          if (equippedNow !== "umpan-ikan" && equippedNow !== "umpan-cacing") {
            stopAutopilot();
            if (umpanIkanStok >= batchTarget || (cacingStok <= 0 && umpanIkanStok > 0)) {
              updateStatusMsg("🐟 Mode Ternak Umpan...", `Memasang ${umpanIkanStok} umpan-ikan milikmu...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-ikan");
            } else if (cacingStok > 0) {
              updateStatusMsg("🪱 Mode Ternak Umpan...", `Memasang Cacing Laut (${cacingStok}) untuk ternak umpan-ikan...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("🛒 Mode Ternak Umpan...", "Membeli Cacing Laut untuk ternak umpan-ikan...", "#22c55e");
              scheduleAutoBuyUmpan();
            } else {
              toggleAutoMancing(false, {
                title: "⚠️ Stok Cacing & Umpan Ikan Kosong!",
                detail: "Aktifkan Auto Beli Umpan atau beli Cacing Laut manual di toko untuk menjalankan mode Ternak Umpan Ikan.",
                color: "#f59e0b"
              });
            }
            return;
          }
          if (equippedNow === "umpan-cacing" && umpanIkanStok >= batchTarget) {
            stopAutopilot();
            updateStatusMsg("🐟 Batch Umpan Siap!", `${umpanIkanStok} umpan-ikan terkumpul — ganti umpan & berlayar ke ≥25m...`, "#22c55e");
            scheduleSwitchOwnedBait("umpan-ikan");
            return;
          }
        }
      }

      // 4d. Cek Auto-Upgrade peralatan (Joran / Pendingin) saat idle/santai (opt-in OFF default)
      if (mancingConfig.autoUpgrade && (performance.now() - lastUpgradeCheckTime > 60000)) {
        stopAutopilot();
        scheduleAutoUpgrade();
        return;
      }

      // 4d-2. Pilot: jemput kru 📌 yang hilang di titik jemput (bila jauh tidak saling terlihat di realtime)
      if (pilotPickupStep()) return;

      // 4e. Autopilot Navigasi Kapal ke Spot Laut Dalam Paling Ramai (hanya jika bukan penumpang Numpang)
      if (mancingConfig.autoNavigasi && mancingConfig.crewMode !== "numpang" && mancingConfig.strategiUmpan !== "numpang") {
        const sonar = readSonar();
        const target = getTargetDepth();

        // Segarkan tampilan sonar HUD secara live selama fase navigasi/idle
        const sonarInfoEl = document.getElementById("ks-mancing-sonar-info");
        if (sonarInfoEl) {
          sonarInfoEl.textContent = formatSonarText(sonar);
        }

        const spots = cachedTitik.length > 0 ? cachedTitik : liveShipData.titik;
        if (spots.length === 0 || (!isNavigating && sonar.crowd === "Sepi")) {
          fetchSpots(sonar.crowd === "Sepi");
        }

        const inDepthRange =
          sonar.depth >= target.minDepth &&
          (target.maxDepth == null || sonar.depth <= target.maxDepth);

        const bestSpot = findBestCrowdedSpot(spots, liveShipData.x, liveShipData.z, target);
        // Bila rotasi titik ikan saat ini tidak punya spot yang memenuhi target kedalaman (mis. tidak ada spot ≥30m di Teluk),
        // arahkan ke titik air terbuka yang aman di kedalaman target daripada berputar-putar di spot dangkal atau menabrak batas!
        const navTarget = (bestSpot && bestSpot.meetsDepth)
          ? bestSpot
          : liveShipData.synced
          ? findSafeWaypointForDepth(target, liveShipData.x, pancingProfile.lepasM || 0)
          : bestSpot;

        if (navTarget && liveShipData.synced) {
          const bounds = getBoatSafeBounds(pancingProfile.lepasM || 0);
          // Perahu lain TANPA kru sendiri (penumpang Naik bareng tidak boleh memicu "Geser Sedikit")
          const foreignBoats = getForeignOtherBoats();
          const offsetPt = pickOffsetPointInSpot(navTarget, spots, foreignBoats, target, bounds);
          const safeSpotCoords = offsetPt
            ? clampPointToSafeBounds(offsetPt.x, offsetPt.z, pancingProfile.lepasM || 0)
            : clampPointToSafeBounds(navTarget.x, navTarget.z, pancingProfile.lepasM || 0);
          const dx = safeSpotCoords.x - liveShipData.x;
          const dz = safeSpotCoords.z - liveShipData.z;
          const dist = Math.hypot(dx, dz);

          // Bila target terbaik adalah spot 30m+ Ramai, jangan berhenti prematur di spot 25–29m di tengah jalan
          const deepArrivalDepth = Math.max(30, target.minDepth || 0);
          const wantsDeep30Target = Boolean(
            !navTarget.isSyntheticDepthPoint &&
            target.maxDepth == null &&
            navTarget.depth >= deepArrivalDepth &&
            navTarget.isRamai
          );
          const arrivalDepthOk = wantsDeep30Target ? sonar.depth >= deepArrivalDepth : inDepthRange;

          // Anti-dempet pemain lain: bila sedang idle & ada perahu pemain lain terlalu dekat (<9m),
          // geser sedikit ke titik acak lain yang masih 5/5 Ramai di dalam spot (dengan jeda 15 detik agar tidak bolak-balik).
          const nearestPlayerDist = nearestOtherBoatDist(liveShipData.x, liveShipData.z, foreignBoats);
          const targetPlayerDist = nearestOtherBoatDist(safeSpotCoords.x, safeSpotCoords.z, foreignBoats);
          const hasBetterClearSpot = targetPlayerDist > nearestPlayerDist + 2 && dist > 4;
          const tooCloseToPlayer = nearestPlayerDist < PLAYER_CROWD_DIST && hasBetterClearSpot;
          const nowNudge = performance.now();
          let nudgingForPlayer = false;
          if (nearestPlayerDist < PLAYER_CROWD_DIST && !isNavigating && nowNudge - lastPlayerNudgeAt >= PLAYER_NUDGE_COOLDOWN_MS) {
            const altPt = pickOffsetPointInSpot(navTarget, spots, foreignBoats, target, bounds, { forceRepick: true });
            if (altPt && Math.hypot(altPt.x - liveShipData.x, altPt.z - liveShipData.z) >= 5 && nearestOtherBoatDist(altPt.x, altPt.z, foreignBoats) > nearestPlayerDist + 2) {
              lastPlayerNudgeAt = nowNudge;
              nudgingForPlayer = true;
            }
          }

          const navSteerSpot = { ...navTarget, x: safeSpotCoords.x, z: safeSpotCoords.z, _origSpot: navTarget };

          // Prioritas utama: langsung berhenti begitu Sonar mencapai 5/5 bar di kedalaman target (dan tidak terlalu dempet pemain lain).
          // Jika spot terbaik tidak bisa 5 bar (mis. kaya < 0.78), tetap melaju menuju titik acak di inti spot (~5-8m)
          // agar dapat sinyal tertinggi tanpa berhenti prematur di pinggiran Ramai (3-4 bar).
          // Jika tidak ada spot di kedalaman target (synthetic waypoint), langsung berhenti begitu inDepthRange tercapai.
          const coreRadius = Math.min(8, Math.max(5, (navTarget.r || 30) * 0.25));
          const reachedFiveBars = !tooCloseToPlayer && typeof sonar.bars === "number" && sonar.bars >= 5 && arrivalDepthOk && dist <= Math.max(coreRadius + 6, 12);
          const reachedSpotCore = !tooCloseToPlayer && dist <= coreRadius && arrivalDepthOk;
          const reachedSyntheticDepth =
            !tooCloseToPlayer &&
            Boolean(navTarget.isSyntheticDepthPoint) &&
            inDepthRange &&
            sonar.crowd !== "Sepi";
          const reachedLumayanFallback = !tooCloseToPlayer && !navTarget.isRamai && sonar.crowd === "Lumayan" && inDepthRange;
          const reachedOptimalDepth =
            !tooCloseToPlayer &&
            !navTarget.isRamai &&
            sonar.depth >= target.optimalDepth &&
            (target.maxDepth == null || sonar.depth <= target.maxDepth) &&
            sonar.crowd !== "Sepi";

          if (nudgingForPlayer || (!reachedFiveBars && !reachedSpotCore && !reachedSyntheticDepth && !reachedLumayanFallback && !reachedOptimalDepth)) {
            startAutopilotToSpot(navSteerSpot, liveShipData.x, liveShipData.z, liveShipData.h, liveShipData.laju || 0);
            const nowNav = performance.now();
            if (dist < navBestDist - 3) {
              navBestDist = dist;
              navLastProgressTime = nowNav;
            }
            if (tooCloseToPlayer) {
              const apLive = formatAutopilotLiveStatus(navSteerSpot, dist, 0);
              updateStatusMsg(
                `↔️ Geser Sedikit (Ada Pemain) · ${apLive.targetSummary}`,
                `${apLive.distM}m to go · Menjauh dari perahu (${Math.round(nearestPlayerDist)}m)`,
                "#2dd4bf"
              );
            }
            // Watchdog berbasis progres: jangan potong pelayaran jauh jukung (550m @ 5.57 m/s ≈ 100 dtk) di 60 dtk!
            // Hentikan hanya bila tidak maju >=3m selama 25 detik (benar-benar macet) atau melewati batas keras 180 detik.
            const stuckNoProgress = navLastProgressTime > 0 && (nowNav - navLastProgressTime > 25000);
            const hitHardCap = (nowNav - navStartTime > 180000);
            if (stuckNoProgress || hitHardCap) {
              stopAutopilot(`Spot dicapai: ${formatSonarText(sonar)}`);
            }
            return;
          }

          if (isNavigating) {
            stopAutopilot(
              reachedFiveBars
                ? `Sinyal 5/5 Penuh: ${formatSonarText(sonar)}!`
                : reachedSyntheticDepth
                ? `Kedalaman Target Tercapai: ${formatSonarText(sonar)}!`
                : `Inti Spot Dicapai: ${formatSonarText(sonar)}!`
            );
            return;
          }
        } else {
          // Fallback navigasi jika telemetri/titik belum sinkron: hormati toast batas agar tidak menabrak terus
          const boundaryToast = readBoundaryToastState();
          if (boundaryToast === "north_ship_limit") {
            stopAutopilot(`Batas laut lepas kapal tercapai (${formatSonarText(sonar)})`);
          } else if (boundaryToast === "area_limit") {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(-0.25, 0.9 * steer.navTurnSign);
            updateStatusMsg("↩️ Putar Balik dari Batas...", "Menjauh dari batas area mancing...", "#f59e0b");
            return;
          } else if (!inDepthRange && sonar.depth < target.minDepth) {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(0.65, 0);
            updateStatusMsg("🧭 Menuju Laut Dalam...", `Kedalaman ${sonar.depth}m ➔ target ≥${target.minDepth}m`, "#00e5ff");
            return;
          } else if (isNavigating) {
            stopAutopilot(`Kedalaman ${sonar.depth}m (${sonar.crowd}) tercapai`);
            return;
          }
        }
      } else if (isNavigating) {
        stopAutopilot();
      }

      const useLemparForTernak =
        mancingConfig.strategiUmpan === "ternak-ikan" &&
        getEquippedUmpanType() === "umpan-cacing";
      const useLemparForJustGo =
        mancingConfig.strategiUmpan === "just-go" &&
        mancingConfig.justGoCastMode === "lempar";
      const useLempar = useLemparForTernak || useLemparForJustGo;
      const targetCastBtn = useLempar ? findCastButton("lempar") : findCastButton("celup");
      if (targetCastBtn && !isCastButtonReady(targetCastBtn)) {
        const nowDisabled = performance.now();
        if (!castButtonDisabledSince) castButtonDisabledSince = nowDisabled;
        const disabledMs = nowDisabled - castButtonDisabledSince;
        const btnName = useLempar ? "Lempar" : "Celup";
        if (disabledMs >= 5000 && nowDisabled - lastCastRecoveryAttempt >= 4000) {
          lastCastRecoveryAttempt = nowDisabled;
          window.dispatchEvent(new CustomEvent("ks_mancing_recover_cast"));
          updateStatusMsg(
            `🔧 Memulihkan ${btnName}...`,
            "Melepas animasi lempar macet otomatis tanpa refresh (F5)...",
            "#38bdf8"
          );
          return;
        }
        if (disabledMs >= 15000) {
          updateStatusMsg(
            `⚠️ Tombol ${btnName} Macet (⏳)`,
            `Tombol ${btnName} game terkunci >15 detik. Refresh halaman (F5) untuk pulihkan.`,
            "#f59e0b"
          );
          return;
        }
      } else {
        castButtonDisabledSince = 0;
      }

      updateStatusMsg(
        useLemparForTernak
          ? "🎣 Lempar Cacing (Cari Ikan Kecil)..."
          : useLemparForJustGo
          ? `🎣 Melempar Kail (${umpanShortName(getActiveSelectedBait())})...`
          : "⬇️ Menurunkan Kail (Celup)...",
        useLemparForTernak
          ? "Mencari ikan kecil untuk umpan-ikan 2.3×..."
          : useLemparForJustGo
          ? "Mode Gas Aja · Lempar kail alami..."
          : "Jeda alami mencelupkan kail ke laut dalam...",
        "#2dd4bf"
      );
      if (mancingConfig.autoCelup) {
        castScheduler.schedule(useLempar);
      }
      return;
    }

    // 5. Fase Tunggu (Pelampung Mengapung di Air)
    if (fase === "tunggu") {
      lemparPhaseSince = 0;
      castButtonDisabledSince = 0;
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      const elapsedWaitMs =
        activeCastState && typeof activeCastState.startedAt === "number"
          ? Math.max(0, Date.now() - activeCastState.startedAt)
          : 0;
      const waitDetail =
        elapsedWaitMs >= 1000
          ? `Pelampung di air · Menunggu ${formatWaitMmSs(elapsedWaitMs)}`
          : "Pelampung di air, siap menyentak!";
      updateStatusMsg("⏳ Menunggu Sambaran...", waitDetail, "#2dd4bf");
      return;
    }

    // 6. Fase Lempar (Animasi kail terbang ke air) & fallback fase tak dikenal
    if (fase === "lempar") {
      const nowLempar = performance.now();
      if (!lemparPhaseSince) lemparPhaseSince = nowLempar;
      if (nowLempar - lemparPhaseSince >= 5000 && nowLempar - lastCastRecoveryAttempt >= 4000) {
        lastCastRecoveryAttempt = nowLempar;
        window.dispatchEvent(new CustomEvent("ks_mancing_recover_cast"));
        updateStatusMsg("🔧 Memulihkan Lemparan...", "Animasi lempar tertahan >5 dtk, melepas otomatis...", "#38bdf8");
      } else {
        updateStatusMsg("🎣 Melempar Kail...", "Menunggu pelampung masuk ke air...", "#2dd4bf");
      }
      return;
    }

    updateStatusMsg(`⏸ Menunggu Fase (${fase})...`, "Belum berada di fase siap mancing.", "#f59e0b");
  }, 40);
}
