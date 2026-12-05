import {
  parseRuntimeRequest,
  type RequestOf,
  type RuntimeRequestType,
  type RuntimeResponseMap
} from "./contract.ts";

export type Sender = chrome.runtime.MessageSender;

export interface Handler<T extends RuntimeRequestType> {
  /** Aturan kepercayaan sender untuk tipe ini. */
  accepts(request: RequestOf<T>, sender: Sender): boolean;
  /** Respons untuk sender yang ditolak. Tanpa ini pesan diabaikan tanpa respons. */
  rejected?: RuntimeResponseMap[T];
  handle(request: RequestOf<T>, sender: Sender): RuntimeResponseMap[T] | Promise<RuntimeResponseMap[T]>;
}

export type HandlerTable = { [T in RuntimeRequestType]: Handler<T> };

type SendResponse = (response: unknown) => void;

/**
 * Listener chrome.runtime.onMessage. Mengembalikan true hanya bila respons dikirim asinkron
 * (kanal pesan tetap terbuka); undefined berarti pesan diabaikan.
 */
export function createMessageListener(handlers: HandlerTable) {
  return (message: unknown, sender: Sender, sendResponse: SendResponse): boolean | undefined => {
    const request = parseRuntimeRequest(message);
    if (!request) return undefined;
    switch (request.type) {
      case "ks_diving_get_config":
        return run(handlers.ks_diving_get_config, request, sender, sendResponse);
      case "ks_diving_track_open":
        return run(handlers.ks_diving_track_open, request, sender, sendResponse);
      case "ks_diving_get_stats":
        return run(handlers.ks_diving_get_stats, request, sender, sendResponse);
      case "ks_berburu_get_config":
        return run(handlers.ks_berburu_get_config, request, sender, sendResponse);
      case "ks_kerja_get_bank_angka":
        return run(handlers.ks_kerja_get_bank_angka, request, sender, sendResponse);
      case "ks_futsal_upload_log":
        return run(handlers.ks_futsal_upload_log, request, sender, sendResponse);
      case "ks_mancing_lobby_req":
        return run(handlers.ks_mancing_lobby_req, request, sender, sendResponse);
      case "ks_mancing_protection":
        return run(handlers.ks_mancing_protection, request, sender, sendResponse);
      case "ks_extension_latest":
        return run(handlers.ks_extension_latest, request, sender, sendResponse);
      case "ks_web_account":
        return run(handlers.ks_web_account, request, sender, sendResponse);
      case "ks_kebutuhan_remote":
        return run(handlers.ks_kebutuhan_remote, request, sender, sendResponse);
    }
  };
}

function run<T extends RuntimeRequestType>(
  handler: Handler<T>,
  request: RequestOf<T>,
  sender: Sender,
  sendResponse: SendResponse
): boolean | undefined {
  if (!handler.accepts(request, sender)) {
    if (handler.rejected === undefined) return undefined;
    sendResponse(handler.rejected);
    return false;
  }
  let result: RuntimeResponseMap[T] | Promise<RuntimeResponseMap[T]>;
  try {
    result = handler.handle(request, sender);
  } catch (error) {
    console.warn(`[KS] Handler ${request.type} gagal:`, error);
    sendResponse(null);
    return false;
  }
  if (!isPromiseLike(result)) {
    sendResponse(result);
    return false;
  }
  result.then(sendResponse, (error: unknown) => {
    console.warn(`[KS] Handler ${request.type} gagal:`, error);
    sendResponse(null);
  });
  return true;
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}
