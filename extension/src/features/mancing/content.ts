// KampungSebelah - Auto-Mancing Pro Content Script
// Fitur: Gerakan Natural Manusiawi (Human-like Jitter & Rhythm), Zero-Loss Reel Guard (Anti-Putus & Anti-Lepas), Auto-Loot Profit Optimizer
import { escapeHtml } from "../../shared/html.ts";
import { formatKoin, formatKoinDelta, formatMilliKoin } from "../../shared/format.ts";
import { EXECUTION_LABEL, MESSAGE, type ExecutionState } from "../../shared/ui-text.ts";
import { startFeature, type Disposer, type Lifecycle } from "../../shared/lifecycle.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { watchGameContext } from "../../shared/game-context.ts";
import { createGameApi } from "./game-api.ts";
import { createKulkasStore, getCheapestTasFish, getTasFishId, type TasFish } from "./kulkas.ts";
import { bindIkanPanel, renderIkanPanel as renderIkanPanelView } from "./kulkas-panel.ts";
import { makeDraggable, makeResizable } from "../../shared/draggable.ts";
import { bindMinimize, minimizeStorageKey, setToneText, type Tone } from "../../shared/hud-shell.ts";
import { applyTabSelection, bindTabKeyboard } from "../../shared/tabs.ts";
import { ensureMancingHudStyles } from "./hud-styles.ts";
import { registerDeferredActivity, type DeferredActivity } from "../../shared/workspace/deferred.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";
import { MANCING_HUD_TABS, MANCING_TEXT, actionButtonHtml, renderMancingHudMarkup, renderMancingOffRouteMarkup, renderMancingViewMarkup, MANCING_HUD_POS_KEY, crowdLabel, stopRuleOptionLabel, templateLabel } from "./hud.ts";
import { renderPlanHtml, renderPlanPendingHtml } from "./plan.ts";
import { createProtectionSync } from "./protection.ts";
import { buildCrewPanel, parseKruView, type KruView } from "./crew-panel.ts";
import { createBoatToolsGuard, isNightFromJamText } from "./boat-tools.ts";
import { GAME_SEL, formatSonarText, isMancingUiElement, getOpenSheetElement, isVisibleModalElement, readSonar, readUmpanStok } from "./game-dom.ts";
import { BAIT_LABELS, IKAN_KECIL_NOT_SOLD, runAutoUpgrade, runBaitShop, switchRod, type SheetActionDeps } from "./sheet-actions.ts";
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
import { DEFAULT_LOBBY_SERVER, LOBBY_AUTO_SCAN_MS, LOBBY_SERVER_KEY, lobbyGuestSeats, type LobbyNotice } from "./lobby-rules.ts";
import { createLobbyController } from "./lobby-controller.ts";
import { meetFor, renderLobbyPanel as renderLobbyPanelView, type LobbyMemberView } from "./lobby-panel.ts";
import { createSpeedTracker, planRendezvous, stabilizeMeet, type Point } from "./rendezvous.ts";
import {
  errorMessage, parseFriendSearch, parseKruLogEntries, parseMeNickname, parseTemanData, parseTemanList, rec,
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
  formatHistoryRowData, formatSignedKoinNumber, getHistoryActionKind, extractCastTiming, computeMancingTimeStats, formatAutopilotLiveStatus, type AutopilotSpot
} from "./report.ts";
import {
  SETTINGS_KEY, MANCING_TEMPLATES, createDefaultMancingConfig, describePlanChange, VALID_JUSTGO_UMPAN, VALID_CAST_MODES, VALID_TERNAK_MODES, VALID_STOP_RULES,
  VALID_ROD_MODES, VALID_SELL_METHODS, VALID_TABS, applySavedSettings, serializeSettings,
  usesIkanCumiBait as usesIkanCumiBaitFor, isTernakAgresifMode as isTernakAgresifModeFor, type PlanChange
} from "./settings.ts";

