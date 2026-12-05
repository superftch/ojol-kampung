// Entrypoint service worker. Semua listener dipasang sinkron di top level agar event yang
// membangunkan worker tidak terlewat (siklus hidup MV3). State penting ada di chrome.storage.
import { KEBUTUHAN_RELAY_PORT, LOBBY_WS_PORT } from "../core/messaging/contract.ts";
import { createMessageListener } from "../core/messaging/router.ts";
import { latestVersionHandler } from "../core/update-check.ts";
import { webAccountHandler } from "../core/web-account.ts";
import { berburuConfigHandler } from "../features/berburu/background.ts";
import { divingConfigHandler, divingStatsHandler, divingTrackOpenHandler } from "../features/diving/background.ts";
import { futsalUploadHandler } from "../features/futsal/background.ts";
import {
  handleKebutuhanRelayPort,
  kebutuhanRemoteHandler,
  registerKebutuhanRelayListeners
} from "../features/kebutuhan/background.ts";
import { kerjaBankAngkaHandler } from "../features/kerja/background.ts";
import {
  handleLobbyPort,
  lobbyRequestHandler,
  mancingProtectionHandler,
  registerTabLifecycleListeners
} from "../features/mancing/background.ts";

chrome.runtime.onMessage.addListener(createMessageListener({
  ks_diving_get_config: divingConfigHandler,
  ks_diving_track_open: divingTrackOpenHandler,
  ks_diving_get_stats: divingStatsHandler,
  ks_berburu_get_config: berburuConfigHandler,
  ks_kerja_get_bank_angka: kerjaBankAngkaHandler,
  ks_futsal_upload_log: futsalUploadHandler,
  ks_mancing_lobby_req: lobbyRequestHandler,
  ks_mancing_protection: mancingProtectionHandler,
  ks_extension_latest: latestVersionHandler,
  ks_web_account: webAccountHandler,
  ks_kebutuhan_remote: kebutuhanRemoteHandler
}));

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === LOBBY_WS_PORT) handleLobbyPort(port);
  else if (port.name === KEBUTUHAN_RELAY_PORT) handleKebutuhanRelayPort(port);
});

registerTabLifecycleListeners();
registerKebutuhanRelayListeners();
