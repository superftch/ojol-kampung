// KampungSebelah - Berburu: pemberitahuan workspace di luar /berburu. Menawarkan dua hutan buru; alur cek lokasi →
// tiket kapal/pesawat → tiba → buka hutan ada di shared/island-travel.ts. Hutan di pulau yang sama dibuka langsung.
import {
  createIslandTravel,
  mountTravelNotice,
  type TravelDeps,
  type TravelState
} from "../../shared/island-travel.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { FOREST_DESTINATIONS } from "./travel.ts";

export { errorMessage, resetTravelForTests } from "../../shared/island-travel.ts";

export const FOREST_NOTICE_TEXT = { chooseForest: "Choose a hunting forest" } as const;

/** Alur perjalanan dengan dua hutan buru sebagai tujuan. */
export function createForestTravel(
  deps: TravelDeps,
  onState: (s: TravelState) => void,
  opts?: { pollMs: number; maxWaitMs: number; now?: () => number }
) {
  return createIslandTravel(FOREST_DESTINATIONS, deps, onState, opts);
}

/** Pasang pemberitahuan hutan di `container` (workspace, di luar /berburu). */
export function mountForestNotice(container: HTMLElement, life: Lifecycle): void {
  mountTravelNotice(container, life, { destinations: FOREST_DESTINATIONS, heading: FOREST_NOTICE_TEXT.chooseForest });
}
