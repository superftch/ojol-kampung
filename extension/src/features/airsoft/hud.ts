// KampungSebelah - Radar & Sniper Airsoft HUD (presentasi & adapter DOM)
import { ARMED_CONFIRM_WINDOW_MS, createArmedConfirm } from "../../shared/armed-confirm.ts";
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, minimizeStorageKey, setToneText, switchRow, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { noticeLinkFor, noticeLinkHtml } from "../../shared/workspace/deferred.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatDuration, formatKoin, formatPercent } from "../../shared/format.ts";
import { ACTION, UI_TEXT } from "../../shared/ui-text.ts";
import {
  AIRSOFT_RULES,
  TEAM_NAMES,
  computeRelativeDirection,
  selectBestTarget,
  summarizeHistory,
  summarizeLoket,
  toNum,
  type AimZone,
  type AirsoftConfig,
  type AirsoftDomSnapshot,
  type AirsoftMatchEntry,
  type AirsoftSnapshot3d
} from "./engine.ts";

export interface AirsoftHudHandlers {
  onVisualChange(esp2d: boolean, chams3d: boolean): void;
  onAutoAimChange(enabled: boolean): void;
  onAutoShootChange(enabled: boolean): void;
  onAutoReloadChange(enabled: boolean): void;
  onZonaChange(zona: AimZone): void;
  onPollChange(enabled: boolean): void;
  onNotifyStartChange(enabled: boolean): void;
  onBeepChange(enabled: boolean): void;
  onWarnMinutesChange(minutes: number): void;
  onRefresh(): void;
  /** Identitas riwayat saat ini: jumlah laga + kunci (berubah bila laga baru tercatat). */
  historyIdentity(): { count: number; key: string };
  /** Hapus riwayat; hanya dipanggil setelah armed confirm. */
  onResetHistory(): void;
  onClose(): void;
}

export interface AirsoftHudController {
  readonly element: HTMLDivElement;
  setDisplay(shown: boolean): void;
  isShown(): boolean;
  render(
    loket: unknown,
    loketErr: string | null,
    clockOffset: number,
    snap: AirsoftDomSnapshot | null,
    history: readonly AirsoftMatchEntry[],
    snap3d: AirsoftSnapshot3d | null,
    cfg: AirsoftConfig
  ): void;
  renderRadar(snap3d: AirsoftSnapshot3d | null, cfg: AirsoftConfig): void;
}

/** Id state game (data-tahap/data-st/data-fase) → label tampilan; id tak dikenal ditampilkan apa adanya. */
const STAGE_LABELS: Readonly<Record<string, string>> = {
  loket: "Loket",
  laga: "match",
  latihan: "practice",
  tunggu: "waiting",
  main: "in play",
  siap: "ready",
  akhir: "ended"
};
const stageLabel = (id: string | null | undefined): string => (id ? STAGE_LABELS[id] ?? id : "");

/** Nilai `hasil` riwayat (enum tersimpan) → label tampilan. */
const OUTCOME_LABELS: Readonly<Record<string, string>> = { menang: "win", kalah: "loss", seri: "draw" };

