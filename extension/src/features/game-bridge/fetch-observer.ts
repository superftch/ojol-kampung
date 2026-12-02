// Pengamat fetch pasif: membungkus window.fetch halaman untuk membaca respons /api/pancing
// (umpan per lemparan, umpan dimakan/lepas/putus), /api/pancing/kru (log kru), dan /api/kantor.
// Request tidak diubah; janji fetch asli dikembalikan apa adanya.
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { fetchHookFlag, getInstance } from "./globals.ts";
import { isObj } from "./guards.ts";
import type { KruLog } from "./kru-log.ts";
import {
  classifyFetchRoute, classifyPancingResponse, createCastMemory, describeFetchCall, kruResponseMessage, parseJsonBody
} from "./pancing-fetch.ts";

interface ResponseLike { ok: boolean; status: number; clone(): { json(): Promise<unknown> } }

const isResponseLike = (v: unknown): v is ResponseLike => isObj(v) && typeof v.clone === "function";

function readJson(res: ResponseLike): Promise<unknown> {
  return res.clone().json();
}

export function installFetchObserver(life: Lifecycle, kruLog: KruLog): void {
  if (fetchHookFlag.get() || typeof window.fetch !== "function") return;
  fetchHookFlag.set(true);
  const origFetch = window.fetch;
  const mem = createCastMemory();
  let active = true;

  const observe = (fetchPromise: Promise<unknown>, input: unknown, init: unknown): void => {
    const { url, method } = describeFetchCall(input, init);
    const route = classifyFetchRoute(method, url);
    if (!route) return;
    const body = parseJsonBody(init);

    if (route === "pancing-kru") {
      // Catat aksi kru yang dikirim halaman game sendiri (mis. auto "turun" saat kapten hilang >12 dtk)
      const mi = getInstance("mancing");
      const m = isObj(mi) ? mi : null;
      kruLog("game-post", {
        aksi: body.aksi || null,
        id: body.id || body.teman || null,
        menumpang: Boolean(m && m.numpang),
        kaptenTerlihat: m ? Boolean(m.kaptenTerlihat) : null,
        kaptenHilangDetik: m && typeof m.kaptenHilangDetik === "number" ? Math.round(m.kaptenHilangDetik * 10) / 10 : null,
        hidden: document.hidden
      });
      fetchPromise.then((res) => {
        if (!isResponseLike(res)) return;
        readJson(res)
          .then((d) => kruLog("game-post-res", { aksi: body.aksi || null, status: res.status, pesan: kruResponseMessage(d) }))
          .catch(() => {});
      }).catch(() => {});
      return;
    }

    if (route === "kantor") {
      const action = String(body.action || "");
      fetchPromise.then((res) => {
        if (!isResponseLike(res)) return;
        readJson(res).catch(() => null).then((data) => {
          window.dispatchEvent(new CustomEvent("ks_kantor_api_event", {
            detail: { action, status: res.status, ok: Boolean(res.ok), data }
          }));
        }).catch(() => {});
      }).catch(() => {});
      return;
    }

    fetchPromise.then((res) => {
      if (!isResponseLike(res) || !res.ok) return;
      readJson(res).then((data) => {
        const { castStarted, baitLost } = classifyPancingResponse(body, data, mem);
        if (castStarted) window.dispatchEvent(new CustomEvent("ks_mancing_cast_started", { detail: castStarted }));
        if (baitLost) window.dispatchEvent(new CustomEvent("ks_mancing_bait_lost", { detail: baitLost }));
      }).catch(() => {});
    }).catch(() => {});
  };

  const wrapped = function (this: unknown, ...args: Parameters<typeof fetch>): Promise<Response> {
    const fetchPromise = Reflect.apply(origFetch, this, args) as Promise<Response>;
    if (active) {
      try {
        observe(fetchPromise, args[0], args[1]);
      } catch { /* pengamatan tidak boleh mengganggu request game */ }
    }
    return fetchPromise;
  };
  window.fetch = wrapped;

  life.add(() => {
    active = false;
    // Pulihkan fetch asli hanya bila belum dibungkus pihak lain; bila sudah, pembungkus jadi pass-through.
    if (window.fetch === wrapped) {
      window.fetch = origFetch;
      fetchHookFlag.set(false);
    }
  });
}
