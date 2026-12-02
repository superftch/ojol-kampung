// Entrypoint dunia halaman (manifest world: "MAIN", document_start). Tidak ada akses chrome.*;
// komunikasi dengan content script hanya lewat CustomEvent `ks_*` di window.
import { start as startGameBridge } from "../features/game-bridge/page.js";
import { start as startFutsalPage } from "../features/futsal/page.js";
import { start as startBerburuPage } from "../features/berburu/page.js";
import { start as startAirsoftPage } from "../features/airsoft/page.js";

startGameBridge();
startFutsalPage();
startBerburuPage();
startAirsoftPage();