/** Teks HUD Airsoft (English, docs/CONTENT-GUIDELINES.md). */
export const AIRSOFT_TEXT = {
  title: "Airsoft",
  unavailable: "Open Airsoft in the game to use this activity. Its controls stay here while Auto-aim is on.",
  radarTitle: "3D radar & aim",
  waitingArena: "Waiting for the arena…",
  joinToSeeRadar: "Join a match or practice to see the 3D radar.",
  noTargetsYet: "No targets detected yet.",
  allTargetsDown: "All targets down.",
  noActiveEnemies: "No active enemies yet.",
  practiceStatus: (targets: number): string => `Practice (${targets} ${targets === 1 ? "target" : "targets"})`,
  matchStatus: (st: string, enemies: number): string => `Match · ${stageLabel(st)} (${enemies} ${enemies === 1 ? "enemy" : "enemies"})`,
  autoAim: "Auto-aim",
  autoShoot: "Auto-shoot",
  autoReload: "Auto-reload",
  aimZone: "Target",
  zoneChest: "Chest",
  zoneHead: "Head",
  pollLoket: "Check Loket every 60s",
  notifyStart: "Alert when a match is about to start",
  beep: "Alert sound",
  alertsTitle: "Alerts",
  warnTicket: "Ticket alert (min left)",
  refresh: ACTION.refresh,
  refreshHint: "Re-read Loket and ticket status",
  deleteHistory: "Delete history",
  deleteHistoryHint: "Deletes Airsoft match history in this browser. Can't be undone.",
  confirmDeleteHistory: (count: number): string => `Confirm: delete ${count} ${count === 1 ? "match" : "matches"}`,
  ticketUnknown: "Ticket: –",
  ticketNotChecked: "Ticket: not checked yet",
  fieldClosed: "Field is closed",
  ticketActive: (leftMs: number): string => `Ticket active · ${formatDuration(leftMs)} left`,
  noTicket: (priceKoin: number, minutes: number): string => `No ticket (${formatKoin(priceKoin)} / ${minutes} min)`,
  ticketError: (message: string): string => message,
  leaderboard: (rank: number, won: number, played: number): string => ` · Leaderboard #${rank} (${won}/${played} won)`,
  stage: (tahap: string, st: string | null, fase: string | null): string =>
    `Stage: ${stageLabel(tahap)}${st ? ` · ${stageLabel(st)}` : ""}${fase ? `/${stageLabel(fase)}` : ""}`,
  startsIn: (seconds: number): string => `Match starts in ${formatDuration(seconds * 1000)}`,
  score: (red: number, blue: number, team: string): string => `Score: Red ${red} - ${blue} Blue · Team: ${team}`,
  time: (text: string): string => `Time: ${text}`,
  ammoReloading: "Ammo: reloading…",
  ammo: (left: number | null, mag: number, low: boolean): string => `Ammo: ${left ?? "–"}/${mag}${low ? " · Reload (R)" : ""}`,
  ping: (ms: number): string => `Ping: ${ms} ms${ms > 250 ? " (poor)" : ""}`,
  practice: (text: string): string => `Practice: ${text}`,
  openAirsoft: "Open Airsoft to see the match state.",
  historyEmpty: "History: no matches recorded yet",
  history: (won: number, lost: number, drawn: number, winRate: number): string =>
    `History: ${won}W ${lost}L ${drawn}D (${formatPercent(winRate)} win rate)`,
  lastMatch: (outcome: string, score: string): string => ` · last: ${OUTCOME_LABELS[outcome] ?? outcome}${score ? ` ${score}` : ""}`,
  matchStartingAlert: "Airsoft match starting soon",
  ticketExpiringAlert: (minutes: number): string => `Airsoft ticket: ${minutes} min left`,
  loketLoadFailed: "Couldn't load Loket. Try Refresh.",
  loketServerError: (message: string): string => `Loket: ${message}`,
  lockedTarget: "[locked]"
} as const;

export interface ArmedDeleteOptions {
  now(): number;
  schedule(fn: () => void, ms: number): void;
  /** Identitas riwayat saat ditekan; jumlah 0 = tidak ada yang dihapus. */
  current(): { count: number; key: string };
  onConfirm(): void;
}

/** Bagian tombol yang dipakai armed delete (memudahkan uji dengan tombol tiruan). */
export type ArmedDeleteButton = Pick<HTMLElement, "textContent" | "title" | "dataset" | "onclick">;

/**
 * Tombol "Delete history" dengan armed confirm (docs/UX-GUIDELINES.md §4.3): tekan pertama
 * menampilkan konsekuensi ("Confirm: delete N matches"), tekan kedua (≥ jeda minimum, sebelum
 * kedaluwarsa) menghapus. Kunci memuat jumlah + laga terbaru, jadi laga baru yang tercatat di
 * antara dua tekan memaksa konfirmasi ulang. Tombol asli = Enter/Space tetap berfungsi.
 */
