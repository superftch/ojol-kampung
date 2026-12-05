import test from "node:test";
import assert from "node:assert/strict";

const engine = await import("../src/features/usaha/engine.ts");
const actions = await import("../src/features/usaha/actions.ts");

test("buildManagedBusinesses merges /semua with /game/me and excludes non-upgradeable from belowMaxCount", () => {
  const semua = {
    tahapMaks: 4,
    bahanHari: 3,
    sekaligus: true,
    total: { kasMilli: 120000, bisaDipungutMilli: 90000, perluBahan: 1, isiBahanMilli: 4500, belumTahapMaks: 2 },
    usaha: [
      {
        id: "b1", plang: "Warung Maju", jenis: "Warung", status: "open", plotId: "K40-U01", x: 10, y: 20,
        tahap: 2, kasMilli: 50000, kas7: { masukMilli: 25000, keluarMilli: 5000 },
        bahan: { habis: 1, cukupHari: 0.5, isiMilli: 4500 }
      },
      {
        id: "b2", plang: "Toko Pancing", jenis: "Toko pancing", status: "open", plotId: "P17-U01", x: 30, y: 40,
        tahap: 0, kasMilli: 70000, kas7: { masukMilli: 10000, keluarMilli: 0 },
        bahan: null
      },
      {
        id: "b3", plang: "Sawah Subur", jenis: "Sawah", status: "open", plotId: "C75-B4-1", x: -5, y: 12,
        tahap: 4, kasMilli: 0, kas7: { masukMilli: 3500, keluarMilli: 0 },
        bahan: null
      }
    ]
  };
  const me = {
    balanceMilli: 200000,
    businesses: [
      { id: "b1", name: "Warung Maju", catalogId: "warung", visual: "warung-t2", upgrading: null },
      { id: "b2", name: "Toko Pancing", catalogId: "toko-pancing", visual: "toko-pancing", upgrading: null },
      { id: "b3", name: "Sawah Subur", catalogId: "sawah", visual: "sawah-t4", upgrading: null }
    ],
    catalog: {
      business: [{ id: "warung", price_milli: 60000, build_hours: 48, employee_slots: 1 }],
      house: [{ id: "warung-t3", price_milli: 45000, available: true }]
    },
    skill: { tracks: [{ id: "kesehatan", name: "Kesehatan", level: 1 }] }
  };

  const built = engine.buildManagedBusinesses(semua, me);
  assert.ok(built);
  assert.equal(built.businesses.length, 3);
  assert.equal(built.summary.totalCount, 3);
  assert.equal(built.summary.belowMaxCount, 1);
  assert.equal(built.summary.needsStockCount, 1);
  assert.equal(built.summary.fallbackFromMe, false);
  assert.equal(built.summary.sekaligus, true);
  assert.equal(built.businesses[1]?.upgradeable, false);
  assert.equal(built.businesses[0]?.kas7NetMilli, 20000);
});

test("buildManagedBusinesses falls back to me.businesses when account has < 2 businesses", () => {
  const me = {
    balanceMilli: 80000,
    businesses: [{ id: "b1", name: "Kios Pertama", catalogId: "kios", visual: "kios-t1", upgrading: null }],
    catalog: { business: [], house: [] },
    skill: { tracks: [] }
  };
  const built = engine.buildManagedBusinesses(null, me);
  assert.ok(built);
  assert.equal(built.summary.fallbackFromMe, true);
  assert.equal(built.businesses.length, 1);
  assert.equal(built.businesses[0]?.tahap, 1);
  assert.equal(built.summary.belowMaxCount, 1);
});

