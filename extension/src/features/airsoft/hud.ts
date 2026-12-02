// KampungSebelah - Radar & Sniper Airsoft HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import {
  AIRSOFT_RULES,
  TEAM_NAMES,
  computeRelativeDirection,
  formatSisa,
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

export const AIRSOFT_HUD_ID = "ks-airsoft-hud";
const HUD_POS_STORAGE_KEY = "ks_hud_pos_airsoft";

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
  hud.setAttribute?.("aria-labelledby", "ks-airsoft-hud-title");
  hud.setAttribute?.("role", "region");
  hud.style.cssText =
    "position:fixed;--hud-top:min(90px, 18dvh);top:var(--hud-top);right:var(--hud-gutter, 18px);width:300px;z-index:999998;display:none;";

  // Klik di HUD tidak boleh ikut menembak / mengunci pointer di kanvas game.
  for (const ev of ["pointerdown", "mousedown", "click", "touchstart"] as const) {
    hud.addEventListener(ev, (e) => e.stopPropagation());
  }

  hud.innerHTML = `
    <header id="ks-as-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-airsoft-hud-title" class="ks-hud__title">Radar Airsoft</h2>
      </div>
      <div class="ks-hud__tools">
        <button id="ks-as-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-as-body" aria-expanded="true"></button>
        <button id="ks-as-close" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
      </div>
    </header>
    <div id="ks-as-body" class="ks-hud__body">
      <div id="ks-as-tiket" style="font-weight:bold;color:#facc15;margin-bottom:4px;">🎟 Tiket: -</div>
      <div id="ks-as-ruang" style="color:var(--hud-muted);margin-bottom:6px;">-</div>
      <div id="ks-as-laga" style="font-size:12px;background:var(--hud-surface);padding:5px 7px;border-radius:5px;margin-bottom:6px;line-height:1.45;" role="status">-</div>
      <div style="border-top:1px solid var(--hud-control);padding-top:6px;margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span style="font-weight:bold;color:#4ade80;font-size:12px;">🎯 Radar & Sniper 3D</span>
          <span id="ks-as-3d-status" style="font-size:12px;color:var(--hud-muted);">Menunggu arena...</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 6px;font-size:12px;color:var(--hud-muted);margin-bottom:5px;">
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-esp2d" style="margin:0;"> ESP 2D</label>
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-chams3d" style="margin:0;"> Chams 3D</label>
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoaim" style="margin:0;"> Auto-Bidik</label>
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoshoot" style="margin:0;"> Auto-Tembak</label>
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoreload" style="margin:0;"> Auto-Reload</label>
          <label style="display:flex;gap:4px;align-items:center;">Target:
            <select id="ks-as-zona">
              <option value="dada">Dada</option>
              <option value="kepala">Kepala</option>
            </select>
          </label>
        </div>
        <div id="ks-as-radar-list" style="max-height:115px;overflow-y:auto;background:var(--hud-surface);border-radius:5px;padding:4px 6px;font-size:12px;line-height:1.45;color:var(--hud-muted);">
          Belum ada target terdeteksi.
        </div>
      </div>
      <div id="ks-as-rekap" style="color:var(--hud-muted);font-size:12px;margin-bottom:6px;">-</div>
      <div style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--hud-muted);margin-bottom:6px;">
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-poll" style="margin:0;"> Pantau loket (GET tiap 60 dtk)</label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-start" style="margin:0;"> Ingatkan saat laga akan mulai</label>
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-beep" style="margin:0;"> Bunyi pengingat</label>
        <label style="display:flex;gap:6px;align-items:center;">Ingatkan tiket sisa
          <input type="number" id="ks-as-warn" min="0" max="60" style="width:42px;background:var(--hud-surface);color:var(--hud-text);border:1px solid var(--hud-control);border-radius:4px;padding:1px 3px;"> menit</label>
      </div>
      <div style="display:flex;gap:6px;">
        <button type="button" id="ks-as-refresh" style="flex:1;cursor:pointer;" class="ks-hud__primary">🔄 Cek loket</button>
        <button type="button" id="ks-as-reset" style="cursor:pointer;">Hapus riwayat</button>
      </div>
    </div>
  `;

  document.body.appendChild(hud);
  life.add(() => {
    if (typeof hud.remove === "function") hud.remove();
  });

  const header = (hud.querySelector?.("#ks-as-header") ?? document.getElementById("ks-as-header")) as HTMLElement | null;
  life.add(makeDraggable(hud, { handle: header ?? undefined, storageKey: HUD_POS_STORAGE_KEY, margin: 8 }));

  const q = (id: string): HTMLElement | null =>
    (hud.querySelector?.(`#${id}`) ?? document.getElementById(id)) as HTMLElement | null;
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
  if (resetBtn) resetBtn.onclick = () => handlers.onResetHistory();

  let minimized = false;
  const minBtn = q("ks-as-min");
  const bodyEl = q("ks-as-body");
  if (minBtn) {
    minBtn.onclick = () => {
      minimized = !minimized;
      if (bodyEl) bodyEl.style.display = minimized ? "none" : "";
      minBtn.ariaExpanded = String(!minimized);
    };
  }

  const closeBtn = q("ks-as-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  function renderRadar(snap3d: AirsoftSnapshot3d | null, currentCfg: AirsoftConfig): void {
    if (hud.style.display === "none") return;
    const statusEl = q("ks-as-3d-status");
    const listEl = q("ks-as-radar-list");
    if (!statusEl || !listEl) return;

    if (!snap3d || !snap3d.ready) {
      statusEl.textContent = "Menunggu arena...";
      statusEl.style.color = "#94a3b8";
      listEl.textContent = "Masuk laga atau latihan untuk melihat radar 3D.";
      return;
    }

    statusEl.textContent = snap3d.mode === "latihan"
      ? `Latihan (${snap3d.targets.length} sasaran)`
      : `Laga · ${snap3d.st} (${snap3d.targets.length} lawan)`;
    statusEl.style.color = snap3d.st === "main" ? "#4ade80" : "#facc15";

    if (!snap3d.targets || snap3d.targets.length === 0) {
      listEl.textContent = snap3d.mode === "latihan" ? "Semua sasaran jatuh." : "Belum ada lawan aktif.";
      return;
    }

    const best = selectBestTarget(snap3d.targets, AIRSOFT_RULES.jarakMaks);
    listEl.innerHTML = snap3d.targets.slice(0, 6).map((t) => {
      const dir = computeRelativeDirection(t.relAngle);
      const dist = Math.round(t.dist);
      const losBadge = t.los
        ? '<span style="color:#4ade80;">[LOS]</span>'
        : '<span style="color:#f59e0b;">[HALANG]</span>';
      const jkBadge = t.jongkok ? " [JK]" : "";
      const lockBadge = best && best.id === t.id && currentCfg.autoAim ? ' <span style="color:#f87171;">🎯</span>' : "";
      return `<div>${escapeHtml(t.nama)} · ${dist}m ${escapeHtml(dir)} ${losBadge}${jkBadge}${lockBadge}</div>`;
    }).join("");
  }

  return {
    element: hud,

    setDisplay(shown: boolean): void {
      hud.style.display = shown ? "block" : "none";
    },

    isShown(): boolean {
      return hud.style.display !== "none";
    },

    render(
      loket: unknown,
      loketErr: string | null,
      clockOffset: number,
      snap: AirsoftDomSnapshot | null,
      history: readonly AirsoftMatchEntry[],
      snap3d: AirsoftSnapshot3d | null,
      currentCfg: AirsoftConfig
    ): void {
      if (hud.style.display === "none") return;
      const tiketEl = q("ks-as-tiket");
      const ruangEl = q("ks-as-ruang");
      const lagaEl = q("ks-as-laga");
      const rekapEl = q("ks-as-rekap");

      const sum = summarizeLoket(loket, Date.now(), clockOffset);
      if (tiketEl && ruangEl) {
        if (sum) {
          tiketEl.textContent = !sum.aktif
            ? "🎟 Lapangan sedang ditutup"
            : sum.tiketAktif
              ? `🎟 Tiket aktif, sisa ${formatSisa(sum.tiketSisaMs)}`
              : `🎟 Tidak ada tiket (${sum.hargaKoin} koin / ${sum.menit} menit)`;
          ruangEl.textContent =
            sum.ruangText +
            (sum.papanSaya ? ` · Papan #${sum.papanSaya.rank} (${sum.papanSaya.menang}/${sum.papanSaya.laga} menang)` : "");
        } else {
          tiketEl.textContent = loketErr ? `🎟 Loket: ${loketErr}` : "🎟 Tiket: belum dicek";
          ruangEl.textContent = "-";
        }
      }

      const lines: string[] = [];
      if (snap) {
        lines.push(`Tahap: ${snap.tahap}${snap.st ? ` · ${snap.st}` : ""}${snap.fase ? `/${snap.fase}` : ""}`);
        if (snap.mulaiDetik != null) lines.push(`Laga mulai ${snap.mulaiDetik} dtk lagi`);
        if (snap.skor) {
          const tim = snap.myTeam != null ? TEAM_NAMES[snap.myTeam] : "?";
          lines.push(`Skor Merah ${snap.skor[0]} - ${snap.skor[1]} Biru · Tim: ${tim}`);
        }
        if (snap.waktu) lines.push(`Waktu: ${snap.waktu}`);
        if (snap.peluru) {
          lines.push(
            snap.peluru.mengisi
              ? "Peluru: mengisi…"
              : `Peluru: ${snap.peluru.peluru}/${snap.peluru.magasin}${(snap.peluru.peluru ?? 0) <= 5 ? " ⚠ isi ulang (R)" : ""}`
          );
        }
        if (snap.sinyalMs != null) lines.push(`Sinyal: ${snap.sinyalMs} ms${snap.sinyalMs > 250 ? " (buruk)" : ""}`);
        if (snap.latihan) lines.push(`Latihan: ${snap.latihan}`);
        if (snap.menonton) lines.push(snap.menonton);
      } else {
        lines.push("Buka /airsoft untuk melihat keadaan laga.");
      }
      if (lagaEl) lagaEl.innerHTML = lines.map(escapeHtml).join("<br>");

      const r = summarizeHistory(history);
      const last = history[0];
      if (rekapEl) {
        rekapEl.textContent = r.total
          ? `Riwayat: ${r.menang}M ${r.kalah}K ${r.seri}S (win ${r.winRate}%)` +
            (last ? ` · terakhir ${last.hasil} ${last.sk ? last.sk.join(":") : ""}` : "")
          : "Riwayat: belum ada laga tercatat";
      }
      renderRadar(snap3d, currentCfg);
    },

    renderRadar
  };
}
