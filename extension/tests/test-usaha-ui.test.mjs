import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };
const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => "" });

function makeInteractiveContainer() {
  const listeners = new Map();
  const children = new Map();
  const makeNode = (id, attrs = {}, dataset = {}) => {
    const nodeListeners = new Map();
    return {
      id,
      attrs: { ...attrs },
      dataset: { ...dataset },
      tabIndex: 0,
      value: attrs.value ?? "",
      disabled: false,
      hidden: false,
      textContent: "",
      addEventListener(type, fn) {
        const set = nodeListeners.get(type) ?? new Set();
        set.add(fn);
        nodeListeners.set(type, set);
      },
      removeEventListener(type, fn) {
        nodeListeners.get(type)?.delete(fn);
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      removeAttribute(k) { delete this.attrs[k]; },
      getAttribute(k) { return this.attrs[k] ?? null; },
      focus() {},
      dispatchKey(key) {
        const ev = { key, preventDefault() {}, stopPropagation() {} };
        for (const fn of [...(nodeListeners.get("keydown") ?? [])]) fn(ev);
      }
    };
  };

  let html = "";
  const root = {
    dataset: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    set innerHTML(v) {
      html = String(v);
      children.clear();
      for (const m of html.matchAll(/id="(ks-usaha-[^"]+)"/g)) {
        children.set(m[1], makeNode(m[1]));
      }
    },
    get innerHTML() { return html; },
    querySelector(sel) {
      const m = /^#([\w-]+)$/.exec(sel);
      return m ? children.get(m[1]) ?? null : null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    contains: () => true,
    triggerClick(dataset, value = "") {
      const target = {
        dataset: { ...dataset },
        value,
        closest: () => target
      };
      const ev = { target, preventDefault() {}, stopPropagation() {} };
      for (const fn of [...(listeners.get("click") ?? [])]) fn(ev);
    },
    triggerInput(id, value) {
      const target = { id, value, dataset: {} };
      const ev = { target };
      for (const fn of [...(listeners.get("input") ?? [])]) fn(ev);
    },
    triggerChange(id, value, dataset = {}) {
      const target = { id, value, dataset: { ...dataset } };
      const ev = { target };
      for (const fn of [...(listeners.get("change") ?? [])]) fn(ev);
    }
  };

  return { root, children, listeners };
}

test("mountUsahaWorkspaceView renders loading, error, empty, and business tabs with armed upgrade & wide toggle", async () => {
  const { mountUsahaWorkspaceView } = await import("../src/features/usaha/hud.ts");
  const lifecycle = await import("../src/shared/lifecycle.ts");
  const { root, children, listeners } = makeInteractiveContainer();

  let nowMs = 1000;
  const calls = [];
  const baseModel = {
    loading: true,
    signedOut: false,
    error: null,
    busyKey: null,
    actionStatus: null,
    summary: null,
    businesses: [],
    houseCatalog: [],
    businessCatalog: [],
    skillTracks: [],
    wide: false,
    subTab: "businesses",
    filter: "all",
    query: "",
    sort: "tahap_asc",
    showAllTypes: false,
    expandGroup: "all",
    expandedUpgradeId: null,
    collectReady: null,
    bahanScan: {
      scanning: false, done: 0, total: 0, loaded: false, error: null,
      producers: [], buyers: [], bulkTargetBps: 8000
    },
    expandedBuyerKey: null
  };

  const life = lifecycle.createLifecycle();
  const view = mountUsahaWorkspaceView(root, life, {
    now: () => nowMs,
    onRefresh: () => calls.push(["refresh"]),
    onToggleWide: () => calls.push(["wide"]),
    onSelectSubTab: (t) => calls.push(["tab", t]),
    onFilterChange: (f) => calls.push(["filter", f]),
    onQueryChange: (q) => calls.push(["query", q]),
    onSortChange: (s) => calls.push(["sort", s]),
    onGoToLocation: (b) => calls.push(["loc", b.id]),
    onToggleUpgrade: (id) => calls.push(["toggleUpgrade", id]),
    onConfirmUpgrade: (b, cat) => calls.push(["upgrade", b.id, cat]),
    onConfirmSpeedUp: (b, bid) => calls.push(["speedup", b.id, bid]),
    onPrepareCollect: (id) => calls.push(["prepCollect", id]),
    onConfirmCollect: (id, amt) => calls.push(["collect", id, amt]),
    onCollectAll: () => calls.push(["collectAll"]),
    onRestockAll: () => calls.push(["restockAll"]),
    onToggleShowAllTypes: () => calls.push(["showAllTypes"]),
    onExpandGroupChange: (g) => calls.push(["expandGroup", g]),
    onFindEmptyPlot: (id) => calls.push(["findPlot", id]),
    onScanSuppliers: (force) => calls.push(["scan", force]),
    onBulkTargetChange: (bps) => calls.push(["bulkTarget", bps]),
    onApplyBulkPrice: () => calls.push(["applyBulkPrice"]),
    onSaveProducerPrice: (id, bahan, bps) => calls.push(["savePrice", id, bahan, bps]),
    onApplyAllOwnSuppliers: () => calls.push(["applyOwn"]),
    onToggleBuyerDetail: (k) => calls.push(["buyerDetail", k]),
    onSelectSupplier: (id, bahan, pid) => calls.push(["selectSup", id, bahan, pid]),
    onRestockBuyer: (id, hari) => calls.push(["restock", id, hari])
  });

  view.render(baseModel);
  assert.match(root.innerHTML, /Loading Usaha/);

  view.render({ ...baseModel, loading: false, signedOut: true });
  assert.match(root.innerHTML, /signed out/i);

  view.render({
    ...baseModel,
    loading: false,
    summary: {
      totalCount: 2, belowMaxCount: 1, needsStockCount: 0, kasMilli: 30000,
      bisaDipungutMilli: 20000, perluBahanCount: 0, isiBahanMilli: 0,
      sekaligus: true, bahanHari: 3, balanceMilli: 100000, fallbackFromMe: false
    },
    businesses: [
      {
        id: "b1", plang: "Warung Maju", jenis: "Warung", catalogId: "warung", visual: "warung-t1",
        status: "open", plotId: "K40-U01", x: 10, y: 20, tahap: 1, tahapMaks: 4, upgradeable: true,
        upgrading: null, kasMilli: 30000, kas7NetMilli: 12000, bahanCukupHari: 4, bahanHabisCount: 0,
        bahanIsiMilli: 0, fromSemua: true
      },
      {
        id: "b2", plang: "Toko Pancing", jenis: "Toko pancing", catalogId: "toko-pancing", visual: "toko-pancing",
        status: "open", plotId: "P17-U01", x: 30, y: 40, tahap: 0, tahapMaks: 4, upgradeable: false,
        upgrading: null, kasMilli: 0, kas7NetMilli: 0, bahanCukupHari: null, bahanHabisCount: 0,
        bahanIsiMilli: 0, fromSemua: true
      }
    ],
    expandedUpgradeId: "b1"
  });

  const listHtml = children.get("ks-usaha-list")?.innerHTML ?? "";
  const filtersHtml = children.get("ks-usaha-filters")?.innerHTML ?? "";
  assert.match(listHtml, /Warung Maju/);
  assert.match(filtersHtml, /Below Tahap 4 \(1\)/);
  assert.match(listHtml, /Ready to upgrade · Tahap 2 \(Bata\)/);
  assert.match(listHtml, /Start upgrade to Tahap 2/);

  // Keyboard tab navigation
  children.get("ks-usaha-tab-businesses")?.dispatchKey("ArrowRight");
  assert.deepEqual(calls.at(-1), ["tab", "expand"]);

  // Armed confirm for Upgrade: first click arms, immediate double click ignored, delayed click executes
  root.triggerClick({ usahaAction: "confirm-upgrade", id: "b1", catalogId: "warung-t2" });
  assert.equal(calls.some((c) => c[0] === "upgrade"), false);
  nowMs += 100;
  root.triggerClick({ usahaAction: "confirm-upgrade", id: "b1", catalogId: "warung-t2" });
  assert.equal(calls.some((c) => c[0] === "upgrade"), false);
  nowMs += 500;
  root.triggerClick({ usahaAction: "confirm-upgrade", id: "b1", catalogId: "warung-t2" });
  assert.deepEqual(calls.at(-1), ["upgrade", "b1", "warung-t2"]);

  // Wide toggle & Go to location
  root.triggerClick({ usahaAction: "toggle-wide" });
  assert.deepEqual(calls.at(-1), ["wide"]);
  root.triggerClick({ usahaAction: "go-location", id: "b1" });
  assert.deepEqual(calls.at(-1), ["loc", "b1"]);

  // Suppliers tab renders producer price & buyer own-supplier switch with armed confirm
  view.render({
    ...baseModel,
    loading: false,
    subTab: "suppliers",
    summary: {
      totalCount: 2, belowMaxCount: 1, needsStockCount: 0, kasMilli: 30000,
      bisaDipungutMilli: 20000, perluBahanCount: 0, isiBahanMilli: 0,
      sekaligus: false, bahanHari: 3, balanceMilli: 100000, fallbackFromMe: false
    },
    businesses: [
      {
        id: "b1", plang: "Warung Maju", jenis: "Warung", catalogId: "warung", visual: "warung-t1",
        status: "open", plotId: "K40-U01", x: 10, y: 20, tahap: 1, tahapMaks: 4, upgradeable: true,
        upgrading: null, kasMilli: 30000, kas7NetMilli: 12000, bahanCukupHari: 4, bahanHabisCount: 0,
        bahanIsiMilli: 0, fromSemua: true
      }
    ],
    bahanScan: {
      scanning: false,
      done: 1,
      total: 1,
      loaded: true,
      error: null,
      bulkTargetBps: 8000,
      producers: [
        { businessId: "p1", businessName: "Sawah Kita", bahan: "beras", bahanName: "Beras", stokMilli: 5000, maksMilli: 24500, produksiMilli: 3500, hargaBps: 10000, ubahHargaAt: null, pelanggan: 1 }
      ],
      buyers: [
        {
          businessId: "b1", businessName: "Warung Maju", bahan: "beras", bahanName: "Beras",
          hari: 2.0, bisaDipasok: true, langganan: null,
          penawaran: [{ id: "p1", plang: "Sawah Kita", jarak: 5, hargaBps: 10000, ongkosBps: 0, efektifBps: 10000, stokMilli: 5000, stokHari: 2, isOwn: true }],
          bestOwn: { id: "p1", plang: "Sawah Kita", jarak: 5, hargaBps: 10000, ongkosBps: 0, efektifBps: 10000, stokMilli: 5000, stokHari: 2, isOwn: true },
          canSwitchToOwn: true,
          pilihanRestok: []
        }
      ]
    }
  });
  const supHtml = children.get("ks-usaha-panel-suppliers")?.innerHTML ?? "";
  assert.match(supHtml, /Sawah Kita/);
  assert.match(supHtml, /Use own suppliers \(1\)/);
  root.triggerClick({ usahaAction: "apply-own-suppliers" });
  assert.equal(calls.some((c) => c[0] === "applyOwn"), false);
  nowMs += 500;
  root.triggerClick({ usahaAction: "apply-own-suppliers" });
  assert.deepEqual(calls.at(-1), ["applyOwn"]);

  // In-progress upgrade renders Speed up (Percepat) instead of Start upgrade
  const futureIso = new Date(nowMs + 2.5 * 3600_000).toISOString();
  view.render({
    ...baseModel,
    loading: false,
    summary: {
      totalCount: 1, belowMaxCount: 1, needsStockCount: 0, kasMilli: 0,
      bisaDipungutMilli: 0, perluBahanCount: 0, isiBahanMilli: 0,
      sekaligus: false, bahanHari: 3, balanceMilli: 100000,
      speedup: { minMilli: 5000, milliPerHour: 2000 },
      fallbackFromMe: false
    },
    businesses: [
      {
        id: "k1", plang: "Kebun Sayur Yumi", jenis: "Kebun sayur", catalogId: "kebun-sayur", visual: "kebun-sayur",
        status: "open", plotId: "C73-B2-1", x: 10, y: 20, tahap: 0, tahapMaks: 4, upgradeable: true,
        upgrading: { id: "bld-k1", catalogId: "kebun-sayur-t1", finishAt: futureIso },
        kasMilli: 1200, kas7NetMilli: 1200, bahanCukupHari: null, bahanHabisCount: 0,
        bahanIsiMilli: 0, fromSemua: true
      }
    ],
    expandedUpgradeId: "k1"
  });
  const speedHtml = children.get("ks-usaha-list")?.innerHTML ?? "";
  assert.match(speedHtml, /Upgrading -&gt; Tahap 1/);
  assert.match(speedHtml, /Speed up · Percepat \(6 koin\)/);
  assert.doesNotMatch(speedHtml, /Start upgrade to/);
  root.triggerClick({ usahaAction: "confirm-speedup", id: "k1", buildingId: "bld-k1" });
  assert.equal(calls.some((c) => c[0] === "speedup"), false);
  nowMs += 500;
  root.triggerClick({ usahaAction: "confirm-speedup", id: "k1", buildingId: "bld-k1" });
  assert.deepEqual(calls.at(-1), ["speedup", "k1", "bld-k1"]);

  life.dispose();
  assert.equal(listeners.get("click")?.size ?? 0, 0);
});

test("usaha/content.ts registers in workspaceHost with followsContext=false and cleans up on stop()", async () => {
  const env = sandboxFor("/kampung", {
    fetch: async (url) => {
      if (String(url).includes("/api/businesses/semua")) {
        return json(200, { tahapMaks: 4, bahanHari: 3, sekaligus: false, total: {}, usaha: [] });
      }
      return json(200, { balanceMilli: 50000, businesses: [], catalog: { business: [], house: [] }, skill: { tracks: [] } });
    }
  });
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const stop = runModule("features/usaha/content.ts", env.sandbox).start({ host });

  const entry = host.get("usaha");
  assert.ok(entry);
  assert.equal(entry.activity.followsContext, false);
  assert.equal(entry.available, true);

  const container = env.dom.document.createElement("div");
  const lifecycle = runModule("shared/lifecycle.ts", env.sandbox);
  const mountLife = lifecycle.createLifecycle();
  entry.activity.mount(container, mountLife);
  await settle();
  assert.match(container.innerHTML, /data-activity="usaha"/);

  mountLife.dispose();
  stop();
  assert.equal(host.get("usaha"), undefined);
});
