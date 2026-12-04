// Jawab permintaan "reset posisi HUD" dari popup di tab game (tab HUD popup, docs/UX-GUIDELINES.md
// §3.2). Memakai jalur reset makeDraggable (sama dengan dobel-klik header). Hanya pengirim dari
// extension ini dan kunci posisi terdaftar yang diterima.
import { resetHudPositions } from "./draggable.ts";
import { parseResetHudPositions } from "./hud-registry.ts";
import type { RuntimeLike } from "./run-state.ts";

export function startHudResetResponder(
  runtime: RuntimeLike | undefined = typeof chrome !== "undefined" ? chrome.runtime : undefined,
  reset: (keys: readonly string[]) => number = resetHudPositions
): () => void {
  const onMessage = runtime?.onMessage;
  if (!onMessage) return () => {};
  const listener = (msg: unknown, sender: { id?: string }, respond: (res: unknown) => void): void => {
    if (sender?.id !== runtime.id) return;
    const keys = parseResetHudPositions(msg);
    if (!keys) return;
    respond({ moved: reset(keys) });
  };
  onMessage.addListener(listener);
  return () => onMessage.removeListener(listener);
}
