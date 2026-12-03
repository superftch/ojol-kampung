// KampungSebelah - TPU Radar: HUD (presentasi & adapter DOM). Struktur dibuat sekali; pembaruan
// memakai textContent/dataset. Log memuat teks dari halaman: di-escape sebelum masuk innerHTML.
import { makeDraggable } from "../../shared/draggable.ts";
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { BENDA_TPU, type BendaTpu, type JamAngker, type TpuStatus } from "./engine.ts";

export const TPU_HUD_ID = "ks-tpu-hud-panel";
const HUD_POS_STORAGE_KEY = "ks_tpu_hud_pos";

export type TpuMode = "kilat" | "jalan";

export interface TpuHudHandlers {
  onToggleAuto(): void;
  onToggleMode(): void;
  /** Sinkron ulang checklist dari game (tidak pernah mengosongkan checklist sesi). */
  onRefresh(): void;
  onToggleGaris(): void;
}

/** Benda yang dipilih game untuk tombol Geledah (state `N`), dengan jarak ke kotaknya. */
export interface TpuTerdekat { benda: BendaTpu; dist: number; sudah: boolean }

export interface TpuHudView {
  /** null = state game tidak terbaca (HUD tidak menebak). */
  jam: JamAngker | null;
  /** Status cari dari state game (jeda, jam angker, dst.), atau null bila tidak terbaca. */
  status: TpuStatus | null;
  /** Alasan state game tidak terbaca, ditampilkan di baris status. */
  alasan: string | null;
  sisaCount: number | null;
  autoGeledah: boolean;
  mode: TpuMode;
  terdekat: TpuTerdekat | null;
  sudah: ReadonlySet<string>;
  currentTargetId: string | null;
  garis: boolean;
}

export interface TpuHud {
  readonly root: HTMLElement;
  setVisible(visible: boolean): void;
  render(view: TpuHudView): void;
  renderLogs(logs: readonly string[]): void;
}

/** HTML daftar log (di-escape). */
export function logsHtml(logs: readonly string[]): string {
  return logs.length === 0 ? "<span>Belum ada aktivitas</span>" : logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
}

function hudMarkup(): string {
  return `
      <header id="ks-tpu-drag-handle" class="ks-hud__header">
        <div class="ks-hud__heading">
          <h2 id="ks-tpu-title" class="ks-hud__title">Radar TPU</h2>
          <span id="ks-tpu-jam-badge" class="ks-hud__badge">Menunggu jam server</span>
        </div>
        <button id="ks-tpu-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-tpu-body" aria-expanded="true"></button>
      </header>
      <div id="ks-tpu-body" class="ks-hud__body ks-hud__stack">
        <div class="ks-hud__stats">
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">Jam server</span>
            <span id="ks-tpu-waktu-server" class="ks-hud__stat-value">--:-- WIB</span>
          </div>
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">Sisa benda</span>
            <span id="ks-tpu-sisa-benda" class="ks-hud__stat-value">12 / 12 Benda</span>
          </div>
        </div>

        <div id="ks-tpu-status-cari" class="ks-hud__status" role="status" data-kode="">Membaca state game...</div>

        <div class="ks-hud__status">
          <div id="ks-tpu-terdekat-nama">📍 Terdekat: -</div>
          <div class="ks-hud__row ks-hud__meta">
            <span><b id="ks-tpu-terdekat-jarak">-</b> <span id="ks-tpu-siap-geledah" style="color:var(--hud-success);display:none;">· siap geledah</span></span>
            <span id="ks-tpu-terdekat-status">Belum Diperiksa</span>
          </div>
        </div>

        <div class="ks-hud__actions" style="grid-template-columns:1fr 1fr;">
          <button type="button" id="ks-btn-auto-geledah" class="ks-hud__primary">▶ Geledah 12 Benda</button>
          <button type="button" id="ks-btn-mode-tpu" title="Kilat: pindah instan. Jalan: navigasi alami.">⚡ Kilat</button>
          <button type="button" id="ks-btn-refresh-tpu" title="Sinkron ulang checklist dari game. Checklist tersimpan per sesi dan tidak bisa dikosongkan.">🔄 Refresh</button>
          <button type="button" id="ks-btn-garis-tpu" aria-pressed="false" title="Tarik garis dari pemain ke setiap benda yang masih bisa digeledah">〰️ Garis: Mati</button>
        </div>

        <div id="ks-tpu-grid-benda" class="ks-tpu-grid" aria-label="Checklist perabot">
          ${BENDA_TPU.map((b) => `
            <div id="ks-item-${escapeHtml(b.id)}" class="ks-tpu-item">
              <span>${escapeHtml(b.icon)} ${escapeHtml(b.nama)}</span>
              <span id="ks-check-${escapeHtml(b.id)}" aria-hidden="true">○</span>
            </div>
          `).join("")}
        </div>

        <div id="ks-tpu-log-list" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite">
          <span>Belum ada aktivitas</span>
        </div>
      </div>
    `;
}

