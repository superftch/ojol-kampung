// Utilitas jaringan untuk service worker (tidak dipakai di dunia halaman).

export const GAME_ORIGIN_RE = /^https:\/\/(?:www\.)?kampungsebelah\.com\//;

/** AbortSignal.timeout bila tersedia; tanpa itu fetch tetap berjalan tanpa batas waktu. */
export function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(ms)
    : undefined;
}

/** Sender adalah frame utama content script extension ini di URL yang cocok. */
export function isOwnTopFrame(sender: chrome.runtime.MessageSender, urlRe: RegExp): boolean {
  return sender.id === chrome.runtime.id && sender.frameId === 0 && urlRe.test(sender.url ?? "");
}
