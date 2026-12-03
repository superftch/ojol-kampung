// Jembatan setelan grafik (dunia terisolasi): membaca pilihan popup dari chrome.storage.local dan
// meneruskannya ke pengatur render di dunia halaman lewat event ks_grafik_config. Permintaan ulang
// dari halaman (ks_grafik_request) dijawab dari cache tanpa memanggil chrome.*.
import { startFeature } from "../../shared/lifecycle.ts";
import {
  DEFAULT_GRAFIK_CONFIG, GRAFIK_AFK_KEY, GRAFIK_MODE_KEY, GRAFIK_STORAGE_KEYS, readStoredGrafikConfig,
  type GrafikConfig
} from "./engine.ts";

export function start() {
  return startFeature((life) => {
    let cfg: GrafikConfig = DEFAULT_GRAFIK_CONFIG;

    const send = (): void => {
      window.dispatchEvent(new CustomEvent("ks_grafik_config", { detail: { mode: cfg.mode, afk: cfg.afk } }));
    };
    const apply = (next: GrafikConfig): void => {
      cfg = next;
      send();
    };

    life.listen(window, "ks_grafik_request", () => send());

    const storage = chrome.storage?.local;
    if (!storage) return;
    storage.get([...GRAFIK_STORAGE_KEYS], (res) => {
      if (life.disposed) return;
      apply(readStoredGrafikConfig(res));
    });

    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area !== "local" || !GRAFIK_STORAGE_KEYS.some((k) => k in changes)) return;
      const merged: Record<string, unknown> = { [GRAFIK_MODE_KEY]: cfg.mode, [GRAFIK_AFK_KEY]: cfg.afk };
      for (const key of GRAFIK_STORAGE_KEYS) {
        const change = changes[key];
        if (change) merged[key] = change.newValue;
      }
      apply(readStoredGrafikConfig(merged));
    };
    chrome.storage.onChanged.addListener(onChanged);
    life.add(() => chrome.storage.onChanged.removeListener(onChanged));
  });
}
