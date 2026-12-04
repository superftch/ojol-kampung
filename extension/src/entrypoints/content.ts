// Entrypoint content script (dunia terisolasi), dimuat di semua halaman game pada document_start.
// Next.js memakai navigasi SPA, jadi setiap fitur memeriksa path sendiri dan bangun/tidur sesuai rute.
//
// Setiap fitur mengekspor start(): mengimpor modul tidak menjalankan apa pun, jadi urutan boot
// terlihat di sini dan tes bisa memuat engine fitur tanpa efek samping. startAll mengisolasi
// kegagalan per fitur; stop gabungan tidak dipanggil di produksi (content script hidup selama halaman).
import { startAll } from "../shared/lifecycle.ts";
import { startHudResetResponder } from "../shared/hud-reset.ts";
import { startRunStateResponder } from "../shared/run-state.ts";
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

startAll([
  ["run-state", () => startRunStateResponder()],
  ["hud-reset", () => startHudResetResponder()],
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
  ["airsoft", startAirsoft]
]);