test("filterAndSortBusinesses filters below_max, needs_stock, search query and sorts", () => {
  const items = [
    { id: "1", plang: "Warung A", jenis: "Warung", catalogId: "warung", visual: "warung-t1", status: "open", plotId: "A01", x: 1, y: 1, tahap: 1, tahapMaks: 4, upgradeable: true, upgrading: null, kasMilli: 5000, kas7NetMilli: 1000, bahanCukupHari: 5, bahanHabisCount: 0, bahanIsiMilli: 0, fromSemua: true },
    { id: "2", plang: "Toko Pancing B", jenis: "Toko pancing", catalogId: "toko-pancing", visual: "toko-pancing", status: "open", plotId: "P01", x: 2, y: 2, tahap: 0, tahapMaks: 4, upgradeable: false, upgrading: null, kasMilli: 20000, kas7NetMilli: 5000, bahanCukupHari: null, bahanHabisCount: 0, bahanIsiMilli: 0, fromSemua: true },
    { id: "3", plang: "Restoran C", jenis: "Restoran", catalogId: "restoran", visual: "restoran-t4", status: "open", plotId: "K10", x: 3, y: 3, tahap: 4, tahapMaks: 4, upgradeable: true, upgrading: null, kasMilli: 80000, kas7NetMilli: 20000, bahanCukupHari: 0.4, bahanHabisCount: 1, bahanIsiMilli: 2000, fromSemua: true }
  ];

  const belowMax = engine.filterAndSortBusinesses(items, { filter: "below_max", query: "", sort: "tahap_asc" });
  assert.deepEqual(belowMax.map((b) => b.id), ["1"]);

  const needsStock = engine.filterAndSortBusinesses(items, { filter: "needs_stock", query: "", sort: "stock_asc" });
  assert.deepEqual(needsStock.map((b) => b.id), ["3"]);

  const searched = engine.filterAndSortBusinesses(items, { filter: "all", query: "pancing", sort: "cash_desc" });
  assert.deepEqual(searched.map((b) => b.id), ["2"]);
});

test("computeUnownedBusinesses filters owned types and includes skill, footprint, and dermaga land cost", () => {
  const owned = [
    { id: "1", plang: "Warung", jenis: "Warung", catalogId: "warung", visual: "warung", status: "open", plotId: null, x: null, y: null, tahap: 0, tahapMaks: 4, upgradeable: true, upgrading: null, kasMilli: null, kas7NetMilli: null, bahanCukupHari: null, bahanHabisCount: 0, bahanIsiMilli: 0, fromSemua: false }
  ];
  const catalog = [
    { id: "warung", price_milli: 60000, build_hours: 48, employee_slots: 1 },
    { id: "klinik-dokter", price_milli: 110000, build_hours: 24, employee_slots: 2 },
    { id: "kapal-nelayan", price_milli: 80000, build_hours: 24, employee_slots: 3 },
    { id: "kebun-rempah", price_milli: 100000, build_hours: 36, employee_slots: 2 }
  ];
  const tracks = [{ id: "kesehatan", name: "Kesehatan", level: 1 }];

  const unowned = engine.computeUnownedBusinesses({ owned, businessCatalog: catalog, skillTracks: tracks, showAllTypes: false, group: "all" });
  assert.deepEqual(unowned.map((u) => u.id), ["kapal-nelayan", "klinik-dokter", "kebun-rempah"]);
  const klinik = unowned.find((u) => u.id === "klinik-dokter");
  assert.equal(klinik?.skillOk, false);
  assert.equal(klinik?.totalMilli, 130000); // 110k + 2*10k
  const kapal = unowned.find((u) => u.id === "kapal-nelayan");
  assert.equal(kapal?.totalMilli, 100000); // 80k + 20k dermaga
  const rempah = unowned.find((u) => u.id === "kebun-rempah");
  assert.equal(rempah?.totalMilli, 160000); // 100k + 6*10k
  assert.equal(rempah?.group, "bahan");

  const allBahan = engine.computeUnownedBusinesses({ owned, businessCatalog: catalog, skillTracks: tracks, showAllTypes: true, group: "bahan" });
  assert.deepEqual(allBahan.map((u) => u.id), ["kapal-nelayan", "kebun-rempah"]);
});

