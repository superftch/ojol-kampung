// Entrypoint content script (dunia terisolasi), dimuat di semua halaman game pada document_start.
// Next.js memakai navigasi SPA, jadi setiap fitur memeriksa path sendiri dan bangun/tidur sesuai rute.
//
// Setiap fitur mengekspor start(): mengimpor modul tidak menjalankan apa pun, jadi urutan boot
// terlihat di sini dan tes bisa memuat engine fitur tanpa efek samping.
import { start as startPresence } from "../features/presence/content.js";
import { start as startDivingHud } from "../features/diving/content.js";
import { start as startMancing } from "../features/mancing/content.js";
import { start as startOjol } from "../features/ojol/content.js";
import { start as startKerja } from "../features/kerja/content.js";
import { start as startKebutuhan } from "../features/kebutuhan/content.js";
import { start as startMinigame } from "../features/minigame/content.js";
import { start as startTpu } from "../features/tpu/content.js";
import { start as startBerburu } from "../features/berburu/content.js";
import { start as startFutsal } from "../features/futsal/content.js";
import { start as startAirsoft } from "../features/airsoft/content.js";

startPresence();
startDivingHud();
startMancing();
startOjol();
startKerja();
startKebutuhan();
startMinigame();
startTpu();
startBerburu();
startFutsal();
startAirsoft();
