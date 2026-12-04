// Markup akun web ojol.jnck.pl di workspace: pemberitahuan di atas tab (onboarding, pairing, sesi kedaluwarsa)
// dan bagian Account di Settings › About. Murni (string HTML); pemasangan & aksi ada di shell.ts.
import { escapeHtml } from "../html.ts";
import { icon } from "../icons/icon.ts";
import {
  accountDisplayName, accountLabel, accountsNeedingSync, sessionLabel, WEB_TEXT, type WebAccountState
} from "../web-account.ts";

/** Aksi yang sedang berjalan (tombolnya aria-busy) dan pesan hasil terakhir. */
export interface WebUiStatus {
  busy: "connect" | "sync" | null;
  message: string | null;
  failed: boolean;
}

const btn = (action: string, label: string, opts: { primary?: boolean; busy?: boolean; iconName?: "refresh" | "open" | "close" } = {}): string =>
  `<button type="button" class="kp-btn kp-btn--sm${opts.primary ? " kp-btn--primary" : ""}${opts.iconName ? " kp-with-icon" : ""}" data-ws-action="${action}"` +
  `${opts.busy ? ' aria-busy="true" disabled' : ""}>${opts.iconName ? icon(opts.iconName, { size: "sm" }) : ""}${escapeHtml(label)}</button>`;

const messageLine = (ui: WebUiStatus): string =>
  ui.message ? `<div class="ks-hud__small ${ui.failed ? "ks-hud__tone-warn" : "ks-hud__tone-muted"}" role="status">${escapeHtml(ui.message)}</div>` : "";

function callout(tone: "info" | "warn", iconName: "info" | "warning", title: string, body: string, actions: string, extra = ""): string {
  const toneAttr = tone === "warn" ? ' data-tone="warn"' : "";
  return `<div class="kp-callout"${toneAttr}><span data-icon="${iconName}">${icon(iconName, { size: "sm" })}</span><div><b>${escapeHtml(title)}</b> ${body}` +
    `${extra}<div class="kp-callout__actions">${actions}</div></div></div>`;
}

/** Pemberitahuan di atas tab workspace; string kosong bila tidak ada yang perlu ditampilkan. */
export function webNoticeHtml(state: WebAccountState | null, ui: WebUiStatus): string {
  if (!state) return "";
  if (state.mode === "unset") {
    return callout("info", "info", WEB_TEXT.onboardTitle, escapeHtml(WEB_TEXT.onboardBody),
      btn("web-connect", WEB_TEXT.connect, { primary: true, busy: ui.busy === "connect" }) + btn("web-guest", WEB_TEXT.useGuest),
      messageLine(ui));
  }
  if (state.mode === "pairing" && state.pairing) {
    const { url } = state.pairing;
    // Kode pairing tidak ditulis ke DOM halaman: shell mengisinya di shadow root tertutup
    // (skrip halaman game tidak bisa membacanya lalu menyetujuinya dengan akun lain).
    return callout("info", "info", WEB_TEXT.pairTitle, escapeHtml(WEB_TEXT.pairBody),
      `<a class="kp-btn kp-btn--sm kp-btn--primary kp-with-icon" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${icon("open", { size: "sm" })}${escapeHtml(WEB_TEXT.pairOpen)}</a>` +
      btn("web-cancel", WEB_TEXT.cancel),
      `<div class="ks-hud__strong" data-ws-pair-code></div><div class="ks-hud__small ks-hud__tone-muted" role="status">${escapeHtml(WEB_TEXT.pairWaiting)}</div>`);
  }
  const stale = accountsNeedingSync(state);
  if (stale.length > 0) {
    const names = stale.map(accountDisplayName).join(", ");
    return callout("warn", "warning", WEB_TEXT.sessionTitle, escapeHtml(WEB_TEXT.sessionBody(names)),
      btn("web-sync", ui.busy === "sync" ? WEB_TEXT.syncing : WEB_TEXT.syncCookie, { primary: true, busy: ui.busy === "sync", iconName: "refresh" }),
      `<div class="ks-hud__small ks-hud__tone-muted">${escapeHtml(WEB_TEXT.sessionHint(state.user?.username ?? ""))}</div>${messageLine(ui)}`);
  }
  // Hasil aksi tanpa pemberitahuan lain (mis. sync berhasil, token dicabut) tetap terlihat di tempat.
  return ui.message ? messageLine(ui) : "";
}

/** Bagian Account di Settings › About. */
export function webAboutHtml(state: WebAccountState | null, ui: WebUiStatus): string {
  const label = state ? accountLabel(state) : "–";
  const verified = state?.mode === "linked" && state.user?.verified === true;
  const rows = [
    `<div class="ks-hud__row"><span class="ks-hud__small ks-hud__tone-muted">${WEB_TEXT.accountTitle}</span>` +
    `<span class="ks-hud__small${verified ? "" : " ks-hud__tone-muted"} kp-with-icon">${verified ? icon("success", { size: "sm" }) : ""}${escapeHtml(label)}</span></div>`
  ];
  if (state?.mode === "linked" && state.offline) rows.push(`<div class="ks-hud__small ks-hud__tone-warn">${WEB_TEXT.accountOffline}</div>`);
  if (state?.mode === "linked" && verified && state.accounts.length > 0) {
    rows.push(`<div class="ks-hud__small ks-hud__tone-muted">${WEB_TEXT.gameAccounts}</div>`);
    for (const a of state.accounts) {
      const warn = a.session === "expired";
      rows.push(`<div class="ks-hud__row"><span class="ks-hud__small">${escapeHtml(accountDisplayName(a))}</span>` +
        `<span class="ks-hud__small${warn ? " ks-hud__tone-warn" : " ks-hud__tone-muted"}">${escapeHtml(sessionLabel(a))}</span></div>`);
    }
  }
  if (state?.mode === "linked") rows.push(`<div>${btn("web-disconnect", WEB_TEXT.disconnect)}</div>`);
  else if (state && state.mode !== "pairing") rows.push(`<div>${btn("web-connect", WEB_TEXT.connect, { busy: ui.busy === "connect" })}</div>`);
  return rows.join("");
}
