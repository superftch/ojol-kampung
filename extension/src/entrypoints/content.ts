// Entrypoint content script (dunia terisolasi), dimuat di semua halaman game pada document_start.
// Next.js memakai navigasi SPA, jadi setiap fitur memeriksa path sendiri dan bangun/tidur sesuai rute.
//
// Setiap fitur mengekspor start(): mengimpor modul tidak menjalankan apa pun, jadi urutan boot
// terlihat di sini dan tes bisa memuat engine fitur tanpa efek samping. startAll mengisolasi
// kegagalan per fitur; stop gabungan tidak dipanggil di produksi (content script hidup selama halaman).
import { startAll } from "../shared/lifecycle.ts";
import { startHudResetResponder } from "../shared/hud-reset.ts";
import { startRunStateResponder } from "../shared/run-state.ts";
import { startThemeSync } from "../shared/theme.ts";
import { start as startPresence } from "../features/presence/content.ts";
import { start as startDivingHud } from "../features/diving/content.ts";
import { start as startMancing } from "../features/mancing/content.ts";
import { start as startOjol } from "../features/ojol/content.ts";
import { start as startKerja } from "../features/kerja/content.ts";
import { start as startKebutuhan } from "../features/kebutuhan/content.ts";
import { start as startMinigame } from "../features/minigame/content.ts";
import { start as startTpu } from "../features/tpu/content.ts";
import { start as startBerburu } from "../features/berburu/content.ts";
import { start as startFutsal } from "../features/futsal/content.ts";
import { start as startAirsoft } from "../features/airsoft/content.ts";
import { start as startToday } from "../features/today/content.ts";
import { start as startUsaha } from "../features/usaha/content.ts";
import { startWorkspace } from "../shared/workspace/shell.ts";

/**
 * Tema extension (chrome.storage.local, DESIGN-SYSTEM §2.3) → atribut `data-kp-theme` di
 * `<html>` halaman game. Hanya selektor extension yang membacanya; HUD yang sudah terpasang dan
 * yang dipasang kemudian langsung mengikuti tanpa dibangun ulang.
 */
function startTheme(): () => void {
  const storage = typeof chrome !== "undefined" ? chrome.storage : undefined;
  return startThemeSync({
    target: document.documentElement,
    storage: storage?.local,
    onChanged: storage?.onChanged,
    isVisible: () => document.visibilityState === "visible",
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }
  });
}

startAll([
  ["theme", startTheme],
  ["run-state", () => startRunStateResponder()],
  ["hud-reset", () => startHudResetResponder()],
  // R6.1: satu Unified Workspace per tab.
  ["workspace", () => startWorkspace()],
  // R7A.2: status harian di workspace Overview (dulu kartu Today di popup).
  ["today", startToday],
  ["presence", startPresence],
  ["diving", startDivingHud],
  ["mancing", startMancing],
  ["ojol", startOjol],
  ["kerja", startKerja],
  ["kebutuhan", startKebutuhan],
  ["minigame", startMinigame],
  ["tpu", startTpu],
  ["berburu", startBerburu],
  ["futsal", startFutsal],
  ["airsoft", startAirsoft],
  ["usaha", startUsaha]
]);
