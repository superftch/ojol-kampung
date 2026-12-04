// Indikator & sinkronisasi proteksi tab mancing (anti-sleep / anti-reload) dengan service worker.
//
// State dimiliki objek yang dibuat createProtectionSync(): permintaan aktif, id permintaan terakhir
// (respons dari sesi yang sudah dihentikan diabaikan), dan hasil per proteksi. Dependensi
// (pencari elemen, pengirim pesan) disuntikkan sehingga perilakunya bisa diuji tanpa browser.

export type ProtectionState = "idle" | "pending" | "active" | "failed";

/** R6.3B: On/Off reads plainer than Active/Inactive next to "Keep awake" / "Keep tab loaded" (same meaning). */
export const PROTECTION_LABELS: Readonly<Record<ProtectionState, string>> = {
  idle: "Off",
  pending: "Checking…",
  active: "On",
  failed: "Failed"
};

/** Id elemen indikator di HUD untuk tiap proteksi. */
export const PROTECTION_INDICATORS = {
  antiSleep: "ks-mancing-anti-sleep",
  antiReload: "ks-mancing-anti-reload"
} as const;

type ProtectionKey = keyof typeof PROTECTION_INDICATORS;
type ProtectionStatus = Partial<Record<ProtectionKey, boolean>>;

interface IndicatorElement {
  dataset: DOMStringMap;
  textContent: string | null;
}

export interface ProtectionDeps {
  getElement(id: string): IndicatorElement | null;
  /** Kirim ks_mancing_protection ke service worker; boleh menolak. */
  requestProtection(active: boolean): Promise<unknown>;
  warn?(message: string, error: unknown): void;
}

/** Status tampilan satu indikator dari permintaan aktif dan hasil proteksinya. */
export function protectionIndicatorState(requested: boolean, applied: boolean | undefined): ProtectionState {
  if (applied === true) return "active";
  if (applied === false) return "failed";
  return requested ? "pending" : "idle";
}

export function createProtectionSync(deps: ProtectionDeps) {
  let requested = false;
  let requestId = 0;
  let status: ProtectionStatus = {};

  function render(): void {
    for (const key of Object.keys(PROTECTION_INDICATORS) as ProtectionKey[]) {
      const indicator = deps.getElement(PROTECTION_INDICATORS[key]);
      if (!indicator) continue;
      const state = protectionIndicatorState(requested, status[key]);
      if (indicator.dataset.state === state) continue;
      indicator.dataset.state = state;
      indicator.textContent = PROTECTION_LABELS[state];
    }
  }

  /** Minta proteksi aktif/nonaktif; respons dari permintaan yang sudah tergantikan diabaikan. */
  async function sync(active: boolean): Promise<void> {
    if (active === requested) return;
    requested = active;
    const id = ++requestId;
    status = {};
    render();

    let reply: unknown;
    try {
      reply = await deps.requestProtection(active);
    } catch (error) {
      deps.warn?.("[AutoMancing] Gagal menghubungi extension:", error);
    }
    if (!active || id !== requestId) return;

    const r = (reply && typeof reply === "object" ? reply : {}) as Record<string, unknown>;
    status = { antiSleep: r.antiSleep === true, antiReload: r.antiReload === true };
    render();
  }

  return { render, sync };
}
