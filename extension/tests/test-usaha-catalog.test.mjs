import test from "node:test";
import assert from "node:assert/strict";

const catalogMod = await import("../src/features/usaha/catalog.ts");

test("parseVisualTier extracts base catalogId and tier level", () => {
  assert.deepEqual(catalogMod.parseVisualTier("warung-t2"), { base: "warung", level: 2 });
  assert.deepEqual(catalogMod.parseVisualTier("warung"), { base: "warung", level: 0 });
  assert.deepEqual(catalogMod.parseVisualTier(null, "toko-pancing"), { base: "toko-pancing", level: 0 });
  assert.deepEqual(catalogMod.parseVisualTier("kebun-rempah-t4", "kebun-rempah"), { base: "kebun-rempah", level: 4 });
});

test("resolveNextUpgrade computes next tier with catalogHouse override and balance check", () => {
  const next = catalogMod.resolveNextUpgrade({
    visual: "warung-t1",
    catalogId: "warung",
    catalogHouse: [{ id: "warung-t2", price_milli: 30000, available: true }],
    balanceMilli: 50000
  });
  assert.deepEqual(next, {
    currentLevel: 1,
    maxLevel: 4,
    nextLevel: 2,
    nextCatalogId: "warung-t2",
    nextName: "Tahap 2 (Bata)",
    priceMilli: 30000,
    buildHours: 24,
    revenuePct: 20,
    upgrading: null,
    blockedReason: null
  });

  const poor = catalogMod.resolveNextUpgrade({
    visual: "warung-t1",
    catalogId: "warung",
    balanceMilli: 10000
  });
  assert.equal(poor?.priceMilli, 30000);
  assert.equal(poor?.blockedReason, "Need 20 more koin");

  const activeBuild = catalogMod.resolveNextUpgrade({
    visual: "warung-t1",
    catalogId: "warung",
    upgrading: { id: "u1", catalogId: "warung-t2", finishAt: "2026-12-06T00:00:00.000Z" },
    balanceMilli: 100000
  });
  assert.equal(activeBuild?.blockedReason, "Upgrade already in progress");
  assert.equal(activeBuild?.upgrading?.catalogId, "warung-t2");
});

test("resolveNextUpgrade returns null for tahap 4 and non-upgradeable businesses", () => {
  assert.equal(catalogMod.resolveNextUpgrade({ visual: "warung-t4", catalogId: "warung", balanceMilli: 999999 }), null);
  assert.equal(catalogMod.resolveNextUpgrade({ visual: "toko-pancing", catalogId: "toko-pancing", balanceMilli: 999999 }), null);
  assert.equal(catalogMod.resolveNextUpgrade({ visual: "spbu-pertamina", catalogId: "spbu-pertamina", balanceMilli: 999999 }), null);
});

test("getBusinessMeta & formatIngredientLabel expose verified metadata without emoji", () => {
  const rempah = catalogMod.getBusinessMeta("kebun-rempah");
  assert.ok(rempah);
  assert.equal(rempah.group, "bahan");
  assert.deepEqual(rempah.footprint, { w: 3, h: 2 });
  assert.deepEqual(rempah.produces, { bumbu: 2500 });

  const pancing = catalogMod.getBusinessMeta("toko-pancing");
  assert.ok(pancing);
  assert.equal(pancing.group, "jasa");
  assert.equal(pancing.zone, "tepi-air");
  assert.equal(pancing.upgradeable, false);

  const klinik = catalogMod.getBusinessMeta("klinik-dokter");
  assert.deepEqual(klinik?.skillReq, { bidang: "kesehatan", level: 2 });

  assert.equal(catalogMod.formatIngredientLabel("tahu-tempe"), "Tahu tempe");
  assert.equal(catalogMod.formatIngredientLabel("minyak"), "Minyak goreng");
});

test("computeSpeedupCostMilli matches remaining hours and minMilli floor", () => {
  const rates = { minMilli: 5000, milliPerHour: 2000 };
  const now = Date.parse("2026-12-05T10:00:00.000Z");
  // 2h30m left -> ceil 3h * 2000 = 6000
  assert.equal(catalogMod.computeSpeedupCostMilli("2026-12-05T12:30:00.000Z", rates, now), 6000);
  // 45m left -> ceil 1h * 2000 = 2000 < minMilli 5000 -> clamped to 5000
  assert.equal(catalogMod.computeSpeedupCostMilli("2026-12-05T10:45:00.000Z", rates, now), 5000);
  // already finished -> null
  assert.equal(catalogMod.computeSpeedupCostMilli("2026-12-05T09:59:00.000Z", rates, now), null);
});
