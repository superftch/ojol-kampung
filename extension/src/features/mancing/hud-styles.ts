// Gaya HUD Auto-Mancing di atas komponen & token `--kp-*` bersama (public/hud.css, tema cream).
// Presentasi saja: tanpa state dan tanpa logika fitur; tanpa literal warna (semua token). Tab memakai
// `.ks-hud__tabs`/`.ks-hud__tab` bersama. Dipasang sekali per dokumen.
export const MANCING_HUD_STYLE_ID = "ks-mancing-hud-style";

/** Cakupan gaya: panel lama (hanya dipakai tes perilaku mesin) dan tampilan workspace (R6.2D) memakai isi kontrol yang sama. */
const S = ":is(#ks-mancing-hud, #ks-mancing-view)";

export const MANCING_HUD_CSS = `
  #ks-mancing-hud {
    position: fixed;
    top: 12px;
    right: 12px;
    width: 470px;
    display: flex;
    flex-direction: column;
    z-index: 999999;
    overflow: hidden;
  }
  ${S} .ks-hero {
    padding: 8px 12px;
    border-bottom: 1px solid var(--kp-line);
    flex-shrink: 0;
  }
  ${S} .ks-status-card {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-section);
    padding: 7px 9px;
  }
  ${S} .ks-hero-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  ${S} .ks-hero-info {
    flex: 1;
    min-width: 0;
  }
  ${S} .ks-protection-status {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  /* Badge inline-flex membuang spasi antara label dan state; beri jarak eksplisit. */
  ${S} .ks-protection-status .ks-hud__badge { gap: 4px; }
  ${S} .ks-protection-status [data-state="active"] { color: var(--kp-run-text); }
  ${S} .ks-protection-status [data-state="failed"] { color: var(--kp-stop-text); }
  ${S} .ks-protection-status [data-state="pending"] { color: var(--kp-wait-text); }
  ${S} .ks-hero-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  ${S} .ks-lastone-btn {
    display: none;
    padding: 7px 10px;
    border: 1px solid var(--kp-wait);
    background: var(--kp-raised);
    color: var(--kp-wait-text);
    border-radius: var(--kp-radius-control);
    cursor: pointer;
    font-size: 12px;
    font-weight: var(--kp-fw-strong);
    line-height: 1.2;
    max-width: 96px;
    text-align: center;
    flex-shrink: 0;
  }
  ${S} .ks-lastone-btn:not(:disabled):hover {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
  }
  /* Armed: isi tinted + garis tebal (bukan hanya warna; label juga berubah). */
  ${S} .ks-lastone-btn[data-armed="true"],
  ${S} .ks-ikan-btn[data-armed="true"] {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
    box-shadow: inset 0 0 0 1px var(--kp-wait);
    color: var(--kp-wait-text);
  }
  ${S} .ks-plan-alert {
    display: none;
    margin-top: 6px;
    padding: 6px 8px;
    border-radius: var(--kp-radius-control);
    background: var(--kp-wait-bg);
    border: 1px solid var(--kp-wait);
    color: var(--kp-wait-text);
    font-size: 12px;
    line-height: 1.35;
  }
  ${S} .ks-plan-alert-actions {
    display: flex;
    justify-content: flex-end;
    gap: 5px;
    margin-top: 5px;
  }
  ${S} .ks-bar-track {
    height: 6px;
    border-radius: 999px;
    background: var(--kp-inset);
    overflow: hidden;
  }
  ${S} .ks-bar-fill {
    height: 100%;
    width: 0%;
    border-radius: 999px;
    background: var(--kp-info);
  }
  ${S} .ks-bar-fill[data-tone="ok"] { background: var(--kp-run); }
  ${S} .ks-bar-fill[data-tone="warn"] { background: var(--kp-wait); }
  ${S} .ks-bar-fill[data-tone="fail"] { background: var(--kp-stop); }
  ${S} .ks-tabs-wrap {
    padding: 7px 11px;
    background: var(--kp-screen);
    border-bottom: 1px solid var(--kp-line);
    flex-shrink: 0;
  }
  /* Tablist bersama (.ks-hud__tabs); lima kolom sama lebar agar label tidak meloncat saat hitungan berubah. */
  ${S} .ks-hud__tabs {
    grid-auto-flow: row;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin-bottom: 0;
  }
  ${S} .ks-hud__tab { padding-inline: 4px; overflow: hidden; text-overflow: ellipsis; }
  ${S} .ks-ikan-list {
    max-height: 145px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 6px 0;
  }
  ${S} .ks-ikan-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 6px;
    border-radius: 6px;
    background: var(--kp-raised);
    border: 1px solid var(--kp-line);
    font-size: 12px;
    cursor: pointer;
  }
  ${S} .ks-ikan-row:hover {
    border-color: var(--kp-line-strong);
  }
  ${S} .ks-ikan-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  ${S} .ks-body {
    padding: 8px 12px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  ${S} .ks-card {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-section);
    padding: 6px 8px;
    margin-bottom: 6px;
  }
  ${S} .ks-sec-hd {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    font-weight: var(--kp-fw-strong);
    color: var(--kp-text-muted);
    margin-bottom: 5px;
  }
  ${S} .ks-kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 5px;
    margin-bottom: 6px;
  }
  ${S} .ks-kpi-grid-2x2 {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px;
    margin-bottom: 6px;
  }
  ${S} .ks-kpi {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-control);
    padding: 5px 6px;
    text-align: center;
  }
  ${S} .ks-kpi-clickable { cursor: pointer; }
  ${S} .ks-kpi-clickable:hover {
    border-color: var(--kp-line-strong);
    background: var(--kp-hover);
  }
  ${S} .ks-kpi-lbl {
    font-size: 12px;
    color: var(--kp-text-muted);
    display: block;
    margin-bottom: 1px;
    font-weight: var(--kp-fw-regular);
  }
  ${S} .ks-kpi-val {
    font-size: 14px;
    font-weight: var(--kp-fw-strong);
    display: inline;
    line-height: 1.2;
  }
  ${S} .ks-kpi-sub {
    font-size: 12px;
    color: var(--kp-text-muted);
    font-weight: 600;
    margin-left: 3px;
  }
  ${S} .ks-kv {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    line-height: 1.45;
  }
  ${S} .ks-kv + .ks-kv {
    margin-top: 3px;
  }
  ${S} .ks-info-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3px 12px;
  }
  ${S} .ks-info-cell {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    line-height: 1.45;
    min-width: 0;
  }
  ${S} .ks-info-lbl {
    color: var(--kp-text-muted);
    flex-shrink: 0;
  }
  ${S} .ks-info-val {
    color: var(--kp-text);
    font-weight: var(--kp-fw-strong);
    text-align: right;
    overflow-wrap: anywhere;
  }
  ${S} .ks-today-strip {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    margin-top: 7px;
    padding: 6px 8px;
    border-radius: var(--kp-radius-control);
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    cursor: pointer;
  }
  ${S} .ks-today-strip:hover {
    border-color: var(--kp-line-strong);
    background: var(--kp-hover);
  }
  /* R6.3C: opsi Advanced = baris switch (.kp-row/.kp-switch dari hud.css), satu kolom. */
  ${S} .ks-chk-grid { display: grid; }
  ${S} .ks-hist-scroll {
    flex: 1;
    min-height: 150px;
    overflow: auto;
  }
  ${S} .ks-hist-table {
    width: max-content;
    border-collapse: separate;
    border-spacing: 0 2px;
    font-size: 12px;
    line-height: 1.3;
    white-space: nowrap;
    color: var(--kp-text);
  }
  ${S} .ks-hist-head th {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 3px 6px 4px;
    background: var(--kp-surface);
    border-bottom: 1px solid var(--kp-line);
    font-size: 12px;
    font-weight: var(--kp-fw-strong);
    color: var(--kp-text-muted);
    user-select: none;
    text-align: left;
  }
  ${S} .ks-hist-head th:not(:last-child),
  ${S} .ks-hist-item td:not(:last-child) {
    border-right: 1px solid var(--kp-line);
  }
  ${S} .ks-hist-item td {
    padding: 3px 6px;
    background: var(--kp-raised);
    border-top: 1px solid var(--kp-line);
    border-bottom: 1px solid var(--kp-line);
  }
  ${S} .ks-hist-item td:first-child {
    border-left: 1px solid var(--kp-line);
    border-radius: 6px 0 0 6px;
  }
  ${S} .ks-hist-item td:last-child {
    border-right: 1px solid var(--kp-line);
    border-radius: 0 6px 6px 0;
  }
  ${S} .ks-hist-item[data-loss="true"] td { background: var(--kp-stop-bg); }
  ${S} .ks-h-time {
    color: var(--kp-info-text);
    font-weight: 600;
    text-align: center;
  }
  ${S} .ks-h-wait {
    color: var(--kp-wait-text);
    font-weight: 600;
    text-align: center;
  }
  ${S} .ks-h-bait {
    color: var(--kp-text);
  }
  ${S} .ks-h-name {
    font-weight: var(--kp-fw-strong);
  }
  ${S} .ks-h-weight {
    color: var(--kp-text-muted);
    text-align: right;
  }
  ${S} .ks-h-sell {
    color: var(--kp-currency);
    text-align: right;
  }
  ${S} .ks-h-profit {
    font-weight: var(--kp-fw-strong);
    text-align: right;
  }
  ${S} .ks-h-act {
    font-weight: var(--kp-fw-strong);
    text-align: right;
    color: var(--kp-text-muted);
  }
  /* Profit & aksi riwayat: tone dari data (bukan warna JS); arti tetap terbaca dari tanda +/− & label. */
  ${S} .ks-h-profit[data-sign="up"] { color: var(--kp-run-text); }
  ${S} .ks-h-profit[data-sign="down"] { color: var(--kp-stop-text); }
  ${S} .ks-h-profit[data-sign="zero"] { color: var(--kp-text-muted); }
  ${S} .ks-h-act[data-act="sold"] { color: var(--kp-run-text); }
  ${S} .ks-h-act[data-act="kept"] { color: var(--kp-info-text); }
  ${S} .ks-h-act[data-act="bait"] { color: var(--kp-activity); }
  ${S} .ks-h-act[data-act="eaten"] { color: var(--kp-wait-text); }
  ${S} .ks-h-act[data-act="loss"] { color: var(--kp-stop-text); }
  ${S} .ks-hist-head th.ks-h-time,
  ${S} .ks-hist-head th.ks-h-wait {
    text-align: center;
  }
  ${S} .ks-hist-head th.ks-h-weight,
  ${S} .ks-hist-head th.ks-h-sell,
  ${S} .ks-hist-head th.ks-h-profit,
  ${S} .ks-hist-head th.ks-h-act {
    text-align: right;
  }
  ${S} .ks-resize-edge {
    position: absolute;
    z-index: 10;
  }
  ${S} .ks-resize-w {
    top: 12px; bottom: 12px; left: 0; width: 6px; cursor: ew-resize;
  }
  ${S} .ks-resize-e {
    top: 12px; bottom: 12px; right: 0; width: 6px; cursor: ew-resize;
  }
  ${S} .ks-resize-s {
    left: 12px; right: 12px; bottom: 0; height: 6px; cursor: ns-resize;
  }
  ${S} .ks-resize-sw {
    left: 0; bottom: 0; width: 12px; height: 12px; cursor: nesw-resize;
  }
  ${S} .ks-resize-se {
    right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize;
  }
  ${S} .ks-resize-se::after {
    content: "";
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 7px;
    height: 7px;
    border-right: 2px solid var(--kp-line-strong);
    border-bottom: 2px solid var(--kp-line-strong);
    border-radius: 0 0 2px 0;
  }
  ${S} .ks-resize-se:hover::after {
    border-color: var(--kp-activity);
  }
  ${S} .ks-scroll::-webkit-scrollbar { width: 5px; height: 5px; }
  ${S} .ks-scroll::-webkit-scrollbar-track { background: transparent; }
  ${S} .ks-scroll::-webkit-scrollbar-thumb { background: var(--kp-line-strong); border-radius: 999px; }
  ${S} .ks-scroll::-webkit-scrollbar-corner { background: transparent; }
  ${S} .ks-live-pill[data-last-one="true"] {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
    color: var(--kp-wait-text);
  }
  ${S} .ks-hero-row { flex-wrap: wrap; }
  ${S} .ks-hero-info { flex-basis: 172px; }
  ${S} .ks-scroll { overscroll-behavior: contain; }


  /* Tata letak markup HUD (pengganti inline style). */
  ${S} .ks-content { display: flex; flex-direction: column; overflow: hidden; flex: 1; }
  /* Lipatan Advanced/Diagnostics (progressive disclosure, docs/UX-GUIDELINES.md §3.5). */
  ${S} details.ks-disclosure { margin-top: 6px; }
  ${S} details.ks-disclosure > summary { cursor: pointer; padding: 4px 2px; font-size: 11px; font-weight: var(--kp-fw-strong); color: var(--kp-text-muted); list-style-position: inside; }
  ${S} details.ks-disclosure[open] > summary { margin-bottom: 6px; }
  ${S} details.ks-disclosure--card { margin: 0 0 8px; }
  ${S} details.ks-disclosure--card > .ks-card { margin-bottom: 6px; }
  ${S} .ks-panel-fill { flex-direction: column; flex: 1; min-height: 0; }
  ${S} .ks-hrow { display: flex; align-items: center; gap: 6px; }
  ${S} .ks-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  ${S} .ks-head--spaced { margin-bottom: 6px; }
  ${S} .ks-stack-end { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; }
  ${S} .ks-field-row { display: flex; align-items: center; gap: 6px; margin-bottom: 5px; }
  ${S} .ks-field-inline { display: flex; align-items: center; gap: 4px; }
  ${S} .ks-opts { gap: 5px; align-items: center; }
  ${S} .ks-opts--wrap { gap: 6px; justify-content: space-between; flex-wrap: wrap; }
  ${S} .ks-seg2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; flex-shrink: 0; }
  ${S} .ks-tpl-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
  ${S} .ks-reel-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  ${S} .ks-lobby-guest { flex: 1; min-width: 0; display: flex; gap: 4px; }
  ${S} .ks-hist-card { padding: 6px 7px; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  ${S} .ks-card--flush { margin-bottom: 0; }
  ${S} .ks-span-all { grid-column: 1 / -1; }
  ${S} .ks-grow { flex: 1; min-width: 0; }
  ${S} .ks-shrink-0 { flex-shrink: 0; }
  ${S} .ks-mt-5 { margin-top: 5px; }
  ${S} .ks-mt-8 { margin-top: 8px; }
  ${S} .ks-mb-6 { margin-bottom: 6px; }
  ${S} .ks-rule { padding-top: 6px; border-top: 1px solid var(--kp-line); }
  ${S} .ks-rule-sm { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--kp-line); }

  /* Tipografi berulang. */
  ${S} .ks-fs-12 { font-size: 12px; }
  /* Judul bagian: hierarki dari bobot & kontras, bukan huruf kapital kecil (R4). */
  ${S} .ks-sec-title {
    font-weight: var(--kp-fw-title);
    color: var(--kp-text);
    font-size: 12px;
  }
  ${S} .ks-status-title { font-size: 12px; font-weight: var(--kp-fw-strong); color: var(--kp-text); overflow-wrap: anywhere; }
  ${S} .ks-status-detail { font-size: 12px; color: var(--kp-text-muted); margin-top: 2px; line-height: 1.3; overflow-wrap: anywhere; }
  ${S} .ks-status-detail:empty { display: none; }
  ${S} .ks-reel-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--kp-text-muted); margin-bottom: 3px; }
  ${S} .ks-aux { font-size: 12px; color: var(--kp-text-muted); }
  ${S} .ks-aux--semibold { font-weight: 600; }
  ${S} .ks-aux--bold { font-weight: var(--kp-fw-strong); }
  ${S} .ks-note { font-size: 12px; color: var(--kp-text-muted); line-height: 1.35; }
  ${S} .ks-plan-line { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--kp-line); line-height: 1.4; }
  ${S} .ks-plan-head { color: var(--kp-text); }
  ${S} .ks-plan-mark { display: inline-flex; vertical-align: -0.1em; font-weight: var(--kp-fw-strong); }
  ${S} .ks-plan-mark[data-step="done"] { color: var(--kp-run-text); }
  ${S} .ks-plan-mark[data-step="active"] { color: var(--kp-activity); }
  ${S} .ks-plan-mark[data-step="todo"] { color: var(--kp-text-muted); font-weight: 600; }
  ${S} .ks-soft { font-size: 12px; color: var(--kp-text); }
  ${S} .ks-kv-val { color: var(--kp-text); font-size: 12px; text-align: right; }
  ${S} .ks-mini-tag { font-size: 11px; font-weight: var(--kp-fw-strong); }
  ${S} .ks-mini-tag--light { font-weight: 600; }
  ${S} .ks-sep-bar { color: var(--kp-text-muted); font-size: 12px; }
  ${S} .ks-empty { color: var(--kp-text-muted); font-size: 12px; text-align: center; padding: 8px 0; }
  ${S} .ks-chk-hint { font-size: var(--kp-fs-meta); color: var(--kp-text-muted); }
  ${S} .ks-footer-hint { font-size: 12px; color: var(--kp-text-muted); text-align: center; padding-top: 2px; }
  ${S} .ks-action-status {
    font-size: 12px;
    font-weight: var(--kp-fw-strong);
    margin-bottom: 6px;
    padding: 5px 7px;
    border-radius: var(--kp-radius-control);
    background: var(--kp-raised);
    border: 1px solid var(--kp-line);
  }

  /* Kontrol. */
  ${S} .ks-btn-seg { padding: 5px 8px; font-size: 12px; }
  ${S} .ks-btn-compact { padding: 3px 8px; font-size: 12px; }
  ${S} .ks-select-compact { padding: 3px 6px; font-size: 12px; }
  /* Kulkas: lot per sisa hari di bawah baris bahan, dengan perkiraan tanggal basi. */
  ${S} .ks-kulkas-row { flex-wrap: wrap; row-gap: 2px; }
  ${S} .ks-kulkas-lots { flex-basis: 100%; display: grid; gap: 1px; padding-left: 24px; font-size: var(--kp-fs-meta); }
  ${S} .ks-kulkas-lot { display: flex; justify-content: space-between; gap: 8px; }
  ${S} .ks-btn-xs { padding: 2px 6px; font-size: 11px; }
  ${S} .ks-btn-ghost-wide { margin-top: 6px; width: 100%; padding: 4px 6px; font-size: 11px; justify-content: center; }
  ${S} .ks-code-input { flex: 1; min-width: 0; padding: 3px 6px; font-size: 11px; text-transform: uppercase; }
  ${S} .ks-num-sm { width: 52px; text-align: right; padding: 3px 5px; font-size: 12px; }
  ${S} .ks-num-md { width: 68px; text-align: right; }
  ${S} .ks-select-full { width: 100%; margin-bottom: 4px; }

  /* Chip spot ramai di kartu Sonar: tingkat kedalaman lewat data-tier + teks "30m · 5/5". */
  ${S} .ks-spots { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  ${S} .ks-spots-lbl { color: var(--kp-text-muted); font-size: 11px; font-weight: var(--kp-fw-strong); flex-shrink: 0; }
  ${S} .ks-spots-list { display: flex; flex-wrap: wrap; gap: 4px; flex: 1; min-width: 0; }
  ${S} .ks-spot-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 5px;
    border: 1px solid var(--kp-line);
    background: var(--kp-raised);
    color: var(--kp-text-muted);
    font-size: 11px;
    font-weight: var(--kp-fw-strong);
    line-height: 1.35;
    white-space: nowrap;
  }
  ${S} .ks-spot-chip[data-tier="deep30"] { background: var(--kp-run-bg); border-color: var(--kp-run); color: var(--kp-run-text); }
  ${S} .ks-spot-chip[data-tier="deep25"] { background: var(--kp-info-bg); border-color: var(--kp-info); color: var(--kp-info-text); }

  /* Kepala riwayat (judul + total waktu aktif). */
  ${S} .ks-hist-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; flex-shrink: 0; }
  ${S} .ks-hist-title { color: var(--kp-text-muted); font-weight: var(--kp-fw-strong); font-size: 11px; }
  ${S} .ks-hist-total { color: var(--kp-wait-text); font-size: 11px; font-weight: var(--kp-fw-strong); }
  ${S} .ks-hist-empty { color: var(--kp-text-muted); font-weight: 600; font-size: 12px; text-align: center; padding: 14px 0; }
  ${S} .ks-hist-item > td.ks-hist-note { color: var(--kp-text); }

  /* Workspace (R6.2D): satu wadah gulir milik workspace (L-01); isi Mancing tidak menggulir sendiri. */
  #ks-mancing-view .ks-content { overflow: visible; }
  #ks-mancing-view .ks-hero { padding: 0 0 8px; }
  #ks-mancing-view .ks-body { padding: 8px 0 0; overflow: visible; }
  #ks-mancing-view .ks-tabs-wrap { padding: 7px 0 0; background: transparent; border-bottom: 0; }
  /* R6.3B: one surface per view inside the workspace sheet; groups are surfaces without frames, KPI tiles are
     divided values, and paired info cells stack when the sheet is narrow so values are never squeezed. */
  #ks-mancing-view :is(.ks-card, .ks-status-card) { border-color: transparent; }
  #ks-mancing-view .ks-hero { border-bottom: 0; }
  #ks-mancing-view .ks-kpi { background: transparent; border-color: transparent; border-left: 1px solid var(--kp-line); border-radius: 0; padding: 2px 4px; }
  #ks-mancing-view .ks-kpi:first-child { border-left: 0; }
  #ks-mancing-view .ks-kpi-clickable:hover { border-color: transparent; border-left-color: var(--kp-line); background: var(--kp-hover); }
  /* Grid items default to min-width: auto, so a long <select> option widened the whole view past the sheet and
     the right edge (cards, selects, switch focus rings) was clipped. Let the view shrink to the sheet instead. */
  #ks-mancing-view, #ks-mancing-view > *, #ks-mancing-view .ks-body > * { min-width: 0; }
  #ks-mancing-view .ks-select-full { max-width: 100%; }
  /* Selling: the method select keeps its full label; the price field moves under it when the sheet is narrow. */
  #ks-mancing-view .ks-field-row { flex-wrap: wrap; row-gap: 6px; }
  #ks-mancing-view .ks-field-row > .ks-grow { flex: 1 1 220px; }
  #ks-mancing-view .ks-info-grid { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
`;

/**
 * Badge profit yang disisipkan ke kartu hasil tangkapan GAME (di luar .ks-hud, jadi token --kp-*
 * tidak tersedia): warisi warna teks game, bingkai `currentColor`; untung/rugi terbaca dari tanda
 * +/− dan kata "Profit", bukan warna.
 */
export const MANCING_GAME_CARD_CSS = `
  #ks-hasil-profit-badge {
    margin: 6px 0;
    padding: 6px 10px;
    border-radius: var(--kp-radius-control);
    border: 1px solid currentColor;
    font-size: 11px;
    font-weight: 700;
    text-align: center;
  }
`;

/** Pasang <style> HUD sekali per dokumen. */
export function ensureMancingHudStyles(doc: Document = document): void {
  if (doc.getElementById(MANCING_HUD_STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = MANCING_HUD_STYLE_ID;
  style.textContent = MANCING_HUD_CSS + MANCING_GAME_CARD_CSS;
  doc.head.appendChild(style);
}
