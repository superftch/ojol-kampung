// Entrypoint dunia halaman (manifest world: "MAIN", document_start). Tidak ada akses chrome.*;
// komunikasi dengan content script hanya lewat CustomEvent `ks_*` di window.
import { startAll } from "../shared/lifecycle.ts";
import { start as startGameBridge } from "../features/game-bridge/page.ts";
import { start as startFutsalPage } from "../features/futsal/page.ts";
import { start as startBerburuPage } from "../features/berburu/page.ts";
import { start as startAirsoftPage } from "../features/airsoft/page.ts";
import { start as startGrafikPage } from "../features/grafik/page.ts";

startAll([
  ["game-bridge", startGameBridge],
  ["futsal-page", startFutsalPage],
  ["berburu-page", startBerburuPage],
  ["airsoft-page", startAirsoftPage],
  ["grafik-page", startGrafikPage]
]);
