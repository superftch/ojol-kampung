// Gaya HUD Auto-Mancing di atas komponen & token `--kp-*` bersama (public/hud.css, tema cream).
// Presentasi saja: tanpa state dan tanpa logika fitur; tanpa literal warna (semua token). Tab memakai
// `.ks-hud__tabs`/`.ks-hud__tab` bersama. Dipasang sekali per dokumen.
export const MANCING_HUD_STYLE_ID = "ks-mancing-hud-style";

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
  #ks-mancing-hud .ks-hero {
    padding: 8px 12px;
    border-bottom: 1px solid var(--kp-line);
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-status-card {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-section);
    padding: 7px 9px;
  }
  #ks-mancing-hud .ks-hero-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  #ks-mancing-hud .ks-hero-info {
    flex: 1;
    min-width: 0;
  }
  #ks-mancing-hud .ks-protection-status {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  /* Badge inline-flex membuang spasi antara label dan state; beri jarak eksplisit. */
  #ks-mancing-hud .ks-protection-status .ks-hud__badge { gap: 4px; }
  #ks-mancing-hud .ks-protection-status [data-state="active"] { color: var(--kp-run-text); }
  #ks-mancing-hud .ks-protection-status [data-state="failed"] { color: var(--kp-stop-text); }
  #ks-mancing-hud .ks-protection-status [data-state="pending"] { color: var(--kp-wait-text); }
  #ks-mancing-hud .ks-hero-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-lastone-btn {
    display: none;
    padding: 7px 10px;
    border: 1px solid var(--kp-wait);
    background: var(--kp-raised);
    color: var(--kp-wait-text);
    border-radius: var(--kp-radius-control);
    cursor: pointer;
    font-size: 12px;
    font-weight: 800;
    line-height: 1.2;
    max-width: 96px;
    text-align: center;
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-lastone-btn:not(:disabled):hover {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
  }
  /* Armed: isi tinted + garis tebal (bukan hanya warna; label juga berubah). */
  #ks-mancing-hud .ks-lastone-btn[data-armed="true"],
  #ks-mancing-hud .ks-ikan-btn[data-armed="true"] {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
    box-shadow: inset 0 0 0 1px var(--kp-wait);
    color: var(--kp-wait-text);
  }
  #ks-mancing-hud .ks-plan-alert {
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
  #ks-mancing-hud .ks-plan-alert-actions {
    display: flex;
    justify-content: flex-end;
    gap: 5px;
    margin-top: 5px;
  }
  #ks-mancing-hud .ks-bar-track {
    height: 6px;
    border-radius: 999px;
    background: var(--kp-inset);
    overflow: hidden;
  }
  #ks-mancing-hud .ks-bar-fill {
    height: 100%;
    width: 0%;
    border-radius: 999px;
    background: var(--kp-info);
  }
  #ks-mancing-hud .ks-bar-fill[data-tone="ok"] { background: var(--kp-run); }
  #ks-mancing-hud .ks-bar-fill[data-tone="warn"] { background: var(--kp-wait); }
  #ks-mancing-hud .ks-bar-fill[data-tone="fail"] { background: var(--kp-stop); }
  #ks-mancing-hud .ks-tabs-wrap {
    padding: 7px 11px;
    background: var(--kp-screen);
    border-bottom: 1px solid var(--kp-line);
    flex-shrink: 0;
  }
  /* Tablist bersama (.ks-hud__tabs); lima kolom sama lebar agar label tidak meloncat saat hitungan berubah. */
  #ks-mancing-hud .ks-hud__tabs {
    grid-auto-flow: row;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin-bottom: 0;
  }
  #ks-mancing-hud .ks-hud__tab { padding-inline: 4px; overflow: hidden; text-overflow: ellipsis; }
  #ks-mancing-hud .ks-ikan-list {
    max-height: 145px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 6px 0;
  }
  #ks-mancing-hud .ks-ikan-row {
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
  #ks-mancing-hud .ks-ikan-row:hover {
    border-color: var(--kp-line-strong);
  }
  #ks-mancing-hud .ks-ikan-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  #ks-mancing-hud .ks-body {
    padding: 8px 12px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  #ks-mancing-hud .ks-card {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-section);
    padding: 6px 8px;
    margin-bottom: 6px;
  }
  #ks-mancing-hud .ks-sec-hd {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    font-weight: 800;
    color: var(--kp-text-muted);
    margin-bottom: 5px;
  }
  #ks-mancing-hud .ks-kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 5px;
    margin-bottom: 6px;
  }
  #ks-mancing-hud .ks-kpi-grid-2x2 {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px;
    margin-bottom: 6px;
  }
  #ks-mancing-hud .ks-kpi {
    background: var(--kp-surface);
    border: 1px solid var(--kp-line);
    border-radius: var(--kp-radius-control);
    padding: 5px 6px;
    text-align: center;
  }
  #ks-mancing-hud .ks-kpi-clickable { cursor: pointer; }
  #ks-mancing-hud .ks-kpi-clickable:hover {
    border-color: var(--kp-line-strong);
    background: var(--kp-hover);
  }
  #ks-mancing-hud .ks-kpi-lbl {
    font-size: 12px;
    color: var(--kp-text-muted);
    display: block;
    margin-bottom: 1px;
    font-weight: 600;
  }
  #ks-mancing-hud .ks-kpi-val {
    font-size: 14px;
    font-weight: 650;
    display: inline;
    line-height: 1.2;
  }
  #ks-mancing-hud .ks-kpi-sub {
    font-size: 12px;
    color: var(--kp-text-muted);
    font-weight: 600;
    margin-left: 3px;
  }
  #ks-mancing-hud .ks-kv {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    line-height: 1.45;
  }
  #ks-mancing-hud .ks-kv + .ks-kv {
    margin-top: 3px;
  }
  #ks-mancing-hud .ks-info-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3px 12px;
  }
  #ks-mancing-hud .ks-info-cell {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    line-height: 1.45;
    min-width: 0;
  }
  #ks-mancing-hud .ks-info-lbl {
    color: var(--kp-text-muted);
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-info-val {
    color: var(--kp-text);
    font-weight: 700;
    text-align: right;
    overflow-wrap: anywhere;
  }
  #ks-mancing-hud .ks-today-strip {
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
  #ks-mancing-hud .ks-today-strip:hover {
    border-color: var(--kp-line-strong);
    background: var(--kp-hover);
  }
  #ks-mancing-hud .ks-chk-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 8px;
    font-size: 12px;
    color: var(--kp-text);
  }
  #ks-mancing-hud .ks-chk {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    padding: 4px 6px;
    border-radius: 6px;
    background: var(--kp-raised);
    border: 1px solid var(--kp-line);
  }
  #ks-mancing-hud .ks-chk:hover {
    background: var(--kp-hover);
    border-color: var(--kp-line-strong);
  }
  #ks-mancing-hud .ks-chk input { cursor: pointer; }
  #ks-mancing-hud .ks-hist-scroll {
    flex: 1;
    min-height: 150px;
    overflow: auto;
  }
  #ks-mancing-hud .ks-hist-table {
    width: max-content;
    border-collapse: separate;
    border-spacing: 0 2px;
    font-size: 12px;
    line-height: 1.3;
    white-space: nowrap;
    color: var(--kp-text);
  }
  #ks-mancing-hud .ks-hist-head th {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 3px 6px 4px;
    background: var(--kp-surface);
    border-bottom: 1px solid var(--kp-line);
    font-size: 12px;
    font-weight: 700;
    color: var(--kp-text-muted);
    user-select: none;
    text-align: left;
  }
  #ks-mancing-hud .ks-hist-head th:not(:last-child),
  #ks-mancing-hud .ks-hist-item td:not(:last-child) {
    border-right: 1px solid var(--kp-line);
  }
  #ks-mancing-hud .ks-hist-item td {
    padding: 3px 6px;
    background: var(--kp-raised);
    border-top: 1px solid var(--kp-line);
    border-bottom: 1px solid var(--kp-line);
  }
  #ks-mancing-hud .ks-hist-item td:first-child {
    border-left: 1px solid var(--kp-line);
    border-radius: 6px 0 0 6px;
  }
  #ks-mancing-hud .ks-hist-item td:last-child {
    border-right: 1px solid var(--kp-line);
    border-radius: 0 6px 6px 0;
  }
  #ks-mancing-hud .ks-hist-item[data-loss="true"] td { background: var(--kp-stop-bg); }
  #ks-mancing-hud .ks-h-time {
    color: var(--kp-info-text);
    font-weight: 600;
    text-align: center;
  }
  #ks-mancing-hud .ks-h-wait {
    color: var(--kp-wait-text);
    font-weight: 600;
    text-align: center;
  }
  #ks-mancing-hud .ks-h-bait {
    color: var(--kp-text);
  }
  #ks-mancing-hud .ks-h-name {
    font-weight: 700;
  }
  #ks-mancing-hud .ks-h-weight {
    color: var(--kp-text-muted);
    text-align: right;
  }
  #ks-mancing-hud .ks-h-sell {
    color: var(--kp-currency);
    text-align: right;
  }
  #ks-mancing-hud .ks-h-profit {
    font-weight: 700;
    text-align: right;
  }
  #ks-mancing-hud .ks-h-act {
    font-weight: 700;
    text-align: right;
    color: var(--kp-text-muted);
  }
  /* Profit & aksi riwayat: tone dari data (bukan warna JS); arti tetap terbaca dari tanda +/− & label. */
  #ks-mancing-hud .ks-h-profit[data-sign="up"] { color: var(--kp-run-text); }
  #ks-mancing-hud .ks-h-profit[data-sign="down"] { color: var(--kp-stop-text); }
  #ks-mancing-hud .ks-h-profit[data-sign="zero"] { color: var(--kp-text-muted); }
  #ks-mancing-hud .ks-h-act[data-act="sold"] { color: var(--kp-run-text); }
  #ks-mancing-hud .ks-h-act[data-act="kept"] { color: var(--kp-info-text); }
  #ks-mancing-hud .ks-h-act[data-act="bait"] { color: var(--kp-activity); }
  #ks-mancing-hud .ks-h-act[data-act="eaten"] { color: var(--kp-wait-text); }
  #ks-mancing-hud .ks-h-act[data-act="loss"] { color: var(--kp-stop-text); }
  #ks-mancing-hud .ks-hist-head th.ks-h-time,
  #ks-mancing-hud .ks-hist-head th.ks-h-wait {
    text-align: center;
  }
  #ks-mancing-hud .ks-hist-head th.ks-h-weight,
  #ks-mancing-hud .ks-hist-head th.ks-h-sell,
  #ks-mancing-hud .ks-hist-head th.ks-h-profit,
  #ks-mancing-hud .ks-hist-head th.ks-h-act {
    text-align: right;
  }
  #ks-mancing-hud .ks-resize-edge {
    position: absolute;
    z-index: 10;
  }
  #ks-mancing-hud .ks-resize-w {
    top: 12px; bottom: 12px; left: 0; width: 6px; cursor: ew-resize;
  }
  #ks-mancing-hud .ks-resize-e {
    top: 12px; bottom: 12px; right: 0; width: 6px; cursor: ew-resize;
  }
  #ks-mancing-hud .ks-resize-s {
    left: 12px; right: 12px; bottom: 0; height: 6px; cursor: ns-resize;
  }
  #ks-mancing-hud .ks-resize-sw {
    left: 0; bottom: 0; width: 12px; height: 12px; cursor: nesw-resize;
  }
  #ks-mancing-hud .ks-resize-se {
    right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize;
  }
  #ks-mancing-hud .ks-resize-se::after {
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
  #ks-mancing-hud .ks-resize-se:hover::after {
    border-color: var(--kp-activity);
  }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar { width: 5px; height: 5px; }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-track { background: transparent; }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-thumb { background: var(--kp-line-strong); border-radius: 999px; }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-corner { background: transparent; }
  #ks-mancing-hud .ks-live-pill[data-last-one="true"] {
    background: var(--kp-wait-bg);
    border-color: var(--kp-wait);
    color: var(--kp-wait-text);
  }
  #ks-mancing-hud .ks-hero-row { flex-wrap: wrap; }
  #ks-mancing-hud .ks-hero-info { flex-basis: 172px; }
  #ks-mancing-hud .ks-scroll { overscroll-behavior: contain; }


  /* Tata letak markup HUD (pengganti inline style). */
  #ks-mancing-hud .ks-content { display: flex; flex-direction: column; overflow: hidden; flex: 1; }
  /* Lipatan Advanced/Diagnostics (progressive disclosure, docs/UX-GUIDELINES.md §3.5). */
  #ks-mancing-hud details.ks-disclosure { margin-top: 6px; }
  #ks-mancing-hud details.ks-disclosure > summary { cursor: pointer; padding: 4px 2px; font-size: 11px; font-weight: 700; color: var(--kp-text-muted); list-style-position: inside; }
  #ks-mancing-hud details.ks-disclosure[open] > summary { margin-bottom: 6px; }
  #ks-mancing-hud details.ks-disclosure--card { margin: 0 0 8px; }
  #ks-mancing-hud details.ks-disclosure--card > .ks-card { margin-bottom: 6px; }
  #ks-mancing-hud .ks-panel-fill { flex-direction: column; flex: 1; min-height: 0; }
  #ks-mancing-hud .ks-hrow { display: flex; align-items: center; gap: 6px; }
  #ks-mancing-hud .ks-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  #ks-mancing-hud .ks-head--spaced { margin-bottom: 6px; }
  #ks-mancing-hud .ks-stack-end { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; }
  #ks-mancing-hud .ks-field-row { display: flex; align-items: center; gap: 6px; margin-bottom: 5px; }
  #ks-mancing-hud .ks-field-inline { display: flex; align-items: center; gap: 4px; }
  #ks-mancing-hud .ks-opts { gap: 5px; align-items: center; }
  #ks-mancing-hud .ks-opts--wrap { gap: 6px; justify-content: space-between; flex-wrap: wrap; }
  #ks-mancing-hud .ks-seg2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; flex-shrink: 0; }
  #ks-mancing-hud .ks-tpl-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
  #ks-mancing-hud .ks-reel-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  #ks-mancing-hud .ks-lobby-guest { flex: 1; min-width: 0; display: flex; gap: 4px; }
  #ks-mancing-hud .ks-hist-card { padding: 6px 7px; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  #ks-mancing-hud .ks-card--flush { margin-bottom: 0; }
  #ks-mancing-hud .ks-span-all { grid-column: 1 / -1; }
  #ks-mancing-hud .ks-grow { flex: 1; min-width: 0; }
  #ks-mancing-hud .ks-shrink-0 { flex-shrink: 0; }
  #ks-mancing-hud .ks-mt-5 { margin-top: 5px; }
  #ks-mancing-hud .ks-mt-8 { margin-top: 8px; }
  #ks-mancing-hud .ks-mb-6 { margin-bottom: 6px; }
  #ks-mancing-hud .ks-rule { padding-top: 6px; border-top: 1px solid var(--kp-line); }
  #ks-mancing-hud .ks-rule-sm { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--kp-line); }

  /* Tipografi berulang. */
  #ks-mancing-hud .ks-fs-12 { font-size: 12px; }
  /* Judul bagian: hierarki dari bobot & kontras, bukan huruf kapital kecil (R4). */
  #ks-mancing-hud .ks-sec-title {
    font-weight: var(--kp-fw-title);
    color: var(--kp-text);
    font-size: 12px;
  }
  #ks-mancing-hud .ks-status-title { font-size: 12px; font-weight: 800; color: var(--kp-text); overflow-wrap: anywhere; }
  #ks-mancing-hud .ks-status-detail { font-size: 12px; color: var(--kp-text-muted); margin-top: 2px; line-height: 1.3; overflow-wrap: anywhere; }
  #ks-mancing-hud .ks-status-detail:empty { display: none; }
  #ks-mancing-hud .ks-reel-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--kp-text-muted); margin-bottom: 3px; }
  #ks-mancing-hud .ks-aux { font-size: 12px; color: var(--kp-text-muted); }
  #ks-mancing-hud .ks-aux--semibold { font-weight: 600; }
  #ks-mancing-hud .ks-aux--bold { font-weight: 700; }
  #ks-mancing-hud .ks-note { font-size: 12px; color: var(--kp-text-muted); line-height: 1.35; }
  #ks-mancing-hud .ks-plan-line { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--kp-line); line-height: 1.4; }
  #ks-mancing-hud .ks-plan-head { color: var(--kp-text); }
  #ks-mancing-hud .ks-plan-mark { display: inline-flex; vertical-align: -0.1em; font-weight: 800; }
  #ks-mancing-hud .ks-plan-mark[data-step="done"] { color: var(--kp-run-text); }
  #ks-mancing-hud .ks-plan-mark[data-step="active"] { color: var(--kp-activity); }
  #ks-mancing-hud .ks-plan-mark[data-step="todo"] { color: var(--kp-text-muted); font-weight: 600; }
  #ks-mancing-hud .ks-soft { font-size: 12px; color: var(--kp-text); }
  #ks-mancing-hud .ks-kv-val { color: var(--kp-text); font-size: 12px; text-align: right; }
  #ks-mancing-hud .ks-mini-tag { font-size: 11px; font-weight: 700; }
  #ks-mancing-hud .ks-mini-tag--light { font-weight: 600; }
  #ks-mancing-hud .ks-sep-bar { color: var(--kp-text-muted); font-size: 12px; }
  #ks-mancing-hud .ks-empty { color: var(--kp-text-muted); font-size: 12px; text-align: center; padding: 8px 0; }
  #ks-mancing-hud .ks-chk-hint { font-size: 12px; color: var(--kp-text-muted); }
  #ks-mancing-hud .ks-footer-hint { font-size: 12px; color: var(--kp-text-muted); text-align: center; padding-top: 2px; }
  #ks-mancing-hud .ks-action-status {
    font-size: 12px;
    font-weight: 700;
    margin-bottom: 6px;
    padding: 5px 7px;
    border-radius: var(--kp-radius-control);
    background: var(--kp-raised);
    border: 1px solid var(--kp-line);
  }

  /* Kontrol. */
  #ks-mancing-hud .ks-btn-seg { padding: 5px 8px; font-size: 12px; }
  #ks-mancing-hud .ks-btn-compact { padding: 3px 8px; font-size: 12px; }
  #ks-mancing-hud .ks-btn-xs { padding: 2px 6px; font-size: 11px; }
  #ks-mancing-hud .ks-btn-ghost-wide { margin-top: 6px; width: 100%; padding: 4px 6px; font-size: 11px; justify-content: center; }
  #ks-mancing-hud .ks-code-input { flex: 1; min-width: 0; padding: 3px 6px; font-size: 11px; text-transform: uppercase; }
  #ks-mancing-hud .ks-num-sm { width: 52px; text-align: right; padding: 3px 5px; font-size: 12px; }
  #ks-mancing-hud .ks-num-md { width: 68px; text-align: right; }
  #ks-mancing-hud .ks-select-full { width: 100%; margin-bottom: 4px; }

  /* Chip spot ramai di kartu Sonar: tingkat kedalaman lewat data-tier + teks "30m · 5/5". */
  #ks-mancing-hud .ks-spots { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  #ks-mancing-hud .ks-spots-lbl { color: var(--kp-text-muted); font-size: 11px; font-weight: 700; flex-shrink: 0; }
  #ks-mancing-hud .ks-spots-list { display: flex; flex-wrap: wrap; gap: 4px; flex: 1; min-width: 0; }
  #ks-mancing-hud .ks-spot-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 5px;
    border: 1px solid var(--kp-line);
    background: var(--kp-raised);
    color: var(--kp-text-muted);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.35;
    white-space: nowrap;
  }
  #ks-mancing-hud .ks-spot-chip[data-tier="deep30"] { background: var(--kp-run-bg); border-color: var(--kp-run); color: var(--kp-run-text); }
  #ks-mancing-hud .ks-spot-chip[data-tier="deep25"] { background: var(--kp-info-bg); border-color: var(--kp-info); color: var(--kp-info-text); }

  /* Kepala riwayat (judul + total waktu aktif). */
  #ks-mancing-hud .ks-hist-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; flex-shrink: 0; }
  #ks-mancing-hud .ks-hist-title { color: var(--kp-text-muted); font-weight: 800; font-size: 11px; }
  #ks-mancing-hud .ks-hist-total { color: var(--kp-wait-text); font-size: 11px; font-weight: 700; }
  #ks-mancing-hud .ks-hist-empty { color: var(--kp-text-muted); font-weight: 600; font-size: 12px; text-align: center; padding: 14px 0; }
  #ks-mancing-hud .ks-hist-item > td.ks-hist-note { color: var(--kp-text); }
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