export interface MancingStartOptions {
  /** "workspace" (bawaan) atau "legacy" (panel lama; hanya dipakai tes perilaku mesin). */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/**
 * Jendela mini Mancing (jendela pop-up bernama: klik berikutnya memakai jendela yang sama). Hanya dari klik pengguna.
 * Mengembalikan false bila pop-up diblokir.
 */
function openMancingMiniWindow(url: string): boolean {
  return Boolean(window.open(url, "ks-mancing-mini", "popup=yes,width=460,height=680,left=40,top=40"));
}

export function start(options: MancingStartOptions = {}): () => void {
  const presentation = options.presentation ?? "workspace";
  return startFeature((life) => {
    // Workspace (R6.2D): aktivitas terdaftar di semua rute; kontrol dipasang hanya selama di /mancing (sama
    // dengan panel lama), di luar itu pemberitahuan. Mesin tetap boot di semua rute seperti sebelumnya.
    const ws = presentation === "workspace"
      ? registerDeferredActivity(options.host ?? workspaceHost, life, {
          id: "mancing", label: MANCING_TEXT.title, icon: "mancing", followsContext: true, notice: MANCING_TEXT.unavailable,
          noticeAction: { label: MANCING_TEXT.openMancingMiniWindow, icon: "miniWindow", run: () => { openMancingMiniWindow(`${window.location.origin}/mancing`); } }
        })
      : null;
    boot(life, ws);
  });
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
  /** Zona ketegangan tali: ok (aman), warn (kuning), fail (merah). */
  tone: Tone;
}

interface StopStatus {
  title: string;
  detail: string;
  tone: Tone;
  /** Status eksekusi setelah berhenti (badge); tanpa nilai = Ready. */
  state?: ExecutionState;
}

/** Berhenti setelah "Finish current catch" selesai. */
const FINISHED_CATCH_STATUS: StopStatus = {
  title: "Finished current catch",
  detail: "Mancing stopped after the last catch.",
  tone: "ok",
  state: "completed"
};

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

type MancingTab = (typeof MANCING_HUD_TABS)[number];

/** Nada teks bersama (.ks-hud__tone-*); null = warna teks bawaan. Arti juga terbaca dari teksnya. */
type ToneClass = "ok" | "warn" | "danger" | "muted" | "accent";
const TONE_CLASSES: readonly ToneClass[] = ["ok", "warn", "danger", "muted", "accent"];
function setToneClass(el: HTMLElement | null, tone: ToneClass | null): void {
  if (!el?.classList) return;
  for (const t of TONE_CLASSES) el.classList.toggle(`ks-hud__tone-${t}`, t === tone);
}

/** Label tombol Start/Stop (+ ikon dekoratif); DOM hanya ditulis bila label/ikon berubah. */
function setStartButton(btn: HTMLElement, label: string, iconName?: "start" | "stop" | "refresh"): void {
  const key = `${iconName ?? ""}|${label}`;
  if (btn.dataset.label === key) return;
  btn.dataset.label = key;
  btn.innerHTML = actionButtonHtml(label, iconName);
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
function boot(life: Lifecycle, ws: DeferredActivity | null = null): void {
  console.log(`[AutoMancing] Content script v${__EXTENSION_VERSION__} loaded - Natural Human Mode & Zero-Loss Engine ready`);

  /** localStorage bisa diblokir/penuh: jangan gagalkan alur, tapi tetap tercatat untuk debug. */
  function storageError(err: unknown) {
    console.debug("[AutoMancing] localStorage gagal:", err);
  }

  function isMancingPage() {
    return window.location.pathname.startsWith("/mancing");
  }

  // Status eksekusi untuk popup (R6.0, XC-01/MAN-X06): Auto-Mancing menyala dan loop berjalan di
  // /mancing = running; menyala tetapi di luar /mancing (loop berhenti, mesin tidak dimatikan) = waiting.
  const reportRun = trackRunState(life, "mancing");
  function reportMancingRun() {
    reportRun(!mancingConfig.autoMancing ? "ready" : isMancingPage() ? "running" : "waiting");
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
      ? document.querySelector<HTMLButtonElement>(`${GAME_SEL.ajakan} ${GAME_SEL.ajakanNaik}`)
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

  const gameApi = createGameApi();

  const crewState: CrewState = { kru: null, teman: null, loading: false, lastFetch: 0, busyId: null, error: null, sig: "", friendNote: "" };

  async function fetchCrewState(force = false) {
    const nowCrew = performance.now();
    if (crewState.loading || (!force && nowCrew - crewState.lastFetch < 10000)) return;
    crewState.loading = true;
    crewState.lastFetch = nowCrew;
    try {
      if (!pancingProfile.nama) {
        const meData = await gameApi.get("/api/game/me").catch(() => null);
        const nick = parseMeNickname(meData);
        if (nick) pancingProfile.nama = nick;
      }
      const data = await gameApi.get("/api/pancing/kru");
      const prevKapten = crewState.kru?.kapten?.nama || null;
      const prevPenumpang = (crewState.kru?.penumpang || []).map(p => p.nama).join(",");
      crewState.kru = parseKruView(rec(data)?.kru);
      const nextKapten = crewState.kru?.kapten?.nama || null;
      const nextPenumpang = (crewState.kru?.penumpang || []).map(p => p.nama).join(",");
      if (prevKapten !== nextKapten) extKruLogPush("kru-kapten", { dari: prevKapten, ke: nextKapten, hidden: document.hidden });
      if (prevPenumpang !== nextPenumpang) extKruLogPush("kru-penumpang", { dari: prevPenumpang, ke: nextPenumpang, hidden: document.hidden });
      window.dispatchEvent(new CustomEvent("ks_kru_kapten", { detail: { nama: nextKapten || "" } }));
      crewState.error = null;
      if (mancingConfig.crewMode === "pilot" && crewState.kru && !crewState.kru.kapten) {
        try {
          crewState.teman = parseTemanList(await gameApi.get("/api/pancing/kru?teman=1"));
        } catch (err) {
          // Jangan tampil sebagai "tidak ada teman": tunjukkan galatnya di panel kru.
          crewState.teman = [];
          console.warn("[AutoMancing] daftar teman gagal dimuat:", errorMessage(err, "?"));
          crewState.error = "Couldn't load your friends list. Try again.";
        }
      }
    } catch (err) {
      console.warn("[AutoMancing] kru gagal dimuat:", errorMessage(err, "?"));
      crewState.error = "Couldn't load crew. Try again.";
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
    return body ? gameApi.post(url, body) : gameApi.get(url);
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
        // ui-text-allow: API path (request, not UI text)
        const found = await friendApi(`/api/teman/cari?q=${encodeURIComponent(action.nickname)}`);
        action = pickFriendSearchAction(parseFriendSearch(found), action.nickname);
      }
      if (action?.type === "accept") {
        await friendApi(`/api/teman/${encodeURIComponent(action.id)}`, { action: "terima" });
        crewState.friendNote = `${action.nickname} is now your friend.`;
        fetchCrewState(true);
      } else if (action?.type === "add") {
        const r = await friendApi("/api/teman", { plotId: action.plotId });
        const becameFriends = rec(r)?.state === "friends";
        crewState.friendNote = becameFriends
          ? `${action.nickname} is now your friend.`
          : `Friend request sent to ${action.nickname}.`;
        if (becameFriends) fetchCrewState(true);
      }
    } catch (err) {
      console.warn("[AutoMancing] sinkron teman gagal:", errorMessage(err, "?"));
      crewState.friendNote = "Couldn't sync friends. Try again.";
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
    updateStatusMsg("Re-inviting crew", `${t.nama} isn't aboard · sending the invite again…`, "info");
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
      await gameApi.post("/api/pancing/kru", { ...body });
      crewState.error = null;
    } catch (err) {
      console.warn("[AutoMancing] aksi kru gagal:", errorMessage(err, "?"));
      crewState.error = "Couldn't complete the crew action. Try again.";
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
    updateStatusMsg("Boarding a friend's boat", `Accepting ${st.pengajak ? `${st.pengajak}'s` : "a friend's"} invite…`, "ok");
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
    setToneText(badge, view.badgeText, view.badgeTone);
    const target = document.getElementById(view.targetId);
    if (target && crewState.sig !== `${mancingConfig.crewMode}|${view.html}`) {
      crewState.sig = `${mancingConfig.crewMode}|${view.html}`;
      target.innerHTML = view.html;
    }
  }

  // ---- Host Lobby Server (Pilot <-> Numpang lewat server lobby): controller di ./lobby-controller.ts ----
  // Kecepatan jelajah kapal sendiri (puncak laju realtime) untuk titik temu jemput "bertemu di tengah".
  const cruiseTracker = createSpeedTracker();

  function lobbyChime(): void {
    try {
      if (typeof AudioContext !== "function") return;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 740;
      gain.gain.value = 0.06;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.frequency.setValueAtTime(988, ctx.currentTime + 0.12);
      osc.stop(ctx.currentTime + 0.26);
      osc.onended = () => { ctx.close().catch(() => {}); };
    } catch { /* AudioContext diblokir */ }
  }

  function lobbyNotify(notice: LobbyNotice): void {
    lobbyChime();
    const title = notice.kind === "seat" ? "Lobby seat confirmed" : notice.kind === "invited" ? "Lobby invite" : "New lobby guest";
    updateStatusMsg(title, notice.message, "info");
  }

  const lobbyCtl = createLobbyController({
    life, crewState, mancingConfig, gameApi, pinnedInviteAt,
    profile: () => pancingProfile,
    ship: () => liveShipData,
    extensionVersion: () => {
      try {
        return chrome.runtime.getManifest()?.version || "0.0.0";
      } catch {
        return "0.0.0";
      }
    },
    sendLobbyRequest: ({ url, method, body }, callback) => {
      chrome.runtime.sendMessage({ type: "ks_mancing_lobby_req", url, method, body }, (res: unknown) => {
        callback(res, chrome.runtime.lastError?.message);
      });
    },
    connectLobbyPort: () => {
      let port: chrome.runtime.Port;
      try {
        port = chrome.runtime.connect({ name: LOBBY_WS_PORT });
      } catch {
        return null; // context invalidated: REST yang menangani & menampilkan pesan refresh
      }
      port.onDisconnect.addListener(() => { void chrome.runtime.lastError; });
      return port;
    },
    fetchCrewState: (force) => fetchCrewState(force),
    crewAction: (busyId, body) => crewAction(busyId, body),
    syncBoatFriends: (force) => syncBoatFriends(force),
    readNumpangState: () => readNumpangState(),
    getHostLobbyStatus: () => getHostLobbyStatus(),
    isLobbyMemberVerified: (m) => isLobbyMemberVerified(m),
    renderLobbyPanel: () => renderLobbyPanel(),
    renderCrewPanel: () => renderCrewPanel(),
    updateStatusMsg: (title, detail, tone) => updateStatusMsg(title, detail, tone),
    saveMancingSettings: () => saveMancingSettings(),
    storageError: (err) => storageError(err),
    cruiseSpeed: () => cruiseTracker.value(),
    notify: (notice) => lobbyNotify(notice)
  });
  const lobbyState = lobbyCtl.state;
  const lobbySocket = lobbyCtl.socket;
  const lobbyApiRequest = lobbyCtl.request;
  const {
    getMyCrewName, maybeInstantHeartbeat: maybeLobbyInstantHeartbeat, restoreSession: restoreLobbySession,
    startHost: startHostLobby, join: joinServerLobby, stop: stopServerLobby, scan: scanServerLobbies,
    stopHeartbeat: stopLobbyHeartbeat, invite: inviteFriendToLobby, decide: decideLobbyMember,
    autoInviteGuests: autoInviteLobbyGuests, setMeetPoint: setLobbyMeetPoint
  } = lobbyCtl;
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
    } catch (err) { storageError(err); }
  }

  function saveMancingSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(serializeSettings(mancingConfig)));
    } catch (err) { storageError(err); }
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
    } catch (err) { storageError(err); }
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
    const btn = document.querySelector<HTMLButtonElement>(GAME_SEL.gulung);
    const isHolding = !!(btn && btn.hasAttribute("data-tahan"));
    if (isHolding && isGulungActive) return;
    isGulungActive = true;
    // Gunakan keyboard Space langsung di window (native handler game: "Space" === t.code && "tarik" === R.current).
    // Hindari synthetic PointerEvent pada pancing-gulung karena onPointerDown memanggil setPointerCapture()
    // di MAIN world yang melempar NotFoundError sebelum a5.current = true.
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
  }

  function releaseGulung() {
    const btn = document.querySelector<HTMLButtonElement>(GAME_SEL.gulung);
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

    const initialBtn = document.querySelector<HTMLButtonElement>(GAME_SEL.sentak);
    const remSec = getSentakRemainingSec(initialBtn);
    const urgent = remSec !== null && remSec <= 3.0;
    const delay = urgent ? 0 : (mancingConfig.modeNatural ? humanJitter(220, 380) : 40);

    const doStrike = () => {
      const btnSentak = document.querySelector<HTMLButtonElement>(GAME_SEL.sentak);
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
    const btnUmpan = document.querySelector<HTMLButtonElement>(GAME_SEL.umpan);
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
    const scope = document.querySelector<HTMLElement>(GAME_SEL.root);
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
    mancingStats.lastFish = `${name} (${baitLabel}) → profit ${formatKoinDelta(lossProfit)}`;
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
      const btnJual = hasilCard.querySelector<HTMLButtonElement>(GAME_SEL.loot.jual.join(", "));
      const listed = parseListedPrice(hasilCard.textContent || "", btnJual ? btnJual.textContent || "" : null);
      if (listed !== null) return listed;
    }
    return estimateFishPrice(fishName, fishClass, fishWeight);
  }

  function findCatchButton(hasilCard: HTMLElement | null, testIds: readonly string[], textRegex: RegExp): HTMLButtonElement | null {
    const roots: ParentNode[] = hasilCard ? [hasilCard, document] : [document];
    for (const root of roots) {
      for (const sel of testIds) {
        const el = root.querySelector<HTMLButtonElement>(sel);
        if (el && !isMancingUiElement(el)) return el;
      }
    }
    for (const root of roots) {
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
      const match = buttons.find((b) => {
        if (isMancingUiElement(b)) return false;
        return textRegex.test((b.textContent || "").trim());
      });
      if (match) return match;
    }
    return null;
  }

  function isTrashCatch(hasilCard: HTMLElement | null, fishName: string, fishClass: string): boolean {
    const hasBuangInCard = !!(
      hasilCard &&
      (hasilCard.querySelector<HTMLButtonElement>(GAME_SEL.loot.buang.join(", ")) ||
        Array.from(hasilCard.querySelectorAll("button")).some(b => /\bbuang\b/i.test((b.textContent || "").trim())))
    );
    return isTrashLabel(fishName, fishClass, hasilCard?.textContent || "") || hasBuangInCard;
  }


  // Penanganan Hasil Tangkapan (Zero-Loss & Max Cuan Selective 40+ Slot)
  function handleCatch(card: HTMLElement | null): void {
    if (lootPending || !card || card.dataset?.ksHandled === "1") return;
    const hasilCard: HTMLElement = card;

    // Tunggu kartu hasil siap (data-siap) agar tidak mengklik tombol yang masih disabled
    const btnBuangInit = findCatchButton(hasilCard, GAME_SEL.loot.buang, /\bbuang\b/i);
    const btnSimpanInit = findCatchButton(hasilCard, GAME_SEL.loot.simpan, /\bsimpan\b/i);
    const btnJualInit = findCatchButton(hasilCard, GAME_SEL.loot.jual, /\bjual\b/i);
    const btnLepasInit = findCatchButton(hasilCard, GAME_SEL.loot.lepas, /\blepas\b/i);
    const anyReadyBtn = [btnBuangInit, btnSimpanInit, btnJualInit, btnLepasInit].some(b => b && !b.disabled);
    if (!hasilCard.hasAttribute("data-siap") && !anyReadyBtn) {
      return;
    }

    const fishNameEl = hasilCard.querySelector('[class*="judulBesar"], .O26Avq_judulBesar');
    const fishWeightEl = hasilCard.querySelector('[class*="berat"], .O26Avq_berat');
    const fishClassEl = hasilCard.querySelector('[class*="kelas"], .O26Avq_kelas');
    const fishName = fishNameEl ? (fishNameEl.textContent || "").trim() : "Fish";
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
    const profitText = formatKoinDelta(profit);

    // Pasang badge profit langsung di sebelah/dalam kartu ikan
    let profitBadge = hasilCard.querySelector<HTMLElement>('#ks-hasil-profit-badge');

    if (!profitBadge) {
      profitBadge = document.createElement('div');
      profitBadge.id = 'ks-hasil-profit-badge'; // gaya: MANCING_GAME_CARD_CSS (./hud-styles.ts)
      const anchor = hasilCard.querySelector('[class*="kecil"]') || hasilCard.firstChild;
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(profitBadge, anchor.nextSibling);
      } else {
        hasilCard.appendChild(profitBadge);
      }
    }
    const baitRodSuffix = castRods > 1 ? ` (${castRods}×)` : "";
    profitBadge.dataset.sign = profit > 0 ? "up" : profit < 0 ? "down" : "zero";
    profitBadge.innerHTML = `Sell: <b>${formatKoin(sellPrice)}</b> | Umpan: <b>${formatKoin(baitCost)}</b>${baitRodSuffix} → Profit: <b>${profitText}</b>`;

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
      mancingStats.lastFish = `${fishName} (${fishWeight}) → profit ${profitText} (sell price ${formatKoin(sellPrice)})`;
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
        const curCard = document.querySelector<HTMLElement>(GAME_SEL.hasil);
        const cardGone = !cardEl.isConnected || curCard !== cardEl;
        if (cardGone || performance.now() - startedWait >= 1800) {
          lastCatchId = null;
          lastLootClosedTime = performance.now();
          postLootCooldownMs = mancingConfig.modeNatural ? humanJitter(1600, 2600) : 1100;
          lootPending = false;
          if (stopAfterCatch && mancingConfig.autoMancing) {
            toggleAutoMancing(false, FINISHED_CATCH_STATUS);
          }
          return;
        }
        life.timeout(pollDismiss, 100);
      };
      life.timeout(pollDismiss, 120);
    }

    function executeLootClick(btn: HTMLButtonElement | null, actionType: LootClickAction, statusTitle: string, statusDetail: string, tone: Tone | undefined, actionBadge = "") {
      if (statusTitle) updateStatusMsg(statusTitle, statusDetail, tone);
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
      const btnBuang = findCatchButton(hasilCard, GAME_SEL.loot.buang, /\bbuang\b/i);
      const btnSimpan = findCatchButton(hasilCard, GAME_SEL.loot.simpan, /\bsimpan\b/i);
      const btnJual = findCatchButton(hasilCard, GAME_SEL.loot.jual, /\bjual\b/i);
      const btnMakan = findCatchButton(hasilCard, GAME_SEL.loot.makan, /\bmakan\b/i);
      const btnLepas = findCatchButton(hasilCard, GAME_SEL.loot.lepas, /\blepas\b/i);
      const btnUmpanIkan = findCatchButton(
        hasilCard,
        GAME_SEL.loot.umpanIkan,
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
          "Made into Umpan",
          `${fishName} became fish Umpan (2.3× for big fish)`,
          "ok",
          "Umpan"
        );
        return;
      }

      if (decision === "BUANG") {
        executeLootClick(btnBuang, "buang", "Sea trash", `Discarding ${fishName}`, "info");
        return;
      }
      if (decision === "JUAL_SAMPAH") {
        executeLootClick(btnJual, "buang", "Sea trash", `Selling ${fishName}`, "info");
        return;
      }
      if (decision === "LEPAS") {
        executeLootClick(
          btnLepas,
          "lepas",
          "Releasing a cheap fish",
          `Releasing ${fishName} (${formatKoin(sellPrice)}) to keep the slot for pricier fish`,
          "info",
          ""
        );
        return;
      }
      if (decision === "JUAL") {
        executeLootClick(
          btnJual,
          "jual",
          "Selling fish",
          `${fishName} (${formatKoin(sellPrice)}) · sells left ${Math.max(0, sisaJual - 1)}/${pancingProfile.jualMaks}`,
          "ok"
        );
        return;
      }
      if (decision === "SIMPAN") {
        const reason = sisaJual === 0 ? "sell quota used, keeping it for tomorrow" : "saving sell quota for bigger fish";
        executeLootClick(btnSimpan, "simpan", "Keeping in Tas", `${fishName} · ${reason}`, "info");
        return;
      }
      if (decision === "JUAL_TAS_PENUH") {
        executeLootClick(btnJual, "jual", "Tas full", `Selling ${fishName} so it isn't lost`, "warn");
        return;
      }
      if (decision === "MAKAN") {
        executeLootClick(btnMakan, "makan", "Eating fish", `Eating ${fishName} (+Makan)`, "info");
        return;
      }

      // Jika semua tombol aksi nonaktif/tidak ditemukan -> tunggu dengan jeda aman agar tidak spam klik
      updateStatusMsg("Catch action on hold", "The game's catch buttons aren't available yet. Retrying shortly.", "fail");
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
  function isUmpanHabisNoticeVisible() {
    // Toast game bisa di luar layar pancing, jadi tetap body (hanya dipanggil saat chip umpan hilang).
    return Boolean(document.body?.innerText.includes("habis. Beli dulu"));
  }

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
    cruiseTracker.sample(liveShipData.laju, performance.now());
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
      const data = await gameApi.get("/api/pancing");
      let savedJoran: string | null = null;
      try {
        savedJoran = localStorage.getItem("ks-pancing-joran");
      } catch (err) { storageError(err); }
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
      pancingProfile.loadError = "Couldn't load Mancing status. Press Refresh to try again.";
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
            "Moved to Kulkas",
            `Moved ${r.moved} sea fish to Kulkas automatically.`,
            "info"
          );
        } else if (!r.ok && kulkasState.noFridge) {
          updateStatusMsg("No Kulkas yet", "Place a Kulkas at home so Auto move to Kulkas can work.", "warn");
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
              "Tas slot freed",
              `Moved ${kRes.moved} fish to Kulkas.`,
              "info"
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
        const eaten = await gameApi.post("/api/pancing", { aksi: "habiskan", id: cheapest.lemparId, pilihan: "makan" })
          .then(() => true, (err: unknown) => {
            console.warn("[AutoMancing] Smart Tas (makan) gagal:", err);
            return false;
          });
        if (eaten) {
          lastSmartTasAttempt = 0;
          kulkasState.ikanLaut = (kulkasState.ikanLaut || []).filter(f => getTasFishId(f) !== fishId);
          pancingProfile.tasIkan = Math.max(0, pancingProfile.tasIkan - 1);
          const priceText = formatMilliKoin(Number(cheapest.hargaMilli || 0));
          updateStatusMsg(
            "Tas slot freed",
            `Ate ${cheapest.nama} (${priceText}) to keep 1 Tas slot free for pricier fish.`,
            "warn"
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
      el.innerHTML = `<span class="ks-hud__tone-muted">Busy spots: ${MESSAGE.loading}</span>`;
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
      el.innerHTML = `<span class="ks-hud__tone-muted">Busy spots: <b class="ks-hud__tone-warn">none in your boat's range</b></span>`;
      return;
    }

    const chipsHtml = displaySpots.map((s) => {
      const isDeep30 = s.depthM >= 30;
      const isDeep25 = s.depthM >= 25;
      const distTxt = liveShipData.synced
        ? ` · ${Math.round(Math.hypot(s.x - liveShipData.x, s.z - liveShipData.z))}m away`
        : "";
      const tierTxt = isDeep30 ? "≥30m (Kuwe GT)" : isDeep25 ? "25–29m (Barakuda)" : "<25m";
      const tip = `${s.depthM}m · ${s.bars}/5 bars · ${tierTxt} (${Math.round(s.kaya * 100)}% rich)${distTxt}`;
      const tier = isDeep30 ? "deep30" : isDeep25 ? "deep25" : "shallow";
      return `<span class="ks-spot-chip" data-tier="${tier}" title="${escapeHtml(tip)}">${s.depthM}m · ${s.bars}/5</span>`;
    }).join("");

    el.innerHTML =
      `<div class="ks-spots" title="Green: ≥30m (Kuwe GT) · Blue: 25–29m (Barakuda) · Plain: under 25m">` +
        `<span class="ks-spots-lbl">Busy spots</span>` +
        `<div class="ks-spots-list">${chipsHtml}</div>` +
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
    const scope = document.querySelector<HTMLElement>(GAME_SEL.root);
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
    updateStatusMsg(apLive.title, apLive.detail, "info");
  }

  // ---- Titik jemput Naik bareng (kapten & penumpang berkumpul agar saling terlihat di realtime) ----
  let pickupArrived = false;
  // Host yang sedang menjemput & sudah dekat: tamu cukup diam di tempat (Host yang datang ke posisinya)
  const GUEST_WAIT_FOR_HOST_M = 400;
  function guestShouldWaitForHost() {
    const lob = lobbyState.active && lobbyState.role === "guest" ? lobbyState.lobby : null;
    if (!lob || lob.status !== "jemput" || !lob.spot || !liveShipData.synced) return false;
    // Mode titik temu: tamu terus melaju ke titik temu (Host tidak datang sampai ke posisi tamu)
    if (meetFor(lob, getMyCrewName())) return false;
    return Math.hypot(lob.spot.x - liveShipData.x, lob.spot.z - liveShipData.z) <= GUEST_WAIT_FOR_HOST_M;
  }

  // Titik jemput dijepit ke perairan aman kapal Host dan menjauhi dermaga.
  function clampPickupPoint(p: Point): Point {
    const b = getBoatSafeBounds(pancingProfile.lepasM || 0);
    const x = Math.max(b.safeX0, Math.min(b.safeX1, p.x));
    let z = Math.max(b.safeZ0, Math.min(b.safeZ1, p.z));
    if (x > PIER_OBSTACLE.xMin && x < PIER_OBSTACLE.xMax && z > PIER_OBSTACLE.zMin) z = PIER_OBSTACLE.clearZ;
    return { x, z };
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
    return { ...clampPickupPoint(best), name: best.name };
  }

  // Sejak tamu pertama (kursi lobby terpakai >= MEET_MIN_GUESTS): Host & tamu bertemu di titik tengah yang
  // dibagi sesuai kecepatan jelajah masing-masing. Titik dikirim ke tamu lewat heartbeat (`meet`).
  let hostMeet: { x: number; z: number; name: string; etaSec: number | null } | null = null;
  function planHostMeet(pending: LobbyMemberView[]) {
    const lobby = lobbyState.lobby;
    if (!lobby || !liveShipData.synced) return null;
    const plan = planRendezvous({
      host: { x: liveShipData.x, z: liveShipData.z },
      hostSpeed: cruiseTracker.value(),
      pending: pending.map(m => ({ name: m.name, pos: m.pos, speed: m.speed })),
      seatedGuests: lobbyGuestSeats({ maxSeats: lobby.maxSeats, members: lobby.members, passengers: lobby.passengers }).used,
      clamp: clampPickupPoint
    });
    hostMeet = plan && plan.midway ? stabilizeMeet(hostMeet, { x: plan.x, z: plan.z, name: plan.name, etaSec: plan.etaSec }) : null;
    setLobbyMeetPoint(hostMeet ? { x: hostMeet.x, z: hostMeet.z, name: hostMeet.name } : null);
    return plan;
  }
  function clearHostMeet() {
    hostMeet = null;
    setLobbyMeetPoint(null);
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
    updateStatusMsg(`Heading to pickup point · ${Math.round(d)}m`, detail, "info");
    return "sailing";
  }

  // Tamu dengan titik temu dari Host: melaju ke titik itu (Host datang dari arah berlawanan).
  function sailToGuestMeet(meet: Point) {
    const res = sailToPickup(`Meeting the Host halfway · meeting point (${Math.round(meet.x)}, ${Math.round(meet.z)})`, meet);
    if (res === "sailing") {
      const d = Math.round(Math.hypot(meet.x - liveShipData.x, meet.z - liveShipData.z));
      updateStatusMsg(`Heading to meeting point · ${d}m`, "The Host is heading here too · their in-game invite is accepted automatically once their boat is in view.", "info");
    } else if (res === "arrived") {
      updateStatusMsg("At the meeting point", "Waiting for the Host's boat and in-game invite…", "info");
    }
    return res;
  }

  const pilotPickup = { arrivedAt: 0, cooldownUntil: 0, logged: false, timedOutNames: new Set() };
  function pilotPickupStep() {
    const active = pilotPickupStepInner();
    hostPickupActive = active;
    if (!active) clearHostMeet();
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
      clearHostMeet();
      pilotPickup.arrivedAt = 0;
      updateStatusMsg(
        `Waiting for in-game accept · ${awaitingInGame.map(m => m.name).join(", ")}`,
        "Boarding invite sent · holding position until the guest boards or the invite expires.",
        "wait"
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
      clearHostMeet();
      autoInviteLobbyGuests(lobbyState.lobby);
    } else {
      const plan = planHostMeet(pendingLobbyGuests);
      if (hostMeet) {
        const eta = hostMeet.etaSec !== null ? ` · ±${hostMeet.etaSec}s` : "";
        res = sailToPickup(`Meeting ${hostMeet.name} halfway (split by boat speed)${eta}`, hostMeet);
      } else {
        const target = plan ? { x: plan.x, z: plan.z, name: plan.name } : getHostPickupTarget(pendingLobbyGuests);
        res = sailToPickup(
          target.name
            ? `Heading to ${target.name} (boats must see each other to send the in-game invite)`
            : `Picking up lobby crew ${names} at the pickup point (guest position unknown)`,
          target
        );
      }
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
        nearLobbyGuests.length ? `Inviting crew · ${nearLobbyGuests.map(m => m.name).join(", ")}` : "Waiting for crew at the pickup point",
        nearLobbyGuests.length ? `Crew nearby · waiting for them to board (${left}s)` : `${names} not in view yet · waiting ${left}s, then fishing resumes`,
        "info"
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
        updateStatusMsg("Spot reached", reasonMsg, "ok");
      }
    }
  }

  // Alur sheet game (toko umpan, kapal) berjalan async di ./sheet-actions.ts; di sini hanya
  // guard, state pending (selalu dilepas lewat finally), dan efek ke statistik/profil.
  const sheetDeps: SheetActionDeps = {
    root: document,
    click: (el) => naturalClick(el),
    pause: () => new Promise<void>((r) => { life.timeout(r, getActionDelay(0)); }),
    sleep: (ms) => new Promise<void>((r) => { life.timeout(r, ms); }),
    status: (title, detail, tone) => updateStatusMsg(title, detail, tone)
  };

  function reportFlowError(where: string, err: unknown) {
    console.warn(`[AutoMancing] ${where} gagal:`, err);
  }

  // 1. Ganti Umpan Milik Sendiri & (Opt-in) Auto Beli Umpan saat habis
  function scheduleBaitShopAction({ preferredBaitId = null, allowBuy = false }: { preferredBaitId?: string | null; allowBuy?: boolean } = {}) {
    if (autoUmpanPending) return;
    autoUmpanPending = true;

    updateStatusMsg(
      allowBuy ? "Checking or buying Umpan…" : "Switching Umpan…",
      allowBuy ? "Opening the Umpan shop…" : "Opening your Umpan list…",
      "info"
    );

    const isTernakMode = mancingConfig.strategiUmpan === "ternak-ikan";
    const isJustGoMode = mancingConfig.strategiUmpan === "just-go";
    const isLautLepasMode = usesIkanCumiBait();
    // Prioritaskan umpan terpilih yang sudah dimiliki sebelum membeli baru
    const selectedBait = preferredBaitId || getActiveSelectedBait();
    const defaultOwnedOrder = isJustGoMode
      ? [selectedBait]
      : isLautLepasMode
      ? ["umpan-ikan", "umpan-cumi"]
      : isTernakMode
      ? (allowBuy || mancingConfig.ternakMode === "agresif" ? ["umpan-cacing"] : ["umpan-ikan", "umpan-cacing"])
      : [selectedBait];
    const ownedOrder = [...(preferredBaitId ? [preferredBaitId] : []), ...defaultOwnedOrder]
      .filter((v, idx, arr) => v && arr.indexOf(v) === idx);

    // Paket 5 bila sisa slot target <= 5 atau saldo < 5, selain itu 10
    const sisaJual = pancingProfile.loaded ? Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni) : 30;
    const sisaSlot = pancingProfile.loaded ? sisaJual + Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan) : 50;
    const remainingTargetSlots = mancingConfig.stopRule === "sell-full" ? sisaJual : sisaSlot;
    const lowCoinPack5 = pancingProfile.loaded && pancingProfile.saldoKoin < 5.0;
    const preferPack5 = (mancingConfig.stopRule !== "bait-empty" && remainingTargetSlots > 0 && remainingTargetSlots <= 5) || lowCoinPack5;

    void runBaitShop(sheetDeps, {
      ownedOrder,
      canBuy: allowBuy && mancingConfig.autoUmpan,
      buyTarget: isTernakMode ? "umpan-cacing" : isLautLepasMode ? "umpan-cumi" : selectedBait,
      selectedBait,
      isTernakMode,
      preferPack5,
      apiStock: (id) => pancingProfile.umpanList?.find(u => u.id === id)?.stok ?? 0
    })
      .then((res) => {
        if (res.kind === "bought") mancingStats.umpanDibeli += res.qty;
        if (res.kind === "equipped" || res.kind === "bought") {
          fetchPancingData(true);
          updateMancingUI();
        } else if (res.kind === "stopped") {
          autoUmpanPending = false;
          toggleAutoMancing(false, res.notice);
        }
      })
      .catch((err: unknown) => reportFlowError("Toko umpan", err))
      .finally(() => { autoUmpanPending = false; });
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
    if (!document.querySelector(GAME_SEL.bukaKapal)) return false;

    ternakRodSwitchPending = true;
    updateStatusMsg("Switching Joran for Bait farm…", "Replacing Joran karang with your best other Joran…", "ok");
    void switchRod(sheetDeps, NON_KARANG_ROD_PRIORITY)
      .then((chosen) => {
        if (!chosen) return;
        pancingProfile.joranId = chosen.id;
        pancingProfile.joranNama = chosen.nama;
        try {
          localStorage.setItem("ks-pancing-joran", chosen.id);
        } catch (err) {
          console.debug("[AutoMancing] simpan joran ke localStorage gagal:", err);
        }
        ternakRodSwitchNotice = `Switched Joran karang to ${chosen.nama} (best other Joran).`;
        updateStatusMsg("Joran switched", `Switched Joran karang to ${chosen.nama} (best other Joran).`, "ok");
      })
      .catch((err: unknown) => reportFlowError("Ganti joran ternak", err))
      .finally(() => {
        ternakRodSwitchPending = false;
        updateMancingUI();
      });
    return true;
  }

  // 2. Auto Upgrade Peralatan Paling Worth It (Joran & Pendingin) dengan Natural Human Jitter
  function scheduleAutoUpgrade() {
    if (autoUpgradePending || isSheetOpen()) return;
    const now = performance.now();
    // Cek upgrade berkala tiap 60 detik agar tidak mengganggu lemparan
    if (now - lastUpgradeCheckTime < 60000) return;
    lastUpgradeCheckTime = now;
    if (!document.querySelector(GAME_SEL.bukaKapal)) return;

    autoUpgradePending = true;
    void runAutoUpgrade(sheetDeps, {
      isTernakMode: mancingConfig.strategiUmpan === "ternak-ikan",
      failed: upgradeFailedMap,
      saldoKoin: pancingProfile.saldoKoin
    })
      .then((res) => {
        if (!res) return;
        mancingStats.upgradeTerpasang.push(...res.installed);
        if (res.failedId) upgradeFailedMap[res.failedId] = true;
        if (res.refetch) fetchPancingData(true);
      })
      .catch((err: unknown) => reportFlowError("Auto-upgrade", err))
      .finally(() => {
        autoUpgradePending = false;
        updateMancingUI();
      });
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
      updateStatusMsg("Syncing…", "Loading today's Mancing data…", "wait");
      await fetchPancingData(true);

      if (!pancingProfile.loaded) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "Mancing status not ready",
          detail: pancingProfile.loadError || "Couldn't load Mancing status. Press Refresh, then Start again.",
          tone: "warn",
          state: "failed"
        };
        updateMancingUI();
        return;
      }

      if (!mancingConfig.strategiUmpan) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "Choose a template first",
          detail: "Choose a template before pressing Start.",
          tone: "warn"
        };
        updateMancingUI();
        return;
      }

      if (mancingConfig.strategiUmpan === "laut-lepas") {
        const readiness = getLautLepasReadiness();
        if (!readiness.ready) {
          mancingConfig.autoMancing = false;
          const missing = [
            !readiness.kapalOk ? `${LAUT_LEPAS_KAPAL_LABEL} (offshore range ≥${LAUT_LEPAS_MIN_LEPAS_M}m; ${readiness.kapalNama || "your boat"} has ${readiness.lepasM}m)` : "",
            !readiness.joranOk ? "Joran samudra equipped" : ""
          ].filter(Boolean).join(" and ");
          stopStatusOverride = {
            title: "Laut Lepas requirements not met",
            detail: `Needs ${missing}. Equip them in the game, then press Start again.`,
            tone: "warn",
            state: "stopped"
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
            title: `Fish Umpan target reached (${umpanIkanStokNow}/${targetVal})`,
            // ui-text-allow: game item name
            detail: `You have ${umpanIkanStokNow} Ikan Kecil Hidup. Mancing stopped.`,
            tone: "ok",
            state: "completed"
          });
          return;
        }
      }
      const stopReason = isTernakAgresif ? null : evaluateStopRule(mancingConfig.stopRule, pancingProfile);

      if (stopReason) {
        stopStatusOverride = { ...stopReason, tone: "warn" };
        mancingConfig.autoMancing = false;
        updateMancingUI();
        return;
      }

      if (sisaJual === 0) {
        updateStatusMsg(`Sell quota used (${pancingProfile.jualMaks}/${pancingProfile.jualMaks})`, `Tas: ${pancingProfile.tasIkan}/${pancingProfile.tasMaks}. Other fish are kept in Tas for tomorrow.`, "warn");
      } else if (sisaTas === 0) {
        updateStatusMsg(`Tas full (${pancingProfile.tasMaks}/${pancingProfile.tasMaks})`, `${sisaJual} sells left today. Fish are sold right away.`, "warn");
      } else {
        updateStatusMsg("Started", `Today: ${pancingProfile.lempar} casts · sells left: ${sisaJual} · Tas slots left: ${sisaTas}.`, "ok");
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
    reportMancingRun();
    protection.sync(nextState && isMancingPage());
    updateMancingUI();
    syncOffRouteView();
  }

  // Sumber daya milik tampilan (drag/dock, keyboard tab, auto-scan lobby, timer tombol) hidup di lingkup
  // per-pasang ini, bukan di `life` fitur: melepas HUD saat meninggalkan /mancing melepas semuanya, sehingga
  // kunjungan berulang tidak menahan pohon HUD lama atau menumpuk interval (MAN-X04). Mesin tidak disentuh.
  let hudView: Lifecycle | null = null;
  /** Akar presentasi kontrol yang sedang terpasang (panel lama atau tampilan workspace); null = tidak ada. */
  let hudRoot: HTMLElement | null = null;
  function unmountMancingHUD() {
    const view = hudView;
    hudView = null;
    view?.dispose();
    document.getElementById("ks-mancing-hud")?.remove();
  }

  function createMancingHUD() {
    const existing = document.getElementById("ks-mancing-hud");
    if (existing && hudView && !hudView.disposed) return;
    // HUD dilepas pihak lain atau lingkup yatim: bersihkan dulu agar pemasangan tetap idempoten.
    if (existing || hudView) unmountMancingHUD();
    const view = life.child();
    hudView = view;
    ensureMancingHudStyles();

    const hud = document.createElement("div");
    hud.id = "ks-mancing-hud";
    hud.className = "ks-hud";
    hud.dataset.activity = "mancing";
    hud.role = "region";
    hud.setAttribute("aria-labelledby", "ks-mancing-title");

    hud.innerHTML = renderMancingHudMarkup(lobbyState.serverUrl);

    document.body.appendChild(hud);
    hudRoot = hud;
    protection.render();

    view.add(() => { hud.remove(); if (hudRoot === hud) hudRoot = null; });
    view.add(makeDraggable(hud, {
      handle: byId("ks-mancing-header") ?? undefined,
      storageKey: MANCING_HUD_POS_KEY
    }));
    makeResizable(hud, {
      storageKey: "ks_hud_size_mancing",
      posStorageKey: MANCING_HUD_POS_KEY,
      minWidth: 320,
      minHeight: 280
    });

    const applyHudHeight = (minimized: boolean): void => {
      if (minimized) {
        hud.style.height = "auto";
      } else if (hud.dataset.ksSavedHeight) {
        hud.style.height = hud.dataset.ksSavedHeight;
      }
    };
    const minimize = bindMinimize({
      button: hudEl("ks-mancing-toggle"),
      body: hudEl("ks-mancing-content"),
      storageKey: minimizeStorageKey(MANCING_HUD_POS_KEY),
      shownDisplay: "flex",
      onChange: applyHudHeight
    });
    applyHudHeight(minimize.isMinimized());

    bindMancingControls(view, true);
  }

  // ---- Workspace (R6.2D) ----
  // Presentasi workspace dipasang (`ws.attach`) hanya selama di /mancing, sama dengan panel lama, sehingga
  // perbaikan R6.0 (MAN-X04: tanpa interval tampilan di luar rute) tetap berlaku. Pemuatan data per kunjungan
  // (status kru, sesi lobby, profil harian) adalah bagian mesin: berjalan saat masuk /mancing walau pengguna
  // sedang membuka aktivitas lain, dan tidak diulang setiap kali tampilan dibuka ulang.
  let detachWorkspaceView: Disposer | null = null;
  /** Tampilan sudah pernah terpasang pada kunjungan /mancing ini (pemasangan ulang tidak mengulang efek tab). */
  let viewMountedThisVisit = false;

  function mountWorkspaceView(container: HTMLElement, viewLife: Lifecycle): void {
    ensureMancingHudStyles();
    container.innerHTML = renderMancingViewMarkup(lobbyState.serverUrl);
    const root = container.querySelector<HTMLElement>("#ks-mancing-view");
    if (!root) return;
    hudRoot = root;
    hudView = viewLife;
    viewLife.add(() => {
      if (hudRoot === root) hudRoot = null;
      if (hudView === viewLife) hudView = null;
      container.innerHTML = "";
    });
    protection.render();
    const firstThisVisit = !viewMountedThisVisit;
    viewMountedThisVisit = true;
    bindMancingControls(viewLife, false, firstThisVisit);
    updateMancingUI();
  }

  /**
   * R6.3D: di luar /mancing selama Auto-Mancing menyala, tampilan workspace menampilkan status Waiting + Stop
   * (jalur Stop yang sama dengan tombol di /mancing). Tidak ada pemuatan per kunjungan, loop, atau perilaku baru.
   */
  let detachOffRouteView: Disposer | null = null;
  function mountOffRouteView(container: HTMLElement, viewLife: Lifecycle): void {
    container.innerHTML = renderMancingOffRouteMarkup();
    const stop = container.querySelector<HTMLElement>("#ks-mancing-offroute-stop");
    if (stop) viewLife.listen(stop, "click", () => { if (mancingConfig.autoMancing) void toggleAutoMancing(false); });
    viewLife.add(() => { container.innerHTML = ""; });
  }
  function syncOffRouteView(): void {
    if (!ws) return;
    const want = !detachWorkspaceView && !isMancingPage() && mancingConfig.autoMancing;
    if (want && !detachOffRouteView) detachOffRouteView = ws.attach(mountOffRouteView);
    else if (!want && detachOffRouteView) {
      const detach = detachOffRouteView;
      detachOffRouteView = null;
      detach();
    }
  }

  function attachWorkspacePresentation(target: DeferredActivity): void {
    if (detachWorkspaceView) return;
    // Tampilan penuh menggantikan tampilan di luar rute (attach mengganti presentasi; pelepas lama jadi no-op).
    detachOffRouteView = null;
    viewMountedThisVisit = false;
    fetchCrewState(true);
    restoreLobbySession();
    fetchPancingData(false);
    detachWorkspaceView = target.attach(mountWorkspaceView);
  }

  function detachWorkspacePresentation(): void {
    const detach = detachWorkspaceView;
    detachWorkspaceView = null;
    detach?.();
  }

  /** Pasang presentasi kontrol aktif (idempoten; dipanggil setiap tick di /mancing). */
  function ensureMancingPresentation(): void {
    if (ws) attachWorkspacePresentation(ws);
    else createMancingHUD();
  }

  function removeMancingPresentation(): void {
    if (ws) detachWorkspacePresentation();
    else unmountMancingHUD();
  }

  /**
   * Ikat kontrol Mancing di presentasi yang sedang terpasang (panel lama atau tampilan workspace). Semua
   * sumber daya tampilan didaftarkan ke `view`. `bootstrap` = panel lama: pemuatan data per kunjungan ikut
   * pemasangan HUD seperti sebelumnya. `tabEffects` = efek pembukaan tab tersimpan (pindai lobby, muat Kulkas).
   */
  function bindMancingControls(view: Lifecycle, bootstrap: boolean, tabEffects = true): void {
    const hudTabs = MANCING_HUD_TABS;

    let quietTabSync = !tabEffects;
    function setActiveHudTab(tabKey: string, persist = true) {
      const nextTab = VALID_TABS.has(tabKey) ? tabKey : "main";
      const effects = !quietTabSync;
      mancingConfig.activeTab = nextTab;
      applyTabSelection(hudTabs, nextTab as MancingTab, (key) => document.getElementById(`ks-tab-${key}`));
      hudTabs.forEach((key) => {
        const panel = document.getElementById(`ks-panel-${key}`);
        if (panel) panel.style.display = key === nextTab ? (key === "history" ? "flex" : "block") : "none";
      });
      if (!effects) {
        // Pemasangan ulang tampilan workspace: tab tersimpan dipulihkan tanpa memuat ulang data.
      } else if (nextTab === "lobby") {
        scanServerLobbies();
      } else if (nextTab === "ikan") {
        if (typeof renderIkanPanel === "function") renderIkanPanel();
        fetchKulkasData(false, true);
      }
      if (persist) saveMancingSettings();
    }

    hudTabs.forEach((key) => {
      const tabBtn = document.getElementById(`ks-tab-${key}`);
      if (tabBtn) tabBtn.onclick = () => setActiveHudTab(key);
    });
    // Navigasi ←/→/Home/End bersama (ARIA penuh); listener ikut hilang bersama elemen HUD.
    view.add(bindTabKeyboard({
      ids: hudTabs,
      tab: (key) => document.getElementById(`ks-tab-${key}`),
      panelId: (key) => `ks-panel-${key}`,
      select: (key) => setActiveHudTab(key)
    }));

    const mainProfitRow = document.getElementById("ks-main-profit-row");
    if (mainProfitRow) {
      mainProfitRow.onclick = () => {
        setActiveHudTab("history");
        document.getElementById("ks-tab-history")?.focus();
      };
    }

    const btnMiniWin = document.getElementById("ks-mancing-mini-win");
    if (btnMiniWin) {
      btnMiniWin.onclick = () => {
        if (!openMancingMiniWindow(window.location.href)) {
          updateStatusMsg("Pop-up blocked", "Allow pop-ups for this site to open the Mancing mini window.", "warn");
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
          const curFase = document.querySelector<HTMLElement>(GAME_SEL.root)?.getAttribute("data-fase") || "";
          const hasHasil = Boolean(document.querySelector<HTMLElement>(GAME_SEL.hasil));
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
            "Finishing current catch",
            stopAfterCatchSawCast
              ? "Mancing stops after this catch."
              : "Mancing stops after one more catch.",
            "warn"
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
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? MANCING_TEXT.speedModes.natural : MANCING_TEXT.speedModes.fast;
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
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? MANCING_TEXT.speedModes.natural : MANCING_TEXT.speedModes.fast;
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
    quietTabSync = false;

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
        const done = (ok: boolean) => { if (btnLog) { btnLog.innerHTML = actionButtonHtml(ok ? MESSAGE.copiedLines(all.length) : MESSAGE.copyFailed, ok ? "success" : "failure"); view.timeout(() => { btnLog.innerHTML = actionButtonHtml(MANCING_TEXT.crewLogCopy, "copy"); }, 2500); } };
        try {
          navigator.clipboard.writeText(text).then(() => done(true), () => { console.log(text); done(false); });
        } catch (_) { console.log(text); done(false); }
      };
      let answered = false;
      const releaseResult = view.listen<CustomEvent<unknown>>(window, "ks_kru_log_dump_result", (e) => { answered = true; releaseResult(); finish(parseKruLogEntries(e.detail)); });
      window.dispatchEvent(new CustomEvent("ks_kru_log_dump"));
      view.timeout(() => { if (!answered) { releaseResult(); finish([]); } }, 800);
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
    if (bootstrap) fetchCrewState(true);

    const lobbyUrlInput = byId<HTMLInputElement>("ks-lobby-server-url");
    if (lobbyUrlInput) {
      lobbyUrlInput.onchange = () => {
        lobbyState.serverUrl = lobbyUrlInput.value.trim() || DEFAULT_LOBBY_SERVER;
        try { localStorage.setItem(LOBBY_SERVER_KEY, lobbyState.serverUrl); } catch (err) { storageError(err); }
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
          // ui-text-allow: API path (request, not UI text)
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
    if (bootstrap) restoreLobbySession();
    // Daftar lobby & undangan segar otomatis selama tab Lobby terbuka, terlihat, dan belum bergabung
    view.interval(() => {
      if (mancingConfig.activeTab !== "lobby" || document.hidden || lobbyState.active) return;
      void scanServerLobbies(true);
    }, LOBBY_AUTO_SCAN_MS);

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
    const renderThisIkanPanel = () => renderIkanPanelView(ikanPanelRoot, ikanPanelView);
    renderIkanPanel = renderThisIkanPanel;
    // Penutup ini memegang konteks createMancingHUD (termasuk `hud`): lepas saat HUD dilepas agar pohon lama
    // tidak tertahan sampai pemasangan berikutnya.
    view.add(() => { if (renderIkanPanel === renderThisIkanPanel) renderIkanPanel = null; });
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
      sellDailyBagIkan,
      schedule: (fn, ms) => { view.timeout(fn, ms); }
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

    // Ambil data profil harian awal begitu HUD terpasang (workspace: saat masuk /mancing)
    if (bootstrap) fetchPancingData(false);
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
        setToneClass(statTasEl, pancingProfile.tasIkan >= pancingProfile.tasMaks ? "danger" : null);
      }
      if (statJualEl) {
        const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
        statJualEl.textContent = `${pancingProfile.jualHariIni}/${pancingProfile.jualMaks}`;
        setToneClass(statJualEl, sisaJual === 0 ? "warn" : null);
      }
      if (statSaldoEl) {
        statSaldoEl.textContent = formatKoin(pancingProfile.saldoKoin);
      }
      if (statKapalEl) {
        const jarakText = pancingProfile.lepasM > 0 ? `+${pancingProfile.lepasM}m offshore range` : "Bay only (no offshore range)";
        statKapalEl.textContent = `${pancingProfile.kapalNama} · ${jarakText}`;
      }
      if (statFiturKapalEl) {
        const fiturRow = document.getElementById("ks-stat-fitur-row");
        const hasAnyFeature = Boolean(pancingProfile.hasJaring || pancingProfile.hasLampu);
        if (fiturRow) fiturRow.style.display = hasAnyFeature ? "flex" : "none";
        const jaringText = pancingProfile.hasJaring
          ? `Jaring ${pancingProfile.jaringSisa}/${pancingProfile.jaringHarian}`
          : "";
        const lampuText = pancingProfile.hasLampu ? "Light" : "";
        statFiturKapalEl.textContent = [jaringText, lampuText].filter(Boolean).join(" · ") || "None";
        setToneClass(statFiturKapalEl, hasAnyFeature ? null : "muted");
      }
      if (statJoranEl) {
        statJoranEl.textContent = pancingProfile.joranNama || pancingProfile.joranId;
      }
      if (statUmpanEl) {
        const activeType = getEquippedUmpanType();
        const labelMap: Record<string, string> = BAIT_LABELS;
        const apiEntry = Array.isArray(pancingProfile.umpanList)
          ? pancingProfile.umpanList.find(u => u.id === activeType)
          : null;
        const domStok = readUmpanStok();
        const stok = domStok >= 0 ? domStok : (apiEntry?.stok ?? 0);
        const nama = apiEntry?.nama || labelMap[activeType] || activeType;
        statUmpanEl.textContent = `${nama} (${stok})`;
        setToneClass(statUmpanEl, stok <= 0 ? "danger" : null);
      }
    }

    if (sonarInfoEl) {
      const sonar = readSonar();
      sonarInfoEl.textContent = formatSonarText(sonar);
    }
    renderSonarRamaiSpots();

    renderMancingPlan();
    renderCrewPanel();

    const hud = hudRoot;
    if (hud) {
      const jaringWrap = document.getElementById("ks-opt-jaring-lampu-wrap");
      const noBoatExtras = pancingProfile.loaded && !pancingProfile.hasJaring && !pancingProfile.hasLampu;
      if (jaringWrap) {
        // "" keeps the .kp-row grid (label left, switch right); "flex" put the switch beside the label.
        jaringWrap.style.display = noBoatExtras ? "none" : "";
      }

      const featureInputs = hud.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="number"], select');
      featureInputs.forEach((input) => {
        // Urutan Tas hanya tampilan; tetap bisa dipakai walau profil pancing belum termuat.
        if (input.id === "ks-tas-sort") return;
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
          tplBadge.textContent = "Required";
          setToneClass(tplBadge, "warn");
        } else {
          const baseName = templateLabel(mancingConfig.strategiUmpan, mancingConfig.ternakMode);
          tplBadge.textContent = mancingConfig.templateCustom ? `${baseName} · Custom` : baseName;
          setToneClass(tplBadge, mancingConfig.templateCustom ? "warn" : "ok");
        }
      }
      if (tplDesc) {
        if (mancingConfig.strategiUmpan === "just-go") {
          const baitLabel = umpanShortName(mancingConfig.justGoUmpan);
          const castLabel = mancingConfig.justGoCastMode === "lempar" ? "Lempar" : "Celup";
          tplDesc.textContent = `${baitLabel} · ${castLabel} · sell all (above Umpan cost).`;
        } else if (mancingConfig.strategiUmpan === "cumi") {
          tplDesc.textContent = "Cumi straight to ≥25m (Celup · sell all).";
        } else if (mancingConfig.strategiUmpan === "ternak-ikan") {
          const tVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
          tplDesc.textContent = mancingConfig.ternakMode === "agresif"
            ? (tVal > 0
              ? `Cacing in shallow water (2–10m) → collect ${tVal} fish Umpan, then stop; other fish follow Selling.`
              : "Cacing in shallow water (2–10m) → keep collecting fish Umpan; other fish follow Selling.")
            : `Cacing in shallow water (2–10m) → collect ${getTernakBatchTarget()} fish Umpan → ≥25m (2.3×).`;
        } else if (mancingConfig.strategiUmpan === "numpang") {
          const st = readNumpangState();
          tplDesc.textContent = st.aboard
            ? `Aboard ${st.kaptenNama ? `${st.kaptenNama}'s` : "a friend's"} boat · fish Umpan/Cumi · Celup · the captain steers.`
            : "Wait for a friend's invite → board automatically → Celup on their boat (no casting from your own boat).";
        } else if (mancingConfig.strategiUmpan === "laut-lepas") {
          const ready = getLautLepasReadiness();
          const syarat = ready.isNumpang
            ? "riding the captain's boat"
            : ready.ready
            ? `${ready.kapalNama || "Boat"} and Joran samudra ready`
            : `Missing: ${[!ready.kapalOk ? LAUT_LEPAS_KAPAL_LABEL : "", !ready.joranOk ? "Joran samudra" : ""].filter(Boolean).join(" + ")}`;
          tplDesc.textContent = `Fish Umpan → falls back to Cumi · Laut Lepas ≥${LAUT_LEPAS_TARGET_DEPTH}m (marlin/sailfish/tuna) · ${syarat}.`;
        } else {
          // Tanpa template: lencana "Required" dan judul status sudah memintanya.
          tplDesc.textContent = "";
        }
        tplDesc.hidden = !tplDesc.textContent;
      }

      const stopRuleSel = document.getElementById("ks-opt-stop-rule");
      const maxSell = pancingProfile.jualMaks || 30;
      const maxTotal = maxSell + (pancingProfile.tasMaks || 20);
      if (stopRuleSel) {
        const optAll = stopRuleSel.querySelector('option[value="all-full"]');
        const optSell = stopRuleSel.querySelector('option[value="sell-full"]');
        const maxTas = maxTotal - maxSell;
        if (optAll) optAll.textContent = stopRuleOptionLabel("all-full", maxSell, maxTas);
        if (optSell) optSell.textContent = stopRuleOptionLabel("sell-full", maxSell, maxTas);
      }

      const summaryEl = document.getElementById("ks-settings-summary");
      if (summaryEl) {
        const minStr = formatKoin(roundCoin(mancingConfig.sellMinPrice));
        const lootText = mancingConfig.sellMethod === "above-min"
          ? `Sell fish ≥${minStr}, keep the rest`
          : "Make Umpan when possible, otherwise sell all";
        const stopText = mancingConfig.stopRule === "sell-full"
          ? `stop at ${maxSell}/${maxSell} sold`
          : mancingConfig.stopRule === "bait-empty"
          ? "continue until Umpan runs out"
          : `stop at ${maxTotal}/${maxTotal} full`;
        summaryEl.textContent = `${lootText} · ${stopText}.`;
      }

      const autoUmpanWrap = document.getElementById("ks-opt-auto-umpan-wrap");
      if (autoUmpanWrap) {
        const buyBaitName = mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Cacing Laut"
          : umpanShortName(getActiveSelectedBait());
        autoUmpanWrap.title = isTernakAgresifMode()
          ? "Always on for Bait farm · Aggressive: buys Cacing Laut when you run out."
          : mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Off by default. In Bait farm, buys Cacing Laut when you run out."
          : `Off by default. Buys the selected Umpan (${buyBaitName}) when you run out.`;
      }
    }

    if (btn) {
      btn.dataset.action = mancingConfig.autoMancing ? "stop" : "";
      if (!pancingProfile.loaded) {
        if (pancingProfile.loading) {
          btn.disabled = true;
          setStartButton(btn, MESSAGE.loading);
          updateStatusMsg(MESSAGE.loading, "Reading your Mancing status…", "wait");
        } else if (pancingProfile.loadError) {
          btn.disabled = false;
          setStartButton(btn, MANCING_TEXT.refresh, "refresh");
          // Badge eksekusi sudah "Failed"; judul menyebut apa yang gagal (tanpa mengulang state).
          updateStatusMsg("Couldn't load Mancing status", pancingProfile.loadError, "fail");
        } else {
          btn.disabled = true;
          setStartButton(btn, MESSAGE.loading);
        }
      } else if (!mancingConfig.strategiUmpan && !mancingConfig.autoMancing) {
        btn.disabled = true;
        // R6.3C: satu pengingat saja. Judul status menyebut langkahnya; kartu Template di bawah memberi pilihannya.
        setStartButton(btn, MANCING_TEXT.start, "start");
        updateStatusMsg(MANCING_TEXT.chooseTemplate, "", "warn", null, true);
      } else if (mancingConfig.autoMancing) {
        btn.disabled = false;
        setStartButton(btn, MANCING_TEXT.stop, "stop");
      } else {
        btn.disabled = false;
        setStartButton(btn, MANCING_TEXT.start, "start");
        if (stopStatusOverride) {
          updateStatusMsg(stopStatusOverride.title, stopStatusOverride.detail, stopStatusOverride.tone);
        } else if (statusEl) {
          // Satu indikator eksekusi: badge "Ready" di sebelahnya. Judul status memberi langkah berikutnya.
          updateStatusMsg(MANCING_TEXT.pressStart, "", undefined, null, true);
        }
      }
    }

    const lastOneBtn = document.getElementById("ks-mancing-lastone-btn");
    if (lastOneBtn) {
      lastOneBtn.style.display = mancingConfig.autoMancing ? "inline-flex" : "none";
      lastOneBtn.setAttribute("data-armed", stopAfterCatch ? "true" : "false");
      lastOneBtn.textContent = stopAfterCatch ? MANCING_TEXT.finishCatchArmed : MANCING_TEXT.finishCatch;
      lastOneBtn.setAttribute("aria-pressed", stopAfterCatch ? "true" : "false");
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
      const execState: ExecutionState = mancingConfig.autoMancing
        ? "running"
        : stopStatusOverride?.state ?? (pancingProfile.loadError && !pancingProfile.loaded ? "failed" : "ready");
      liveBadge.textContent = isLastOne ? `${EXECUTION_LABEL.running} · last catch` : EXECUTION_LABEL[execState];
      liveBadge.setAttribute("data-live", mancingConfig.autoMancing && !isLastOne ? "true" : "false");
      liveBadge.setAttribute("data-last-one", isLastOne ? "true" : "false");
    }

    const modePill = document.getElementById("ks-mode-pill");
    if (modePill) {
      modePill.textContent = mancingConfig.modeNatural ? MANCING_TEXT.speedModes.natural : MANCING_TEXT.speedModes.fast;
    }

    const tabHistBtn = document.getElementById("ks-tab-history");
    if (tabHistBtn) {
      tabHistBtn.textContent = mancingStats.history.length > 0
        ? `${MANCING_TEXT.tabs.history} (${mancingStats.history.length})`
        : MANCING_TEXT.tabs.history;
    }
    const tabIkanBtn = document.getElementById("ks-tab-ikan");
    if (tabIkanBtn) {
      tabIkanBtn.textContent = pancingProfile.tasIkan > 0
        ? `${MANCING_TEXT.tabs.ikan} (${pancingProfile.tasIkan})`
        : MANCING_TEXT.tabs.ikan;
    }
    if (mancingConfig.activeTab === "ikan" && typeof renderIkanPanel === "function") {
      renderIkanPanel();
    }
    const tabSetBtn = document.getElementById("ks-tab-settings");
    if (tabSetBtn) {
      tabSetBtn.textContent = mancingConfig.templateCustom ? `${MANCING_TEXT.tabs.settings} *` : MANCING_TEXT.tabs.settings;
      tabSetBtn.title = mancingConfig.templateCustom ? "Setup differs from the template" : "";
    }

    const todayCatches = pancingProfile.loaded
      ? Math.max(pancingProfile.dapat || 0, mancingStats.catches)
      : mancingStats.catches;
    if (countEl) {
      countEl.textContent = `${todayCatches} caught`;
    }
    const histCatchesEl = document.getElementById("ks-hist-catches");
    if (histCatchesEl) histCatchesEl.textContent = `${todayCatches}`;
    const histLossesEl = document.getElementById("ks-hist-losses");
    if (histLossesEl) histLossesEl.textContent = `${mancingStats.losses}`;

    const timeStats = computeMancingTimeStats(mancingStats.history);
    const primaryAvgMs = timeStats.avgWaitMs !== null ? timeStats.avgWaitMs : timeStats.avgDurationMs;
    const avgWaitMmSs = primaryAvgMs !== null ? formatWaitMmSs(primaryAvgMs) : "–";
    const avgTotalMmSs = timeStats.avgDurationMs !== null ? formatWaitMmSs(timeStats.avgDurationMs) : "–";
    const totalTimeLabel = timeStats.totalDurationMs > 0 ? formatDurationCompact(timeStats.totalDurationMs) : "";
    const avgTooltip = timeStats.sampleCount > 0
      ? `Avg wait: ${avgWaitMmSs} · Avg total (incl. reeling): ${avgTotalMmSs} · Active today: ${totalTimeLabel} (${timeStats.sampleCount} ${timeStats.sampleCount === 1 ? "catch" : "catches"})`
      : "Average times appear after your first catch.";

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
            return `<tr class="ks-hist-item"><td colspan="8" class="ks-hist-note">${escapeHtml(entry)}</td></tr>`;
          }
          if (entry && entry.text) {
            return `<tr class="ks-hist-item"><td colspan="8" class="ks-hist-note">${escapeHtml(entry.text)}</td></tr>`;
          }
          const row = formatHistoryRowData(entry);
          const isNeutralZero = row.profitVal === 0 && (entry.action === "Simpan" || !entry.isLoss);
          const profitSign = isNeutralZero ? "zero" : row.profitVal > 0 ? "up" : "down";
          const actionKind = getHistoryActionKind(String(entry.action || ""), Boolean(entry.isLoss));

          const catchClockFull = formatCatchClockFull(entry.caughtAt);
          const waitMinText = formatWaitMinutes(entry.waitMs);
          const durCompact = typeof entry.durationMs === "number" ? formatDurationCompact(entry.durationMs) : "";
          const tipParts = [row.lineText];
          if (catchClockFull) tipParts.push(`Time: ${catchClockFull}`);
          if (waitMinText) tipParts.push(`Wait: ${waitMinText}`);
          if (durCompact) tipParts.push(`Total: ${durCompact}`);
          const rowTip = tipParts.join(" · ");

          return `<tr class="ks-hist-item" data-loss="${entry.isLoss ? "true" : "false"}" title="${escapeHtml(rowTip)}">` +
            `<td class="ks-h-time">${escapeHtml(row.timeText)}</td>` +
            `<td class="ks-h-wait">${escapeHtml(row.waitText)}</td>` +
            `<td class="ks-h-bait">${escapeHtml(row.baitText)}</td>` +
            `<td class="ks-h-name">${escapeHtml(row.nameText)}</td>` +
            `<td class="ks-h-weight">${escapeHtml(row.weightText)}</td>` +
            `<td class="ks-h-sell">${row.sellText}</td>` +
            `<td class="ks-h-profit" data-sign="${profitSign}">${row.profitText}</td>` +
            `<td class="ks-h-act" data-act="${actionKind}">${escapeHtml(row.actionText)}</td>` +
          `</tr>`;
        }).join("");
        const totalBadge = totalTimeLabel
          ? `<span class="ks-hist-total" title="Total active Mancing time today (waiting + reeling)">Active ${escapeHtml(totalTimeLabel)}</span>`
          : "";
        const histHeadHtml =
          `<thead class="ks-hist-head"><tr>` +
            `<th class="ks-h-time">Time</th>` +
            `<th class="ks-h-wait">Wait</th>` +
            `<th class="ks-h-bait">Umpan</th>` +
            `<th class="ks-h-name">Catch</th>` +
            `<th class="ks-h-weight">Weight</th>` +
            `<th class="ks-h-sell" title="Sell price (koin)">Sell</th>` +
            `<th class="ks-h-profit" title="Profit (koin)">Profit</th>` +
            `<th class="ks-h-act">Action</th>` +
          `</tr></thead>`;
        lastEl.innerHTML =
          `<div class="ks-hist-top">` +
            `<span class="ks-hist-title">Today's history (${mancingStats.history.length})</span>` +
            totalBadge +
          `</div>` +
          `<div class="ks-hist-scroll ks-scroll">` +
            `<table class="ks-hist-table">${histHeadHtml}<tbody>${itemsHtml}</tbody></table>` +
          `</div>`;
      } else {
        lastEl.innerHTML = `<div class="ks-hist-empty">No catches yet today. Press Start to begin.</div>`;
      }
    }

    const profitEl = document.getElementById("ks-mancing-profit");
    const histProfitEl = document.getElementById("ks-hist-profit");
    const p = mancingStats.totalProfit;
    const pTone = p >= 0 ? "ok" : "danger";
    if (profitEl) {
      profitEl.textContent = formatSignedKoinNumber(p);
      profitEl.title = `Profit today: ${formatKoinDelta(p)}`;
      setToneClass(profitEl, pTone);
    }
    if (histProfitEl) {
      histProfitEl.textContent = formatKoinDelta(p);
      setToneClass(histProfitEl, pTone);
    }
  }

  function renderMancingPlan() {
    const planEl = document.getElementById("ks-mancing-plan");
    if (!planEl) return;
    const pendingPlan = renderPlanPendingHtml(pancingProfile.loaded, mancingConfig.strategiUmpan);
    planEl.hidden = pendingPlan === "";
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
    const tTone = reelState.tone;
    const tBar = document.getElementById("ks-reel-tension-bar");
    const tTxt = document.getElementById("ks-reel-tension-val");
    const pBar = document.getElementById("ks-reel-progress-bar");
    const pTxt = document.getElementById("ks-reel-progress-val");
    if (tBar) { tBar.style.width = `${tVal.toFixed(0)}%`; tBar.dataset.tone = tTone; }
    if (tTxt) { tTxt.textContent = `${tVal.toFixed(0)}%`; setToneClass(tTxt, tTone === "fail" ? "danger" : tTone === "warn" ? "warn" : "ok"); }
    if (pBar) { pBar.style.width = `${pVal.toFixed(0)}%`; }
    if (pTxt) { pTxt.textContent = `${pVal.toFixed(0)}%`; }
  }

  /**
   * Judul + detail status HUD. Tone dipilih tiap pemanggil (ikon + warna lewat setToneText), tidak
   * pernah diturunkan dari teks. Detail kosong mempertahankan detail sebelumnya kecuali `clearDetail`.
   */
  function updateStatusMsg(title: string, detail: string, tone?: Tone, reelState: ReelState | null = null, clearDetail = false) {
    const statusEl = document.getElementById("ks-mancing-status");
    const detailEl = document.getElementById("ks-mancing-detail");
    setToneText(statusEl, title, tone);
    if (detailEl && (detail || clearDetail) && detailEl.textContent !== detail) {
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
    isNight: () => isNightFromJamText(document.querySelector<HTMLElement>(GAME_SEL.jam)?.textContent),
    equippedBait: () => getEquippedUmpanType(),
    desiredRods: () => getDesiredRodCount(),
    readActiveRods: (btn) => readActiveRodCount(btn),
    readBoatMaxRods: (btn, fallback) => readBoatMaxRodCount(btn, fallback),
    status: (title, detail, tone) => updateStatusMsg(title, detail, tone),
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
    removeMancingPresentation();
  });

  // Loop Eksekusi Auto-Mancing (40ms) hanya hidup di /mancing. Di halaman lain tidak ada timer: konteks game
  // bersama (Navigation API: push/replace/Back/Forward) menyalakan loop saat kembali ke /mancing.
  let stopFastLoop: Disposer | null = null;
  function syncLoopToPage() {
    reportMancingRun();
    const onMancingPage = isMancingPage();
    ws?.setAvailable(onMancingPage);
    if (onMancingPage && !stopFastLoop) {
      stopFastLoop = life.interval(mancingTick, 40);
    } else if (!onMancingPage && stopFastLoop) {
      stopFastLoop();
      stopFastLoop = null;
      protection.sync(false);
      removeMancingPresentation();
    }
    syncOffRouteView();
  }
  watchGameContext(life, syncLoopToPage);
  syncLoopToPage();

  function mancingTick() {
    if (!isMancingPage()) {
      syncLoopToPage();
      return;
    }
    protection.sync(mancingConfig.autoMancing);

    ensureMancingPresentation();

    const layar = document.querySelector<HTMLElement>(GAME_SEL.root);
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
        const myMeet = acceptedGuest ? meetFor(lobbyState.lobby, getMyCrewName()) : null;
        if (!naikOtomatis && myMeet && mancingConfig.autoNavigasi) {
          sailToGuestMeet(myMeet);
        } else if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi && guestShouldWaitForHost()) {
          stopAutopilot();
          updateStatusMsg("Host coming to you", "The Host is close · staying put until their in-game invite appears…", "info");
        } else if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi) {
          const res = sailToPickup("Seat confirmed · heading to the pickup point (north edge of the bay) so the Host can see your boat.");
          if (res === "arrived") {
            updateStatusMsg("Waiting for the Host at the pickup point", "At the pickup point · waiting for the Host's boat and in-game invite…", "wait");
          }
        }
      }
    }
    if (mancingConfig.crewMode === "pilot" && !mancingConfig.autoMancing && lobbyState.active && lobbyState.role === "host" && (fase === "jalan" || fase === "diam")) {
      pilotPickupStep();
    }
    const hasilCard = document.querySelector<HTMLElement>(GAME_SEL.hasil);

    // Passive tracker fase lemparan (fallback bila umpan dimakan / ikan lepas tanpa memunculkan kartu hasil)
    if (fase === "tunggu" || fase === "sambar" || fase === "tarik") {
      if (stopAfterCatch) stopAfterCatchSawCast = true;
      if (!activeCastState || activeCastState.closed) {
        const nowPerf = performance.now();
        const nowWall = Date.now();
        const recentApiCast = lastApiCastBait && !lastApiCastBait.consumed && nowPerf - lastApiCastBait.at < 30000 ? lastApiCastBait : null;
        const resolvedCastBait = (recentApiCast ? recentApiCast.baitType : "") || getEquippedUmpanType();
        const domRods = readActiveRodCount(document.querySelector<HTMLButtonElement>(GAME_SEL.kail));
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
          if (document.querySelector<HTMLElement>(GAME_SEL.hasil)) return;
          const curFase = document.querySelector<HTMLElement>(GAME_SEL.root)?.getAttribute("data-fase") || "";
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
      updateStatusMsg("Fish caught", "Keeping it in Tas or selling it…", "ok");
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
      updateStatusMsg("Bite", "Setting the hook…", "warn");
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
      if (activeEl && activeEl.closest && (activeEl.closest("#ks-mancing-hud") || activeEl.closest("#ks-workspace")) && typeof activeEl.blur === "function") {
        activeEl.blur();
      }
      if (mancingConfig.autoGulung) {
        const barTali = document.querySelector<HTMLElement>(GAME_SEL.barTali);
        const barIkan = document.querySelector<HTMLElement>(GAME_SEL.barIkan);
        const btnGulung = document.querySelector<HTMLButtonElement>(GAME_SEL.gulung);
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

        const tone: Tone = isRed ? "fail" : isYellow ? "warn" : "ok";
        const stateText = isRed
          ? "(danger: easing off)"
          : slackGuardTriggered
          ? "(slack line: reeling in)"
          : reelCoolingDown
          ? `(easing off → ${reelTargetMin}%)`
          : `(holding → ${effectiveMax}%)`;
        updateStatusMsg(
          `Reeling · fish ${progress.toFixed(0)}%`,
          `Tension: ${tension.toFixed(0)}% ${stateText}`,
          tone,
          { tension, progress, tone }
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
        const sheetToko = document.querySelector<HTMLElement>(GAME_SEL.toko);
        if (sheetToko && isVisibleModalElement(sheetToko) && !autoUmpanPending && mancingConfig.autoUmpan && readUmpanStok() <= 0) {
          scheduleAutoBuyUmpan();
        } else if (!autoUmpanPending && !autoUpgradePending && !autoKulkasPending && !ternakRodSwitchPending) {
          const sheetName =
            openSheetEl.getAttribute?.("aria-label") ||
            openSheetEl.getAttribute?.("data-testid") ||
            "the game panel";
          updateStatusMsg("Waiting for a game panel", `Close ${sheetName} to continue Mancing.`, "wait");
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
            ? "handling the catch"
            : castScheduler.isPending()
            ? "casting"
            : autoUmpanPending
            ? "setting up Umpan"
            : autoUpgradePending
            ? "checking upgrades"
            : ternakRodSwitchPending
            ? "switching Joran"
            : smartTasPending
            ? "freeing a Tas slot"
            : "moving fish to Kulkas";
          updateStatusMsg("Waiting for an action", `Finishing ${activeOp}…`, "wait");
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
        toggleAutoMancing(false, FINISHED_CATCH_STATUS);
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
            title: `Fish Umpan target reached (${umpanIkanStokNow}/${targetVal})`,
            // ui-text-allow: game item name
            detail: `You have ${umpanIkanStokNow} Ikan Kecil Hidup. Mancing stopped.`,
            tone: "ok",
            state: "completed"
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
        updateStatusMsg("Waiting for the Mancing tab", "Switch back to this tab to keep casting.", "wait");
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
              ? `Captain ${lob.hostName} is still picking up crew`
              : `Captain ${lob.hostName} is still heading to the spot`;
            updateStatusMsg("Riding along · not there yet", `${why} · casting starts once the captain starts fishing.`, "info");
            return;
          }
          const stab = evaluateBoatStability(shipMotionSamples, performance.now());
          if (!stab.stable) {
            const waitSec = Math.max(0, Math.ceil((NUMPANG_STABLE_WINDOW_MS - stab.stillMs) / 1000));
            updateStatusMsg(
              "Waiting for the boat to settle",
              stab.reason === "no-data"
                ? `Aboard ${numpang.kaptenNama ? `${numpang.kaptenNama}'s` : "a friend's"} boat · waiting for the boat position…`
                : stab.stillMs < 500
                ? `Captain ${numpang.kaptenNama || ""} is still sailing · casting once the boat stays still for ${NUMPANG_STABLE_WINDOW_MS / 1000}s.`
                : `Boat is settling · casting in ${waitSec}s…`,
              "wait"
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
                updateStatusMsg(`Seat queue #${Number(myMem.queuePos) || "?"}`, "The Host's boat is full · you get a seat automatically when a guest leaves.", "wait");
              } else {
                updateStatusMsg("Taking a lobby seat", "Waiting for the lobby server to confirm your seat…", "wait");
              }
              return;
            }
          }
          if (autoAcceptAjakan()) return;
          const myMeet = lobbyState.active && lobbyState.role === "guest" ? meetFor(lobbyState.lobby, getMyCrewName()) : null;
          if (myMeet) {
            sailToGuestMeet(myMeet);
            return;
          }
          if (guestShouldWaitForHost()) {
            stopAutopilot();
            updateStatusMsg("Host coming to you", "The Host is close · staying put until their in-game invite appears…", "info");
            return;
          }
          const pengajakJauh = numpang.hasAjakan
            ? `Invite from ${numpang.pengajak || "the captain"} received, but their boat isn't in view · `
            : "";
          const res = sailToPickup(`${pengajakJauh}Ride along: meeting at the pickup point (north edge of the bay) so the captain can see your boat.`);
          if (res === "sailing") return;
          if (res === "arrived") {
            updateStatusMsg(
              numpang.hasAjakan ? "Waiting for the captain's boat" : "Waiting for an invite at the pickup point",
              numpang.hasAjakan
                ? `${numpang.pengajak || "The captain"} isn't in view yet · the invite is accepted automatically once their boat is close.`
                : "Ride along: waiting for the captain to pick you up and invite you. No casting from your own boat.",
              "wait"
            );
            return;
          }
          updateStatusMsg(
            "Waiting for a boat invite",
            "Ride along: ask a friend to invite you aboard. No casting from your own boat.",
            "wait"
          );
          return;
        }
      }

      // 4c. Cek stok umpan aktif sebelum berlayar: kalau sudah ada umpan (> 0), jangan beli lagi!
      const stokUmpan = readUmpanStok();
      // Teks "habis. Beli dulu" hanya dicari bila chip umpan tidak ada: innerText memaksa layout,
      // jadi jangan dibaca tiap tick 40ms.
      const isUmpanHabis = stokUmpan === 0 || (stokUmpan < 0 && isUmpanHabisNoticeVisible());

      if (isUmpanHabis) {
        // Jika umpan terakhir baru saja dilempar (<3 detik), tunggu fase berpindah ke 'tunggu' dulu
        // supaya ikan terakhir tetap diselesaikan sampai selesai (sentak -> gulung -> jual/simpan) baru berhenti.
        if (castScheduler.lastCastAt() > 0 && performance.now() - castScheduler.lastCastAt() < 3000) {
          stopAutopilot();
          updateStatusMsg("Last Umpan", "Waiting for the last cast to land…", "info");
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
              title: "Out of fish Umpan",
              // ui-text-allow: game item names
              detail: "Ikan Kecil Hidup can't be bought in the shop. Choose Cacing, Udang or Cumi in Just go, or use the Bait farm template.",
              tone: "warn",
              state: "stopped"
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
          title: "Out of Umpan",
          detail: `No ${umpanShortName(selectedBait)} left. Turn on Auto Umpan or buy more in the shop.`,
          tone: "warn",
          state: "stopped"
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
            updateStatusMsg("Switching Umpan…", `Equipping ${umpanShortName(desiredBait)} (${desiredStok})…`, "ok");
            scheduleSwitchOwnedBait(desiredBait);
          } else if (mancingConfig.autoUmpan && desiredBait !== "umpan-ikan") {
            updateStatusMsg("Buying Umpan…", `Buying ${umpanShortName(desiredBait)}…`, "ok");
            scheduleAutoBuyUmpan(desiredBait);
          } else {
            toggleAutoMancing(false, {
              title: `Out of ${umpanShortName(desiredBait)}`,
              detail: desiredBait === "umpan-ikan"
                ? IKAN_KECIL_NOT_SOLD
                : `Turn on Auto Umpan or buy ${umpanShortName(desiredBait)} in the shop.`,
              tone: "warn",
              state: "stopped"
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
              updateStatusMsg("Bait farm · Aggressive", `Equipping Cacing Laut (${cacingStok}) to farm fish Umpan…`, "ok");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("Bait farm · Aggressive", "Buying Cacing Laut to farm fish Umpan…", "ok");
              scheduleAutoBuyUmpan("umpan-cacing");
            } else {
              toggleAutoMancing(false, {
                title: "Out of Cacing",
                detail: "Bait farm · Aggressive uses Cacing Laut. Turn on Auto Umpan or buy Cacing in the shop.",
                tone: "warn",
                state: "stopped"
              });
            }
            return;
          }
        } else {
          if (equippedNow !== "umpan-ikan" && equippedNow !== "umpan-cacing") {
            stopAutopilot();
            if (umpanIkanStok >= batchTarget || (cacingStok <= 0 && umpanIkanStok > 0)) {
              updateStatusMsg("Bait farm", `Equipping your ${umpanIkanStok} fish Umpan…`, "ok");
              scheduleSwitchOwnedBait("umpan-ikan");
            } else if (cacingStok > 0) {
              updateStatusMsg("Bait farm", `Equipping Cacing Laut (${cacingStok}) to farm fish Umpan…`, "ok");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("Bait farm", "Buying Cacing Laut to farm fish Umpan…", "ok");
              scheduleAutoBuyUmpan();
            } else {
              toggleAutoMancing(false, {
                title: "Out of Cacing and fish Umpan",
                detail: "Turn on Auto Umpan or buy Cacing Laut in the shop to run Bait farm.",
                tone: "warn",
                state: "stopped"
              });
            }
            return;
          }
          if (equippedNow === "umpan-cacing" && umpanIkanStok >= batchTarget) {
            stopAutopilot();
            updateStatusMsg("Fish Umpan ready", `Collected ${umpanIkanStok} fish Umpan · switching Umpan and sailing to ≥25m…`, "ok");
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

      // 4d-2. Pilot: jemput kru tersemat yang hilang di titik jemput (bila jauh tidak saling terlihat di realtime)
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
                `Moving away from a player · ${apLive.targetSummary}`,
                `${apLive.distM}m to go · nearest boat ${Math.round(nearestPlayerDist)}m away`,
                "info"
              );
            }
            // Watchdog berbasis progres: jangan potong pelayaran jauh jukung (550m @ 5.57 m/s ≈ 100 dtk) di 60 dtk!
            // Hentikan hanya bila tidak maju >=3m selama 25 detik (benar-benar macet) atau melewati batas keras 180 detik.
            const stuckNoProgress = navLastProgressTime > 0 && (nowNav - navLastProgressTime > 25000);
            const hitHardCap = (nowNav - navStartTime > 180000);
            if (stuckNoProgress || hitHardCap) {
              stopAutopilot(`Spot reached: ${formatSonarText(sonar)}`);
            }
            return;
          }

          if (isNavigating) {
            stopAutopilot(
              reachedFiveBars
                ? `Full 5/5 signal: ${formatSonarText(sonar)}`
                : reachedSyntheticDepth
                ? `Target depth reached: ${formatSonarText(sonar)}`
                : `Spot centre reached: ${formatSonarText(sonar)}`
            );
            return;
          }
        } else {
          // Fallback navigasi jika telemetri/titik belum sinkron: hormati toast batas agar tidak menabrak terus
          const boundaryToast = readBoundaryToastState();
          if (boundaryToast === "north_ship_limit") {
            stopAutopilot(`Reached your boat's offshore limit (${formatSonarText(sonar)})`);
          } else if (boundaryToast === "area_limit") {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(-0.25, 0.9 * steer.navTurnSign);
            updateStatusMsg("Turning back from the boundary", "Moving away from the edge of the fishing area…", "warn");
            return;
          } else if (!inDepthRange && sonar.depth < target.minDepth) {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(0.65, 0);
            updateStatusMsg("Heading to deep water", `Depth ${sonar.depth}m → target ≥${target.minDepth}m`, "info");
            return;
          } else if (isNavigating) {
            stopAutopilot(`Reached ${sonar.depth}m (${crowdLabel(sonar.crowd)})`);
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
            `Recovering ${btnName}…`,
            "Clearing a stuck cast animation without reloading…",
            "info"
          );
          return;
        }
        if (disabledMs >= 15000) {
          updateStatusMsg(
            `${btnName} button stuck`,
            `The game's ${btnName} button has been locked for over 15s. Reload the page (F5) to recover.`,
            "warn"
          );
          return;
        }
      } else {
        castButtonDisabledSince = 0;
      }

      updateStatusMsg(
        useLemparForTernak
          ? "Lempar with Cacing (small fish)…"
          : useLemparForJustGo
          ? `Lempar (${umpanShortName(getActiveSelectedBait())})…`
          : "Celup…",
        useLemparForTernak
          ? "Catching small fish to make fish Umpan (2.3×)…"
          : useLemparForJustGo
          ? "Just go · casting with a natural delay…"
          : "Lowering the hook with a natural delay…",
        "info"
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
          ? `Float in the water · waiting ${formatWaitMmSs(elapsedWaitMs)}`
          : "Float in the water · ready to set the hook";
      updateStatusMsg("Waiting for a bite", waitDetail, "wait");
      return;
    }

    // 6. Fase Lempar (Animasi kail terbang ke air) & fallback fase tak dikenal
    if (fase === "lempar") {
      const nowLempar = performance.now();
      if (!lemparPhaseSince) lemparPhaseSince = nowLempar;
      if (nowLempar - lemparPhaseSince >= 5000 && nowLempar - lastCastRecoveryAttempt >= 4000) {
        lastCastRecoveryAttempt = nowLempar;
        window.dispatchEvent(new CustomEvent("ks_mancing_recover_cast"));
        updateStatusMsg("Recovering the cast…", "The cast animation has been stuck for over 5s · clearing it…", "info");
      } else {
        updateStatusMsg("Casting…", "Waiting for the float to land…", "info");
      }
      return;
    }

    updateStatusMsg(`Waiting for the game (${fase})`, "Mancing isn't ready to cast yet.", "wait");
  }
}
