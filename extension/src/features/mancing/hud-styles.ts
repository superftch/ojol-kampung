// Gaya HUD Auto-Mancing (Slate Carbon + Seafoam Mint). Presentasi saja: tanpa state dan tanpa
// logika fitur. Dipasang sekali per dokumen.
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
    background: rgba(255, 255, 255, 0.015);
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-status-card {
    background: var(--hud-surface);
    border: 1px solid transparent;
    border-radius: 10px;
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
  #ks-mancing-hud .ks-protection-status [data-state="active"] { color: #4ade80; }
  #ks-mancing-hud .ks-protection-status [data-state="failed"] { color: #fca5a5; }
  #ks-mancing-hud .ks-protection-status [data-state="pending"] { color: #fde68a; }
  #ks-mancing-hud .ks-hero-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-lastone-btn {
    display: none;
    padding: 7px 10px;
    border: 1px solid rgba(251, 191, 36, 0.45);
    background: rgba(251, 191, 36, 0.12);
    color: #fde68a;
    border-radius: 8px;
    cursor: pointer;
    font-size: 12px;
    font-weight: 800;
    white-space: nowrap;
    flex-shrink: 0;

  }
  #ks-mancing-hud .ks-lastone-btn:hover {
    background: rgba(251, 191, 36, 0.22);
    border-color: #fbbf24;
  }
  #ks-mancing-hud .ks-lastone-btn[data-armed="true"] {
    background: var(--hud-warning-bg);
    border-color: var(--hud-warning);
    color: var(--hud-warning);

  }
  #ks-mancing-hud .ks-plan-alert {
    display: none;
    margin-top: 6px;
    padding: 6px 8px;
    border-radius: 8px;
    background: rgba(251, 191, 36, 0.12);
    border: 1px solid rgba(251, 191, 36, 0.4);
    color: #fde68a;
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
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }
  #ks-mancing-hud .ks-bar-fill {
    height: 100%;
    width: 0%;
    border-radius: 999px;

  }
  #ks-mancing-hud .ks-tabs-wrap {
    padding: 7px 11px;
    background: var(--hud-ground);
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-tabs {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3px;
    padding: 3px;
    border-radius: 10px;
    background: var(--hud-surface);
    border: 1px solid transparent;
  }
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
    background: var(--hud-surface);
    border: 1px solid rgba(255, 255, 255, 0.06);
    font-size: 12px;
    cursor: pointer;
  }
  #ks-mancing-hud .ks-ikan-row:hover {
    border-color: var(--hud-control);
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
    background: var(--hud-surface);
    border: 1px solid transparent;
    border-radius: 10px;
    padding: 6px 8px;
    margin-bottom: 6px;
  }
  #ks-mancing-hud .ks-sec-hd {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 12px;
    font-weight: 800;
    color: var(--hud-muted);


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
    background: var(--hud-surface);
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 5px 6px;
    text-align: center;
  }
  #ks-mancing-hud .ks-kpi-clickable {
    cursor: pointer;

  }
  #ks-mancing-hud .ks-kpi-clickable:hover {
    border-color: var(--hud-control);
    background: var(--hud-hover);
  }
  #ks-mancing-hud .ks-kpi-lbl {
    font-size: 12px;
    color: var(--hud-muted);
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
    color: var(--hud-muted);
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
    color: var(--hud-muted);
    flex-shrink: 0;
  }
  #ks-mancing-hud .ks-info-val {
    color: #f3f4f6;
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
    border-radius: 8px;
    background: var(--hud-surface);
    border: 1px solid transparent;
    cursor: pointer;

  }
  #ks-mancing-hud .ks-today-strip:hover {
    border-color: var(--hud-control);
    background: var(--hud-hover);
  }
  #ks-mancing-hud .ks-chk-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 8px;
    font-size: 12px;
    color: #e5e7eb;
  }
  #ks-mancing-hud .ks-chk {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    padding: 4px 6px;
    border-radius: 6px;
    background: var(--hud-surface);
    border: 1px solid rgba(255, 255, 255, 0.07);

  }
  #ks-mancing-hud .ks-chk:hover {
    background: var(--hud-hover);
    border-color: var(--hud-control);
  }
  #ks-mancing-hud .ks-chk input {
    margin: 0;
    accent-color: #e4e4e4;
    cursor: pointer;
  }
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
    color: #f3f4f6;
  }
  #ks-mancing-hud .ks-hist-head th {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 3px 6px 4px;
    background: var(--hud-surface);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 12px;
    font-weight: 700;


    color: var(--hud-muted);
    user-select: none;
    text-align: left;
  }
  #ks-mancing-hud .ks-hist-head th:not(:last-child),
  #ks-mancing-hud .ks-hist-item td:not(:last-child) {
    border-right: 1px solid rgba(255, 255, 255, 0.1);
  }
  #ks-mancing-hud .ks-hist-item td {
    padding: 3px 6px;
    background: var(--hud-surface);
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  }
  #ks-mancing-hud .ks-hist-item td:first-child {
    border-left: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 6px 0 0 6px;
  }
  #ks-mancing-hud .ks-hist-item td:last-child {
    border-right: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 0 6px 6px 0;
  }
  #ks-mancing-hud .ks-hist-item[data-loss="true"] td {
    background: rgba(248, 113, 113, 0.08);
    border-top-color: rgba(248, 113, 113, 0.2);
    border-bottom-color: rgba(248, 113, 113, 0.2);
  }
  #ks-mancing-hud .ks-hist-item[data-loss="true"] td:first-child {
    border-left-color: rgba(248, 113, 113, 0.2);
  }
  #ks-mancing-hud .ks-hist-item[data-loss="true"] td:last-child {
    border-right-color: rgba(248, 113, 113, 0.2);
  }
  #ks-mancing-hud .ks-h-time {
    color: #99f6e4;
    font-weight: 600;
    text-align: center;
  }
  #ks-mancing-hud .ks-h-wait {
    color: #fde68a;
    font-weight: 600;
    text-align: center;
  }
  #ks-mancing-hud .ks-h-bait {
    color: #d1d5db;
  }
  #ks-mancing-hud .ks-h-name {
    font-weight: 700;
  }
  #ks-mancing-hud .ks-h-weight {
    color: var(--hud-muted);
    text-align: right;
  }
  #ks-mancing-hud .ks-h-sell {
    color: #fbbf24;
    text-align: right;
  }
  #ks-mancing-hud .ks-h-profit {
    font-weight: 700;
    text-align: right;
  }
  #ks-mancing-hud .ks-h-act {
    font-weight: 700;
    text-align: right;
  }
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
    border-right: 2px solid rgba(156, 163, 175, 0.45);
    border-bottom: 2px solid rgba(156, 163, 175, 0.45);
    border-radius: 0 0 2px 0;
  }
  #ks-mancing-hud .ks-resize-se:hover::after {
    border-color: #2dd4bf;
  }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar { width: 5px; height: 5px; }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-track { background: rgba(255, 255, 255, 0.03); }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-thumb { background: rgba(45, 212, 191, 0.28); border-radius: 999px; }
  #ks-mancing-hud .ks-scroll::-webkit-scrollbar-corner { background: transparent; }
  #ks-mancing-hud .ks-live-pill[data-last-one="true"] { color: var(--hud-warning); }
  #ks-mancing-hud .ks-tab-btn {
    background: transparent;
    border-color: transparent;
    color: var(--hud-muted);
    padding-inline: 4px;
  }
  #ks-mancing-hud .ks-tab-btn:hover { background: var(--hud-hover); }
  #ks-mancing-hud .ks-tab-btn[aria-selected="true"] {
    background: var(--hud-raised);
    color: var(--hud-text);
  }
  #ks-mancing-hud .ks-hero-row { flex-wrap: wrap; }
  #ks-mancing-hud .ks-hero-info { flex-basis: 172px; }
  #ks-mancing-hud .ks-scroll { overscroll-behavior: contain; }

  /* Token warna khusus Mancing (aksen Seafoam Mint) di atas token --hud-* bersama. */
  #ks-mancing-hud {
    --mancing-teal: #2dd4bf;
    --mancing-mint: #5eead4;
    --mancing-ice: #67e8f9;
    --mancing-soft: #d1d5db;
    --mancing-ok-soft: #86efac;
    --mancing-warn-soft: #fde68a;
    --mancing-sky: #60a5fa;
    --mancing-sky-soft: #93c5fd;
    --mancing-loss: #f87171;
  }

  /* Tata letak markup HUD (pengganti inline style). */
  #ks-mancing-hud .ks-content { display: flex; flex-direction: column; overflow: hidden; flex: 1; }
  #ks-mancing-hud .ks-tabs--5 { grid-template-columns: repeat(5, 1fr); }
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
  #ks-mancing-hud .ks-rule { padding-top: 6px; border-top: 1px solid rgba(255, 255, 255, 0.08); }
  #ks-mancing-hud .ks-rule-sm { margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.06); }

  /* Tipografi berulang. */
  #ks-mancing-hud .ks-fs-12 { font-size: 12px; }
  #ks-mancing-hud .ks-sec-title {
    font-weight: 800;
    color: var(--mancing-mint);
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  #ks-mancing-hud .ks-status-title { font-size: 12px; font-weight: 800; color: var(--mancing-teal); overflow-wrap: anywhere; }
  #ks-mancing-hud .ks-status-detail { font-size: 12px; color: var(--hud-muted); margin-top: 2px; line-height: 1.3; overflow-wrap: anywhere; }
  #ks-mancing-hud .ks-reel-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--hud-muted); margin-bottom: 3px; }
  #ks-mancing-hud .ks-aux { font-size: 12px; color: var(--hud-muted); }
  #ks-mancing-hud .ks-aux--semibold { font-weight: 600; }
  #ks-mancing-hud .ks-aux--bold { font-weight: 700; }
  #ks-mancing-hud .ks-note { font-size: 12px; color: var(--hud-muted); line-height: 1.35; }
  #ks-mancing-hud .ks-plan-line { margin-top: 5px; padding-top: 5px; border-top: 1px solid rgba(255, 255, 255, 0.07); line-height: 1.4; }
  #ks-mancing-hud .ks-soft { font-size: 12px; color: var(--mancing-soft); }
  #ks-mancing-hud .ks-kv-val { color: var(--hud-text); font-size: 12px; text-align: right; }
  #ks-mancing-hud .ks-mini-tag { font-size: 11px; font-weight: 700; }
  #ks-mancing-hud .ks-mini-tag--light { font-weight: 600; }
  #ks-mancing-hud .ks-sep-bar { color: var(--hud-muted); opacity: 0.6; font-size: 12px; }
  #ks-mancing-hud .ks-empty { color: var(--hud-muted); font-size: 12px; text-align: center; padding: 8px 0; }
  #ks-mancing-hud .ks-chk-hint { font-size: 12px; color: var(--mancing-mint); opacity: 0.9; }
  #ks-mancing-hud .ks-footer-hint { font-size: 12px; color: var(--hud-muted); opacity: 0.75; text-align: center; padding-top: 2px; }
  #ks-mancing-hud .ks-action-status {
    font-size: 12px;
    font-weight: 700;
    margin-bottom: 6px;
    padding: 5px 7px;
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  /* Kontrol. */
  #ks-mancing-hud .ks-btn-seg { padding: 5px 8px; font-size: 12px; }
  #ks-mancing-hud .ks-btn-compact { padding: 3px 8px; font-size: 12px; }
  #ks-mancing-hud .ks-btn-xs { padding: 2px 6px; font-size: 11px; }
  #ks-mancing-hud .ks-btn-solid { color: #fff; font-weight: 700; padding: 4px 8px; font-size: 11px; }
  #ks-mancing-hud .ks-btn-solid--host { background: #0284c7; }
  #ks-mancing-hud .ks-btn-solid--join { background: #059669; }
  #ks-mancing-hud .ks-btn-ghost-wide { margin-top: 6px; width: 100%; padding: 4px 6px; font-size: 11px; opacity: 0.75; }
  #ks-mancing-hud .ks-code-input { flex: 1; min-width: 0; padding: 3px 6px; font-size: 11px; text-transform: uppercase; }
  #ks-mancing-hud .ks-num-sm { width: 52px; text-align: right; padding: 3px 5px; font-size: 12px; }
  #ks-mancing-hud .ks-num-md { width: 68px; text-align: right; }
  #ks-mancing-hud .ks-select-full { width: 100%; margin-bottom: 4px; }
  #ks-mancing-hud .ks-bar-fill--ok { background: var(--hud-success); }
  #ks-mancing-hud .ks-bar-fill--teal { background: var(--mancing-teal); }

  /* Nada warna (setelah aturan komponen agar menang pada spesifisitas sama; JS boleh menimpa inline). */
  #ks-mancing-hud .ks-tone-text { color: var(--hud-text); }
  #ks-mancing-hud .ks-tone-soft { color: var(--mancing-soft); }
  #ks-mancing-hud .ks-tone-muted { color: var(--hud-muted); }
  #ks-mancing-hud .ks-tone-ok { color: var(--hud-success); }
  #ks-mancing-hud .ks-tone-ok-soft { color: var(--mancing-ok-soft); }
  #ks-mancing-hud .ks-tone-warn { color: var(--hud-warning); }
  #ks-mancing-hud .ks-tone-warn-soft { color: var(--mancing-warn-soft); }
  #ks-mancing-hud .ks-tone-danger { color: var(--hud-danger); }
  #ks-mancing-hud .ks-tone-loss { color: var(--mancing-loss); }
  #ks-mancing-hud .ks-tone-teal { color: var(--mancing-teal); }
  #ks-mancing-hud .ks-tone-mint { color: var(--mancing-mint); }
  #ks-mancing-hud .ks-tone-ice { color: var(--mancing-ice); }
  #ks-mancing-hud .ks-tone-sky { color: var(--mancing-sky); }
  #ks-mancing-hud .ks-tone-sky-soft { color: var(--mancing-sky-soft); }
`;

/** Pasang <style> HUD sekali per dokumen. */
export function ensureMancingHudStyles(doc: Document = document): void {
  if (doc.getElementById(MANCING_HUD_STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = MANCING_HUD_STYLE_ID;
  style.textContent = MANCING_HUD_CSS;
  doc.head.appendChild(style);
}
