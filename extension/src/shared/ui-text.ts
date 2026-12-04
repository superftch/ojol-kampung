// Kosakata UI bersama (English-first, docs/CONTENT-GUIDELINES.md): label state per kategori,
// kata kerja aksi, dan pola pesan umum. Teks khusus fitur tetap milik fiturnya (`*_TEXT`/`*_LABELS`
// di modul fitur). Objek berkunci biasa tanpa runtime i18n, jadi siap dilokalkan nanti.
// Nama game (Tas, Kulkas, Ojol, ...) dipertahankan apa adanya.

export type ExecutionState = "ready" | "running" | "waiting" | "paused" | "stopped" | "completed" | "failed";

export const EXECUTION_LABEL: Readonly<Record<ExecutionState, string>> = {
  ready: "Ready",
  running: "Running",
  waiting: "Waiting",
  paused: "Paused",
  stopped: "Stopped",
  completed: "Completed",
  failed: "Failed"
};

/** Configuration (setelan persisten). */
export const CONFIG_LABEL = { enabled: "Enabled", disabled: "Disabled" } as const;
export const configLabel = (enabled: boolean): string => (enabled ? CONFIG_LABEL.enabled : CONFIG_LABEL.disabled);

/** Connection (server lobby, presence). */
export type ConnectionState = "online" | "offline" | "connecting";
export const CONNECTION_LABEL: Readonly<Record<ConnectionState, string>> = {
  online: "Online",
  offline: "Offline",
  connecting: "Connecting"
};

/** Authentication (sesi game). */
export const AUTH_LABEL = { signedIn: "Signed in", signInRequired: "Sign-in required", signedOut: "Signed out" } as const;

/** R7A.2: HTTP 401/403 dari API game = sesi berakhir (bukan galat umum). Kode server mentah tidak pernah ditampilkan. */
export const isAuthStatus = (status: unknown): boolean => status === 401 || status === 403;

/** Kata kerja aksi kanonik (§2.3). Gunakan sesuai makna, bukan sekadar mirip. */
export const ACTION = {
  start: "Start",
  stop: "Stop",
  pause: "Pause",
  resume: "Resume",
  refresh: "Refresh",
  save: "Save",
  apply: "Apply",
  cancel: "Cancel",
  reset: "Reset",
  remove: "Remove",
  delete: "Delete",
  copy: "Copy",
  export: "Export",
  open: "Open",
  close: "Close",
  show: "Show",
  hide: "Hide"
} as const;

/** Pola pesan umum (§3). */
export const MESSAGE = {
  loading: "Loading…",
  unavailable: "Unavailable",
  signInRequired: "Sign-in required. Open KampungSebelah and sign in.",
  /** R7A.2: pengganti kode server mentah (mis. UNAUTHENTICATED) saat sesi game berakhir. */
  signedOut: "You're signed out of KampungSebelah. Sign in, then press Refresh.",
  /** "Couldn't load quota. Try again." — `what` tanpa path API/kode HTTP. */
  couldntLoad: (what: string): string => `Couldn't load ${what}. Try again.`,
  // R6.3B: the Start button and Ready status already say how to begin.
  noActivityYet: "No activity yet.",
  // Badge header = satu-satunya indikator "Ready" (R4: tanpa "Ready" ganda di baris status).
  readyPressStart: "Press Start to begin.",
  copiedLines: (count: number): string => `${count} ${count === 1 ? "line" : "lines"} copied`,
  copyFailed: "Couldn't copy. Try again.",
  exported: "Exported"
} as const;

export const UI_TEXT = {
  collapsePanel: "Collapse panel",
  expandPanel: "Expand panel",
  hidePanel: "Hide panel",
  hidePanelWhileRunning: "Hide panel — automation keeps running",
  confirmSellAll: (count: number): string => `Confirm: sell ${count} fish`,
  confirmEatAll: (count: number): string => `Confirm: eat ${count} fish`,
  confirmHint: "Press again to confirm",
  resetPanelPosition: (panel: string) => `Reset ${panel} panel position`,
  /** R6.2C: overlay yang tetap di layar game saat kontrolnya di workspace (mis. "Diving compass"). */
  resetOverlayPosition: (overlay: string) => `Reset ${overlay} position`,
  resetDone: "Position reset.",
  resetDeferred: "Position reset. It applies the next time the panel appears.",
  /** Settings › Appearance (R4). */
  themeSaveFailed: "Couldn't save the theme. Try again."
} as const;