test("pickBestOwnSupplier prioritizes stocked own producers, falling back to empty own if all empty", () => {
  const offers = [
    { id: "other1", plang: "Other", jarak: 5, hargaBps: 8000, ongkosBps: 0, efektifBps: 8000, stokMilli: 9000, stokHari: 5, isOwn: false },
    { id: "ownEmptyCheap", plang: "Own Empty", jarak: 4, hargaBps: 8000, ongkosBps: 0, efektifBps: 8000, stokMilli: 0, stokHari: 0, isOwn: true },
    { id: "ownStocked", plang: "Own Stocked", jarak: 12, hargaBps: 9000, ongkosBps: 0, efektifBps: 9000, stokMilli: 4000, stokHari: 3, isOwn: true }
  ];
  assert.equal(engine.pickBestOwnSupplier(offers)?.id, "ownStocked");

  const allEmptyOffers = [
    { id: "ownFar", plang: "Own Far", jarak: 40, hargaBps: 10000, ongkosBps: 5000, efektifBps: 15000, stokMilli: 0, stokHari: 0, isOwn: true },
    { id: "ownNear", plang: "Own Near", jarak: 10, hargaBps: 9000, ongkosBps: 0, efektifBps: 9000, stokMilli: 0, stokHari: 0, isOwn: true }
  ];
  assert.equal(engine.pickBestOwnSupplier(allEmptyOffers)?.id, "ownNear");
});

test("parseBahanBusiness, planOwnSupplierSwitches, and planBulkPriceUpdates work cleanly", () => {
  const myIds = new Set(["prod1", "buy1"]);
  const producerPayload = {
    aktif: true,
    peran: "produsen",
    gudang: [
      { bahan: "beras", nama: "🌾 Beras", stokMilli: 7000, maksMilli: 24500, produksiMilli: 3500, hargaBps: 10000, ubahHargaAt: null, pelanggan: 2 },
      { bahan: "kopi", nama: "☕ Biji kopi", stokMilli: 3500, maksMilli: 24500, produksiMilli: 3500, hargaBps: 10000, ubahHargaAt: "2026-12-06T00:00:00Z", pelanggan: 0 }
    ]
  };
  const parsedProd = engine.parseBahanBusiness("prod1", "Sawah Kita", producerPayload, myIds);
  assert.equal(parsedProd.producers.length, 2);
  assert.equal(parsedProd.producers[0]?.bahanName, "Beras");

  const pricePlan = engine.planBulkPriceUpdates(parsedProd.producers, 8000);
  assert.equal(pricePlan.skippedCooldown, 1);
  assert.equal(pricePlan.updates.length, 1);
  assert.equal(pricePlan.updates[0]?.bahan, "beras");

  const buyerPayload = {
    aktif: true,
    peran: "pembeli",
    bahan: [
      {
        bahan: "beras", nama: "🌾 Beras", hari: 2.5, bisaDipasok: true,
        langganan: null,
        penawaran: [{ id: "prod1", plang: "Sawah Kita", jarak: 8, hargaBps: 8000, ongkosBps: 0, efektifBps: 8000, stokMilli: 7000, stokHari: 2 }],
        pilihan: [{ hari: 3, totalMilli: 1200, wargaMilli: 1200 }]
      },
      {
        bahan: "sayur", nama: "🥬 Sayur", hari: 3.0, bisaDipasok: true,
        langganan: { id: "prod_already", plang: "Kebun Sendiri", ada: true, hargaBps: 8000 },
        penawaran: [{ id: "prod_already", plang: "Kebun Sendiri", jarak: 5, hargaBps: 8000, ongkosBps: 0, efektifBps: 8000, stokMilli: 5000, stokHari: 2 }],
        pilihan: []
      }
    ],
    pilihan: [{ hari: 3, totalMilli: 1200, wargaMilli: 1200 }]
  };
  const myIds2 = new Set(["prod1", "prod_already", "buy1"]);
  const parsedBuy = engine.parseBahanBusiness("buy1", "Warung Kita", buyerPayload, myIds2);
  assert.equal(parsedBuy.buyerIngredients.length, 2);
  assert.equal(parsedBuy.buyerIngredients[0]?.canSwitchToOwn, true);
  assert.equal(parsedBuy.buyerIngredients[1]?.canSwitchToOwn, false);

  const switches = engine.planOwnSupplierSwitches(parsedBuy.buyerIngredients);
  assert.equal(switches.length, 1);
  assert.equal(switches[0]?.pemasokId, "prod1");
});