/** Bangun HUD (tersembunyi) dan pasang ke body. Dibongkar oleh lifecycle. */
export function createTpuHud(handlers: TpuHudHandlers, life: Lifecycle): TpuHud {
  const root = document.createElement("div");
  root.id = TPU_HUD_ID;
  root.className = "ks-hud";
  root.setAttribute("role", "region");
  root.setAttribute("aria-labelledby", "ks-tpu-title");
  root.style.cssText = "position:fixed;--hud-top:min(75px,18dvh);top:var(--hud-top);left:var(--hud-gutter,20px);width:350px;z-index:999999;display:none;";
  root.innerHTML = hudMarkup();

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => root.querySelector<T>(sel);
  const onClick = (sel: string, fn: () => void): void => {
    const btn = q(sel);
    if (!btn) return;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
  };
  onClick("#ks-btn-auto-geledah", handlers.onToggleAuto);
  onClick("#ks-btn-mode-tpu", handlers.onToggleMode);
  onClick("#ks-btn-refresh-tpu", handlers.onRefresh);
  onClick("#ks-btn-garis-tpu", handlers.onToggleGaris);

  const body = q("#ks-tpu-body");
  const toggle = q("#ks-tpu-min");
  if (body && toggle) {
    toggle.onclick = () => {
      body.hidden = !body.hidden;
      toggle.setAttribute("aria-expanded", String(!body.hidden));
    };
  }

  document.body.appendChild(root);
  life.add(() => root.remove());
  // Geser & simpan posisi (kunci & format {left, top} sama), jarak 10 px dari tepi seperti versi lama.
  life.add(makeDraggable(root, { handle: q("#ks-tpu-drag-handle") ?? root, storageKey: HUD_POS_STORAGE_KEY, margin: 10 }));

  const setText = (sel: string, text: string): void => {
    const el = q(sel);
    if (el) el.textContent = text;
  };

  return {
    root,
    setVisible(visible) {
      const display = visible ? "block" : "none";
      if (root.style.display !== display) root.style.display = display;
    },
    render(view) {
      const jamBadge = q("#ks-tpu-jam-badge");
      if (jamBadge) {
        jamBadge.dataset.live = String(view.jam?.isAngker ?? false);
        jamBadge.textContent = view.jam ? (view.jam.isAngker ? "Jam angker" : "Di luar jam") : "Menunggu jam server";
      }
      setText("#ks-tpu-waktu-server", view.jam?.timeStr ?? "--:-- WIB");
      setText("#ks-tpu-sisa-benda", view.sisaCount === null ? "- / 12 Benda" : `${view.sisaCount} / 12 Benda`);
      const statusCari = q("#ks-tpu-status-cari");
      if (statusCari) {
        const kode = view.status?.kode ?? "tak-terbaca";
        statusCari.dataset.kode = kode;
        statusCari.style.color = view.status?.bisaCari ? "var(--hud-success)" : kode === "jeda" || kode === "semua" ? "var(--hud-warning)" : "var(--hud-danger)";
        const ikon = kode === "jeda" ? "⏳" : kode === "siap" ? "✅" : kode === "semua" ? "🏁" : kode === "bukan-jam" ? "🌙" : "⚠️";
        statusCari.textContent = `${ikon} ${view.status?.teks ?? `State game tidak terbaca${view.alasan ? `: ${view.alasan}` : ""}`}`;
      }

      const btnAuto = q("#ks-btn-auto-geledah");
      if (btnAuto) {
        btnAuto.dataset.action = view.autoGeledah ? "stop" : "";
        btnAuto.textContent = view.autoGeledah ? "⏹ Berhenti" : "▶ Geledah 12 Benda";
      }
      setText("#ks-btn-mode-tpu", view.mode === "kilat" ? "⚡ Kilat" : "🚶 Jalan");
      const garis = q("#ks-btn-garis-tpu");
      if (garis) {
        garis.setAttribute("aria-pressed", String(view.garis));
        garis.textContent = view.garis ? "〰️ Garis: Nyala" : "〰️ Garis: Mati";
      }

      const t = view.terdekat;
      setText("#ks-tpu-terdekat-nama", `📍 Dalam jangkauan: ${t ? `${t.benda.icon} ${t.benda.nama}` : "-"}`);
      setText("#ks-tpu-terdekat-jarak", t ? `${t.dist.toFixed(1)}m` : "-");
      const siap = q("#ks-tpu-siap-geledah");
      if (siap) siap.style.display = t && !t.sudah && view.status?.bisaCari ? "inline" : "none";
      const status = q("#ks-tpu-terdekat-status");
      if (status) {
        status.style.color = t?.sudah ? "var(--hud-success)" : "var(--hud-warning)";
        status.textContent = t ? (t.sudah ? "Sudah Diperiksa" : "Belum Diperiksa") : "";
      }

      for (const b of BENDA_TPU) {
        const itemEl = q(`#ks-item-${b.id}`);
        const checkEl = q(`#ks-check-${b.id}`);
        if (!itemEl || !checkEl) continue;
        const sudah = view.sudah.has(b.id);
        itemEl.dataset.state = view.currentTargetId === b.id ? "target" : sudah ? "done" : "";
        checkEl.textContent = sudah ? "✓" : "○";
      }
    },
    renderLogs(logs) {
      const logList = q("#ks-tpu-log-list");
      if (logList) logList.innerHTML = logsHtml(logs);
    }
  };
}