export function bindArmedDelete(button: ArmedDeleteButton, opts: ArmedDeleteOptions): void {
  const confirm = createArmedConfirm(opts.now);
  let busy = false;
  const idle = (): void => {
    button.textContent = AIRSOFT_TEXT.deleteHistory;
    button.title = AIRSOFT_TEXT.deleteHistoryHint;
    button.dataset.armed = "false";
  };
  idle();
  button.onclick = () => {
    if (busy) return;
    const cur = opts.current();
    if (cur.count <= 0) {
      confirm.disarm();
      idle();
      return;
    }
    const key = `history:${cur.key}`;
    const result = confirm.press(key);
    if (result === "ignored") return;
    if (result === "confirmed") {
      busy = true;
      try {
        opts.onConfirm();
      } finally {
        busy = false;
        idle();
      }
      return;
    }
    button.textContent = AIRSOFT_TEXT.confirmDeleteHistory(cur.count);
    button.title = UI_TEXT.confirmHint;
    button.dataset.armed = "true";
    opts.schedule(() => { if (confirm.armedKey() !== key) idle(); }, ARMED_CONFIRM_WINDOW_MS + 50);
  };
}

/** Tone baris tiket (ikon + warna dari tone, bukan dari teks). */
function ticketTone(sum: { aktif: boolean; tiketAktif: boolean } | null, err: string | null): Tone | undefined {
  if (!sum) return err ? "fail" : undefined;
  if (!sum.aktif) return "warn";
  return sum.tiketAktif ? "ok" : "warn";
}

export const AIRSOFT_HUD_ID = "ks-airsoft-hud";
export const HUD_POS_STORAGE_KEY = "ks_hud_pos_airsoft";

/** Isi kontrol Airsoft (panel lama dan workspace). Di workspace daftar radar tidak menggulir sendiri (L-01). */
function airsoftBodyHtml(listScroll: boolean): string {
  return `
      <div id="ks-as-tiket">${AIRSOFT_TEXT.ticketUnknown}</div>
      <div id="ks-as-ruang" class="ks-hud__tone-muted">–</div>
      <div id="ks-as-laga" class="ks-hud__panel" role="status">–</div>
      <div class="ks-as-radar">
        <div class="ks-hud__row ks-as-radar__head">
          <span class="ks-as-radar__title kp-with-icon">${icon("radar", { size: "sm" })}${escapeHtml(AIRSOFT_TEXT.radarTitle)}</span>
          <span id="ks-as-3d-status" data-tone="muted">${AIRSOFT_TEXT.waitingArena}</span>
        </div>
        <div class="ks-as-opts kp-group">
          ${switchRow("ks-as-esp2d", "ESP 2D", false)}
          ${switchRow("ks-as-chams3d", "Chams 3D", false)}
          ${switchRow("ks-as-autoaim", AIRSOFT_TEXT.autoAim, false)}
          ${switchRow("ks-as-autoshoot", AIRSOFT_TEXT.autoShoot, false)}
          ${switchRow("ks-as-autoreload", AIRSOFT_TEXT.autoReload, false)}
          <label class="kp-row"><span class="kp-row__text"><span class="kp-t-label">${AIRSOFT_TEXT.aimZone}</span></span>
            <select id="ks-as-zona">
              <option value="dada">${AIRSOFT_TEXT.zoneChest}</option>
              <option value="kepala">${AIRSOFT_TEXT.zoneHead}</option>
            </select>
          </label>
        </div>
        <div id="ks-as-radar-list" class="ks-hud__panel${listScroll ? " ks-hud__scroll" : ""} ks-hud__tone-muted">
          ${AIRSOFT_TEXT.noTargetsYet}
        </div>
      </div>
      <div id="ks-as-rekap" class="ks-hud__tone-muted">–</div>
      <section class="ks-as-alerts kp-group" aria-labelledby="ks-as-alerts-title">
        <h4 id="ks-as-alerts-title" class="kp-t-section kp-group__title">${AIRSOFT_TEXT.alertsTitle}</h4>
        ${switchRow("ks-as-poll", AIRSOFT_TEXT.pollLoket, false)}
        ${switchRow("ks-as-start", AIRSOFT_TEXT.notifyStart, false)}
        ${switchRow("ks-as-beep", AIRSOFT_TEXT.beep, false)}
        <label class="kp-row"><span class="kp-row__text"><span class="kp-t-label">${AIRSOFT_TEXT.warnTicket}</span></span>
          <input type="number" id="ks-as-warn" class="ks-hud__num" min="0" max="60"></label>
      </section>
      <div class="ks-as-actions">
        <button type="button" id="ks-as-refresh" class="kp-btn kp-with-icon" title="${AIRSOFT_TEXT.refreshHint}">${icon("refresh", { size: "sm" })}<span>${AIRSOFT_TEXT.refresh}</span></button>
        <button type="button" id="ks-as-reset" class="kp-btn--danger" data-armed="false" title="${AIRSOFT_TEXT.deleteHistoryHint}">${AIRSOFT_TEXT.deleteHistory}</button>
      </div>
    `;
}