test("scanBahanInBatches limits concurrency and collectSingleBusiness fetches withdrawableMilli before POST", async () => {
  let active = 0;
  let maxActive = 0;
  const calls = [];
  const deps = {
    async get(path) {
      calls.push(["GET", path]);
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (path === "/api/game/me?biz=b1") {
        return { ok: true, status: 200, data: { business: { id: "b1", withdrawableMilli: 12500 } } };
      }
      return { ok: true, status: 200, data: { aktif: true, peran: "produsen", gudang: [] } };
    },
    async post(path, body) {
      calls.push(["POST", path, body]);
      return { ok: true, status: 200, data: { ok: true } };
    },
    makeRequestId: () => "req-1",
    sleep: async () => {}
  };

  const progress = [];
  const scanned = await actions.scanBahanInBatches(
    ["b1", "b2", "b3", "b4", "b5", "b6", "b7"],
    deps,
    { concurrency: 3, pauseMs: 0, onProgress: (done, total) => progress.push([done, total]) }
  );
  assert.equal(scanned.size, 7);
  assert.ok(maxActive <= 3, `maxActive=${maxActive} exceeded 3`);
  assert.deepEqual(progress.at(-1), [7, 7]);

  const preview = await actions.fetchSingleBusinessWithdraw("b1", deps);
  assert.equal(preview.ok, true);
  assert.equal(preview.withdrawableMilli, 12500);

  const collected = await actions.withdrawBusiness("b1", 12500, deps);
  assert.equal(collected.ok, true);
  assert.deepEqual(calls.at(-1), ["POST", "/api/businesses/b1/withdraw", { amountMilli: 12500, requestId: "req-1" }]);

  const sped = await actions.speedupBuilding("bld-9", deps);
  assert.equal(sped.ok, true);
  assert.deepEqual(calls.at(-1), ["POST", "/api/speedup", { kind: "building", id: "bld-9", requestId: "req-1" }]);
});

test("buildManagedBusinesses merges singular me.business upgrading & resolves active construction", () => {
  const mePayload = {
    balanceMilli: 80000,
    speedup: { minMilli: 5000, milliPerHour: 2000 },
    businesses: [
      { id: "k1", name: "Kebun Sayur Yumi", catalogId: "kebun-sayur", visual: "kebun-sayur" }
    ],
    business: {
      id: "k1",
      catalogId: "kebun-sayur",
      visual: "kebun-sayur",
      upgrading: { id: "bld-k1", catalogId: "kebun-sayur-t1", finishAt: "2026-12-05T11:14:00.000Z" }
    }
  };
  const built = engine.buildManagedBusinesses(null, mePayload);
  assert.ok(built);
  assert.equal(built.summary.speedup?.minMilli, 5000);
  assert.deepEqual(built.businesses[0]?.upgrading, {
    id: "bld-k1",
    catalogId: "kebun-sayur-t1",
    finishAt: "2026-12-05T11:14:00.000Z"
  });

  const active = engine.resolveActiveConstruction(built.businesses[0], Date.parse("2026-12-05T08:00:00.000Z"));
  assert.deepEqual(active, {
    kind: "upgrade",
    buildingId: "bld-k1",
    catalogId: "kebun-sayur-t1",
    targetLevel: 1,
    finishAt: "2026-12-05T11:14:00.000Z"
  });

  const finished = engine.resolveActiveConstruction(built.businesses[0], Date.parse("2026-12-05T11:15:00.000Z"));
  assert.equal(finished, null);
});
