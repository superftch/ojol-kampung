import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";

test("clampPanelWidth clamps wide mode to viewport while preserving 380px default", async () => {
  const dockMod = await import("../src/shared/workspace/dock.ts");
  assert.equal(dockMod.PANEL_WIDTH, 380);
  assert.equal(dockMod.PANEL_WIDE_WIDTH, 560);
  assert.equal(dockMod.clampPanelWidth(false, 1440), 380);
  assert.equal(dockMod.clampPanelWidth(true, 1440), 560);
  assert.equal(dockMod.clampPanelWidth(true, 600), 512);
  assert.equal(dockMod.clampPanelWidth(true, 390), 380);
});

test("WorkspaceHost notifies listeners on setPanelWide and anchorPanel uses wide width", async () => {
  const hostMod = await import("../src/shared/workspace/host.ts");
  const placement = await import("../src/shared/workspace/placement.ts");

  const host = hostMod.createWorkspaceHost();
  let changes = 0;
  const off = host.onPanelWideChange(() => { changes++; });
  assert.equal(host.isPanelWide(), false);
  host.setPanelWide(true);
  assert.equal(host.isPanelWide(), true);
  assert.equal(changes, 1);
  host.setPanelWide(true);
  assert.equal(changes, 1);

  const placed = placement.anchorPanel(
    { left: 1380, top: 200, width: 44, height: 44 },
    "right",
    560,
    { width: 1440, height: 900 },
    20,
    10,
    null,
    []
  );
  assert.equal(placed.width, 560);
  assert.equal(placed.left, 1380 - 10 - 560);

  off();
  host.setPanelWide(false);
  assert.equal(changes, 1);
});

test("overlayObstacles respects wide workspace sheet when expanded", () => {
  const doc = {
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById(id) {
      if (id === "ks-ws-dock") {
        return { getBoundingClientRect: () => ({ left: 1380, top: 200, width: 44, height: 44 }) };
      }
      if (id === "ks-workspace") {
        return { getBoundingClientRect: () => ({ left: 810, top: 20, width: 560, height: 500 }) };
      }
      return null;
    }
  };
  const overlay = runModule("shared/workspace/overlay.ts", {
    window: { innerWidth: 1440, innerHeight: 900 },
    document: doc
  });
  const res = overlay.overlayObstacles(doc, { width: 1440, height: 900 });
  const sheetObstacle = res.obstacles.find((o) => o.width === 560);
  assert.ok(sheetObstacle, "expected 560px workspace obstacle");
});