export function createAirsoftHud(
  cfg: AirsoftConfig,
  handlers: AirsoftHudHandlers,
  life: Lifecycle
): AirsoftHudController | null {
  if (!document.body) return null;
  const existing = document.getElementById(AIRSOFT_HUD_ID);
  if (existing) return null;

  const hud = document.createElement("div");
  hud.id = AIRSOFT_HUD_ID;
  hud.className = "ks-hud";
  hud.dataset.activity = "airsoft";
  hud.setAttribute?.("aria-labelledby", "ks-airsoft-hud-title");
  hud.setAttribute?.("role", "region");
  // Tata letak awal saja (posisi/lebar/tampil); warna & spasi di public/hud.css.
  hud.style.position = "fixed";
  hud.style.top = "var(--hud-top, 76px)";
  hud.style.right = "var(--hud-gutter, 16px)";
  hud.style.width = "300px";
  hud.style.display = "none";

  // Klik di HUD tidak boleh ikut menembak / mengunci pointer di kanvas game.
  for (const ev of ["pointerdown", "mousedown", "click", "touchstart"] as const) {
    hud.addEventListener(ev, (e) => e.stopPropagation());
  }

  hud.innerHTML = `
    <header id="ks-as-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-airsoft-hud-title" class="ks-hud__title kp-with-icon">${icon("airsoft", { size: "lg" })}${AIRSOFT_TEXT.title}</h2>
      </div>
      <div class="ks-hud__tools">
        <button id="ks-as-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-as-body" aria-expanded="true"></button>
        <button id="ks-as-close" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.hidePanel}" title="${UI_TEXT.hidePanel}">${icon("close")}</button>
      </div>
    </header>
    <div id="ks-as-body" class="ks-hud__body">${airsoftBodyHtml(true)}
    </div>
  `;

  document.body.appendChild(hud);
  life.add(() => {
    if (typeof hud.remove === "function") hud.remove();
  });

  const header = (hud.querySelector?.("#ks-as-header") ?? document.getElementById("ks-as-header")) as HTMLElement | null;
  life.add(makeDraggable(hud, { handle: header ?? undefined, storageKey: HUD_POS_STORAGE_KEY, margin: 8, dock: { order: 5 } }));

  const q = (id: string): HTMLElement | null =>
    (hud.querySelector?.(`#${id}`) ?? document.getElementById(id)) as HTMLElement | null;
  const controls = bindControls(q, cfg, handlers, life, () => hud.style.display !== "none");
  bindMinimize({ button: q("ks-as-min"), body: q("ks-as-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY) });
  const closeBtn = q("ks-as-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  return {
    element: hud,
    setDisplay(shown: boolean): void {
      hud.style.display = shown ? "block" : "none";
      refreshDock();
    },
    isShown(): boolean {
      return hud.style.display !== "none";
    },
    render: controls.render,
    renderRadar: controls.renderRadar
  };
}

/** Kontrol yang dirender ulang oleh mesin (panel lama dan tampilan workspace). */
export interface AirsoftControls {
  render: AirsoftHudController["render"];
  renderRadar: AirsoftHudController["renderRadar"];
}

/**
 * Ikat kontrol Airsoft di dalam akar presentasi (`q` mencari per id). `isShown` = presentasi terlihat; render
 * dilewati bila tidak. Timer armed delete didaftarkan ke `life` presentasi.
 */
function bindControls(
  q: (id: string) => HTMLElement | null,
  cfg: AirsoftConfig,
  handlers: AirsoftHudHandlers,
  life: Lifecycle,
  isShown: () => boolean
): AirsoftControls {
  const qInput = (id: string): HTMLInputElement | null => q(id) as HTMLInputElement | null;
  const qSelect = (id: string): HTMLSelectElement | null => q(id) as HTMLSelectElement | null;

  const pollEl = qInput("ks-as-poll");
  const startEl = qInput("ks-as-start");
  const beepEl = qInput("ks-as-beep");
  const warnEl = qInput("ks-as-warn");
  const espEl = qInput("ks-as-esp2d");
  const chamsEl = qInput("ks-as-chams3d");
  const aimEl = qInput("ks-as-autoaim");
  const shootEl = qInput("ks-as-autoshoot");
  const reloadEl = qInput("ks-as-autoreload");
  const zonaEl = qSelect("ks-as-zona");

  if (pollEl) pollEl.checked = cfg.pollLoket;
  if (startEl) startEl.checked = cfg.notifyStart;
  if (beepEl) beepEl.checked = cfg.beep;
  if (warnEl) warnEl.value = String(cfg.warnMinutes);
  if (espEl) espEl.checked = cfg.esp2d;
  if (chamsEl) chamsEl.checked = cfg.chams3d;
  if (aimEl) aimEl.checked = cfg.autoAim;
  if (shootEl) shootEl.checked = cfg.autoShoot;
  if (reloadEl) reloadEl.checked = cfg.autoReload;
  if (zonaEl) zonaEl.value = cfg.aimZona;

  if (espEl) espEl.onchange = () => handlers.onVisualChange(Boolean(espEl.checked), Boolean(chamsEl?.checked));
  if (chamsEl) chamsEl.onchange = () => handlers.onVisualChange(Boolean(espEl?.checked), Boolean(chamsEl.checked));
  if (aimEl) aimEl.onchange = () => handlers.onAutoAimChange(Boolean(aimEl.checked));
  if (shootEl) shootEl.onchange = () => handlers.onAutoShootChange(Boolean(shootEl.checked));
  if (reloadEl) reloadEl.onchange = () => handlers.onAutoReloadChange(Boolean(reloadEl.checked));
  if (zonaEl) zonaEl.onchange = () => handlers.onZonaChange(zonaEl.value === "kepala" ? "kepala" : "dada");
  if (pollEl) pollEl.onchange = () => handlers.onPollChange(Boolean(pollEl.checked));
  if (startEl) startEl.onchange = () => handlers.onNotifyStartChange(Boolean(startEl.checked));
  if (beepEl) beepEl.onchange = () => handlers.onBeepChange(Boolean(beepEl.checked));
  if (warnEl) {
    warnEl.onchange = () => {
      const minutes = Math.max(0, Math.min(60, Math.round(toNum(warnEl.value, 5))));
      warnEl.value = String(minutes);
      handlers.onWarnMinutesChange(minutes);
    };
  }

  const refreshBtn = q("ks-as-refresh");
  if (refreshBtn) refreshBtn.onclick = () => handlers.onRefresh();

  const resetBtn = q("ks-as-reset");
  if (resetBtn) {
    bindArmedDelete(resetBtn, {
      now: Date.now,
      schedule: (fn, ms) => { life.timeout(fn, ms); },
      current: () => handlers.historyIdentity(),
      onConfirm: () => handlers.onResetHistory()
    });
  }


  // Daftar radar ditulis hanya bila isinya berubah (snapshot per frame game).
  let lastRadarHtml: string | null = null;
  function setRadarList(listEl: HTMLElement, text: string | null, html: string | null): void {
    const key = text !== null ? `t:${text}` : `h:${html ?? ""}`;
    if (key === lastRadarHtml) return;
    lastRadarHtml = key;
    if (text !== null) listEl.textContent = text;
    else listEl.innerHTML = html ?? "";
  }

  function renderRadar(snap3d: AirsoftSnapshot3d | null, currentCfg: AirsoftConfig): void {
    if (!isShown()) return;
    const statusEl = q("ks-as-3d-status");
    const listEl = q("ks-as-radar-list");
    if (!statusEl || !listEl) return;

    if (!snap3d || !snap3d.ready) {
      statusEl.textContent = AIRSOFT_TEXT.waitingArena;
      statusEl.dataset.tone = "muted";
      setRadarList(listEl, AIRSOFT_TEXT.joinToSeeRadar, null);
      return;
    }

    statusEl.textContent = snap3d.mode === "latihan"
      ? AIRSOFT_TEXT.practiceStatus(snap3d.targets.length)
      : AIRSOFT_TEXT.matchStatus(snap3d.st, snap3d.targets.length);
    statusEl.dataset.tone = snap3d.st === "main" ? "ok" : "warn";

    if (!snap3d.targets || snap3d.targets.length === 0) {
      setRadarList(listEl, snap3d.mode === "latihan" ? AIRSOFT_TEXT.allTargetsDown : AIRSOFT_TEXT.noActiveEnemies, null);
      return;
    }

    const best = selectBestTarget(snap3d.targets, AIRSOFT_RULES.jarakMaks);
    setRadarList(listEl, null, snap3d.targets.slice(0, 6).map((t) => {
      const dir = computeRelativeDirection(t.relAngle);
      const dist = Math.round(t.dist);
      const losBadge = t.los
        ? '<span class="ks-hud__tone-ok">[LOS]</span>'
        : '<span class="ks-hud__tone-warn">[blocked]</span>';
      const jkBadge = t.jongkok ? " [crouching]" : "";
      const lockBadge = best && best.id === t.id && currentCfg.autoAim ? ` <span class="ks-hud__tone-danger">${AIRSOFT_TEXT.lockedTarget}</span>` : "";
      return `<div>${escapeHtml(t.nama)} · ${dist}m ${escapeHtml(dir)} ${losBadge}${jkBadge}${lockBadge}</div>`;
    }).join(""));
  }

  return {
    render(
      loket: unknown,
      loketErr: string | null,
      clockOffset: number,
      snap: AirsoftDomSnapshot | null,
      history: readonly AirsoftMatchEntry[],
      snap3d: AirsoftSnapshot3d | null,
      currentCfg: AirsoftConfig
    ): void {
      if (!isShown()) return;
      const tiketEl = q("ks-as-tiket");
      const ruangEl = q("ks-as-ruang");
      const lagaEl = q("ks-as-laga");
      const rekapEl = q("ks-as-rekap");

      const sum = summarizeLoket(loket, Date.now(), clockOffset);
      if (tiketEl && ruangEl) {
        if (sum) {
          // hargaKoin sudah koin (summarizeLoket membagi harga.tiketMilli ÷1000).
          setToneText(tiketEl, !sum.aktif
            ? AIRSOFT_TEXT.fieldClosed
            : sum.tiketAktif
              ? AIRSOFT_TEXT.ticketActive(sum.tiketSisaMs)
              : AIRSOFT_TEXT.noTicket(sum.hargaKoin, sum.menit), ticketTone(sum, loketErr));
          ruangEl.textContent =
            sum.ruangText +
            (sum.papanSaya ? AIRSOFT_TEXT.leaderboard(sum.papanSaya.rank, sum.papanSaya.menang, sum.papanSaya.laga) : "");
        } else {
          setToneText(tiketEl, loketErr ? AIRSOFT_TEXT.ticketError(loketErr) : AIRSOFT_TEXT.ticketNotChecked, ticketTone(null, loketErr));
          ruangEl.textContent = "–";
        }
      }

      const lines: string[] = [];
      if (snap) {
        lines.push(AIRSOFT_TEXT.stage(snap.tahap, snap.st, snap.fase));
        if (snap.mulaiDetik != null) lines.push(AIRSOFT_TEXT.startsIn(snap.mulaiDetik));
        if (snap.skor) {
          const tim = snap.myTeam != null ? TEAM_NAMES[snap.myTeam] : "?";
          lines.push(AIRSOFT_TEXT.score(snap.skor[0], snap.skor[1], tim));
        }
        // waktu, latihan, menonton = teks game dari DOM (ditampilkan apa adanya).
        if (snap.waktu) lines.push(AIRSOFT_TEXT.time(snap.waktu));
        if (snap.peluru) {
          lines.push(
            snap.peluru.mengisi
              ? AIRSOFT_TEXT.ammoReloading
              : AIRSOFT_TEXT.ammo(snap.peluru.peluru, snap.peluru.magasin, (snap.peluru.peluru ?? 0) <= 5)
          );
        }
        if (snap.sinyalMs != null) lines.push(AIRSOFT_TEXT.ping(snap.sinyalMs));
        if (snap.latihan) lines.push(AIRSOFT_TEXT.practice(snap.latihan));
        if (snap.menonton) lines.push(snap.menonton);
      } else {
        lines.push(AIRSOFT_TEXT.openAirsoft);
      }
      if (lagaEl) lagaEl.innerHTML = lines.map(escapeHtml).join("<br>");

      const r = summarizeHistory(history);
      const last = history[0];
      if (rekapEl) {
        rekapEl.textContent = r.total
          ? AIRSOFT_TEXT.history(r.menang, r.kalah, r.seri, r.winRate) +
            (last ? AIRSOFT_TEXT.lastMatch(last.hasil, last.sk ? last.sk.join(":") : "") : "")
          : AIRSOFT_TEXT.historyEmpty;
      }
      // Tidak ada riwayat = tidak ada yang bisa dihapus.
      if (resetBtn && "disabled" in resetBtn) (resetBtn as HTMLButtonElement).disabled = history.length === 0;
      renderRadar(snap3d, currentCfg);
    },

    renderRadar
  };
}

/** Presentasi workspace Airsoft (R6.2C). `setControls(false)` = pemberitahuan di luar /airsoft (kontrol disembunyikan). */
export interface AirsoftWorkspaceView extends AirsoftControls {
  setControls(show: boolean): void;
}

/** R7B: tautan "Go to Airsoft page" (navigasi biasa) di pemberitahuan di luar rute; sama dengan aktivitas lain. */
function airsoftGoToHtml(): string {
  const link = typeof location !== "undefined" ? noticeLinkFor("airsoft", location.origin, location.pathname) : null;
  return link ? `<div class="ks-hud__inline ks-ws-notice-actions">${noticeLinkHtml("airsoft", link)}</div>` : "";
}

export function mountAirsoftWorkspaceView(
  container: HTMLElement,
  cfg: AirsoftConfig,
  handlers: AirsoftHudHandlers,
  life: Lifecycle
): AirsoftWorkspaceView {
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="airsoft" id="ks-airsoft-view">
        <div class="ks-hud__row">
          <h3 id="ks-airsoft-hud-title" class="ks-hud__title kp-with-icon">${icon("airsoft", { size: "lg" })}${AIRSOFT_TEXT.title}</h3>
        </div>
        <div id="ks-airsoft-unavailable" class="ks-hud__stack" hidden><div class="ks-hud__status" role="status">${escapeHtml(AIRSOFT_TEXT.unavailable)}</div><div id="ks-airsoft-goto">${airsoftGoToHtml()}</div></div>
        <div id="ks-as-body">${airsoftBodyHtml(false)}
        </div>
      </div>`;
  life.add(() => { container.innerHTML = ""; });
  const q = (id: string): HTMLElement | null => container.querySelector<HTMLElement>(`#${id}`);
  const notice = q("ks-airsoft-unavailable");
  const body = q("ks-as-body");
  const goTo = q("ks-airsoft-goto");
  let shown = true;
  const controls = bindControls(q, cfg, handlers, life, () => shown);
  return {
    ...controls,
    setControls(show) {
      shown = show;
      // Tautan dihitung ulang saat pemberitahuan tampil: rute bisa berubah (SPA) setelah tampilan dipasang.
      if (!show && goTo) goTo.innerHTML = airsoftGoToHtml();
      if (notice && notice.hidden !== show) notice.hidden = show;
      if (body && body.hidden === show) body.hidden = !show;
    }
  };
}
