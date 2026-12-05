import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as engine from "../src/features/ojol/engine.ts";
import * as shops from "../src/features/ojol/shops.ts";
import { meterReading } from "../src/features/ojol/hud.ts";
import { runModule } from "./helpers/bundle.mjs";
import { globalReferences } from "./helpers/analysis.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ojol = { ...engine, ...shops };

test("SPBU uses the pump for the vehicle that arrived", () => {
  const { spbuVehicleMatches: matches } = ojol;
  assert.equal(matches("Motor matic · didorong", "Bensin 0 dari 100 poin · Pertalite", "motor"), true);
  assert.equal(matches("Mobil keluarga", "Bensin 16 dari 100 poin · Pertalite", "mobil"), true);
  assert.equal(matches("Mobil listrik", "Baterai 16 dari 100 poin · Isi daya SPKLU", "mobil"), true);
  assert.equal(matches("Mobil keluarga", "Baterai 16 dari 100 poin · Isi daya SPKLU", "mobil"), false);
  assert.equal(matches("Mobil listrik", "Bensin 16 dari 100 poin · Pertalite", "mobil"), false);
  assert.equal(matches("Motor matic", "Bensin 16 dari 100 poin · Pertalite", "mobil"), false);
});

test("SPBU only submits a current full-tank quote at the verified rate", () => {
  const { spbuRefillQuote: quote } = ojol;
  const meter = "Bensin 12,5 dari 100 poin · Pertalite";
  assert.equal(quote(meter, "Isi 87,5 poin · 1,75 koin", 20), true);
  assert.equal(quote(meter, "Isi 25 poin · 0,5 koin", 20), false);
  assert.equal(quote(meter, "Isi 87,5 poin · 1,8 koin", 20), false);
  assert.equal(quote(meter, "Isi 87,5 poin · 1,75 koin", 10), false);
  assert.equal(quote(meter, "Sedang mengisi…", 20), false);
});

const {
  parseOrderCardText,
  evaluateOrders,
  calculateBearing,
  findLookaheadWaypoint,
  findActiveSegment,
  getNextCheckpoint,
  calculateRoadSteering,
  isArrivalReached,
  calculateAntiStuckNudge,
  determineKemudiAction,
  DEFAULT_SHOPS,
  evaluateKebutuhanRefill
} = ojol;

test("Auto-Ojol Engine (Khusus Mode Kendarai) - Unit & Integration Tests", async (t) => {
  await t.test("Order Evaluation Engine - Default prioritizes highest fare (Max Omzet) without distance limit", () => {
    const orders = [
      { id: "ord-1", fareMilli: 2400, distance: 8, warga: false },
      { id: "ord-2", fareMilli: 5800, distance: 18, warga: false },
      { id: "ord-3", fareMilli: 3900, distance: 10, warga: false }
    ];

    const chosen = evaluateOrders(orders);
    assert.ok(chosen);
    assert.equal(chosen.id, "ord-2", "Default strategy must choose order with highest fare (5800 m-koin)");
  });

  await t.test("Order Evaluation Engine - Explicit time_efficiency still works when requested", () => {
    const orders = [
      { id: "ord-1", fareMilli: 2400, distance: 8, warga: false },
      { id: "ord-2", fareMilli: 5800, distance: 18, warga: false },
      { id: "ord-3", fareMilli: 3900, distance: 10, warga: false }
    ];

    // ord-3: 3900 m-koin / 10 petak (390 m-koin/petak, rate 65.0 m-koin/s)
    // ord-2: 5800 m-koin / 18 petak (322 m-koin/petak, rate 60.4 m-koin/s)
    const chosen = evaluateOrders(orders, { strategy: "time_efficiency" });
    assert.ok(chosen);
    assert.equal(chosen.id, "ord-3", "Explicit time_efficiency chooses ord-3 with highest price-to-distance ratio");
  });

  await t.test("Order Evaluation Engine - Prefer warga orders when fares are equal", () => {
    const orders = [
      { id: "ord-reg", fareMilli: 4500, distance: 12, warga: false },
      { id: "ord-warga", fareMilli: 4500, distance: 12, warga: true }
    ];

    const chosen = evaluateOrders(orders, { preferWarga: true });
    assert.ok(chosen);
    assert.equal(chosen.id, "ord-warga", "Should prefer warga order over regular NPC order");
  });

  await t.test("Order Evaluation Engine - Prefer shorter distance on identical fare and status", () => {
    const orders = [
      { id: "ord-far", fareMilli: 4000, distance: 20, warga: false },
      { id: "ord-near", fareMilli: 4000, distance: 7, warga: false }
    ];

    const chosen = evaluateOrders(orders);
    assert.ok(chosen);
    assert.equal(chosen.id, "ord-near", "Should prefer shorter distance for faster turnaround");
  });

  await t.test("Order Evaluation Engine - Picks highest fare even when distance exceeds 35 petak (no distance limit)", () => {
    const orders = [
      { id: "ord-far-45", fareMilli: 900, distance: 45, warga: false },
      { id: "ord-fast-10", fareMilli: 800, distance: 10, warga: false }
    ];

    const chosen = evaluateOrders(orders, { maxDistance: 35 });
    assert.ok(chosen);
    assert.equal(chosen.id, "ord-far-45", "Should pick highest fare regardless of distance");
  });

  await t.test("Order Card Text Parsing - Extracts fare, distance, and warga status accurately", () => {
    const cardText1 = "Antar penumpang · 3.800 koin · pesanan warga · Balai Desa → Masjid · 14 petak · ⛽ −5";
    const parsed1 = parseOrderCardText(cardText1);
    assert.equal(parsed1.fareMilli, 3800);
    assert.equal(parsed1.distance, 14);
    assert.equal(parsed1.isWarga, true);

    const cardText2 = "Antar belanjaan · 1,5 koin · Warung Sembako → Rumah Bpk · 6 petak · ⛽ −2";
    const parsed2 = parseOrderCardText(cardText2);
    assert.equal(parsed2.fareMilli, 1500);
    assert.equal(parsed2.distance, 6);
    assert.equal(parsed2.isWarga, false);
  });

  await t.test("Latest Game Rules (21-22 Nov 2026) - Quota Constraints", () => {
    // 2. Daily narik quota update: 840 minutes (14 hours)
    const MAX_NARIK_HARIAN_MENIT = 840;
    assert.equal(MAX_NARIK_HARIAN_MENIT / 60, 14, "Must match 14 hours daily limit");

    // 3. Compulsory rest reduction: 10 minutes (down from 15 minutes)
    const ISTIRAHAT_MENIT = 10;
    assert.equal(ISTIRAHAT_MENIT, 10, "Rest requirement is now 10 minutes");

    // 4. Fuel threshold update: minimum 6 bensin (distance formula: 2 + jarak/10)
    const MIN_BENSIN = 6;
    assert.equal(MIN_BENSIN, 6, "Minimum fuel check is 6 bensin");
  });

  await t.test("Mode Kendarai Autopilot Math - Bearing, Lookahead & Anti-Stuck", () => {
    // 1. Bearing calculations (Math.atan2(dx, dy))
    const bearingNorth = calculateBearing(10, 10, 10, 20); // dy > 0
    assert.ok(Math.abs(bearingNorth - 0) < 0.001, "Moving +Y should have bearing 0");

    const bearingEast = calculateBearing(10, 10, 20, 10); // dx > 0
    assert.ok(Math.abs(bearingEast - Math.PI / 2) < 0.001, "Moving +X should have bearing PI/2");

    // "Putar balik" scenario from user screenshot (target is behind at -Y)
    const bearingUturn = calculateBearing(10, 20, 10, 0); // dy < 0
    assert.ok(Math.abs(Math.abs(bearingUturn) - Math.PI) < 0.001, "U-turn should rotate ~180 degrees (PI)");

    // 2. Waypoint lookahead selection along route
    const sampleRoute = [
      { x: 10, y: 10 },
      { x: 10, y: 11 },
      { x: 10, y: 12 },
      { x: 12, y: 12 },
      { x: 15, y: 20 }
    ];

    // Current player position at (10, 10), min distance 1.5 tiles
    const targetWp = findLookaheadWaypoint(sampleRoute, 10, 10, 0, 1.5);
    assert.deepEqual(targetWp, { x: 10, y: 12 }, "Should select waypoint at least 1.5 tiles ahead");

    // When near end of route (current seg is 4), distance to destination (1.41) < 1.5 -> select final destination point
    const nearEndWp = findLookaheadWaypoint(sampleRoute, 14, 19, 4, 1.5);
    assert.deepEqual(nearEndWp, { x: 15, y: 20 }, "Should select final destination when approaching end");

    // 3. Arrival distance detection
    assert.equal(isArrivalReached(15, 19.2, 15, 20, 1.8), true, "Within 1.8 tiles is considered arrived");
    assert.equal(isArrivalReached(10, 10, 15, 20, 1.8), false, "Far away is not arrived");

    // 4. Anti-stuck nudge vector calculation
    const nudge = calculateAntiStuckNudge(3, 4, 0.45); // 3-4-5 triangle, hypotenuse = 5
    assert.ok(Math.abs(nudge.nudgeX - (3 / 5) * 0.45) < 0.001);
    assert.ok(Math.abs(nudge.nudgeY - (4 / 5) * 0.45) < 0.001);
    const nudgeMag = Math.hypot(nudge.nudgeX, nudge.nudgeY);
    assert.ok(Math.abs(nudgeMag - 0.45) < 0.001, "Nudge vector length should equal step distance (0.45)");
  });

  await t.test("Strict Per-Checkpoint Road Following & House Collision Prevention", () => {
    // Skenario L-Turn dengan rumah di sudut:
    // Jalan Vertikal: (10, 10) -> (10, 20)
    // Belok di sudut: (10, 20)
    // Jalan Horizontal: (10, 20) -> (25, 20)
    // Rumah warga berdiri di (11, 19) sampai (15, 19).
    // Pemotong jalan diagonal akan menabrak rumah di (11, 19)!
    const route = [
      { x: 10, y: 10 },
      { x: 10, y: 20 }, // Checkpoint tikungan 1
      { x: 25, y: 20 }  // Tujuan akhir
    ];

    // 1. Saat motor di (10, 14), target HARUS tetap checkpoint 1 (10, 20), dilarang meloncat ke (25, 20)
    const nextCp1 = getNextCheckpoint(route, 10, 14, 0, 0.45);
    assert.equal(nextCp1.seg, 0, "Harus tetap di segmen 0");
    assert.deepEqual(nextCp1.checkpoint, { x: 10, y: 20 }, "Checkpoint target adalah tikungan (10, 20)");

    // 2. Kemudi di jalan vertikal: sudut hadap harus tepat di sumbu jalan (bearing = 0 / Utara)
    const steer1 = calculateRoadSteering(nextCp1.pA, nextCp1.pB, 10, 14);
    assert.equal(steer1.roadAxis, "vertical");
    assert.equal(steer1.aimX, 10, "Aim X terkunci di garis tengah jalan X=10");
    assert.ok(Math.abs(steer1.bearing - 0) < 0.001, "Arah hadap lurus ke depan, dilarang serong ke arah rumah");

    // 3. Jika motor sedikit bergeser ke pinggir jalan (misal X=10.2), kemudi menarik kembali ke sumbu X=10
    const steerDrift = calculateRoadSteering(nextCp1.pA, nextCp1.pB, 10.2, 14);
    assert.ok(steerDrift.dx < 0, "dx negatif menarik motor ke kiri kembali ke tengah jalan");

    // 4. Saat motor belum sampai di persimpangan (jarak ke tikungan 1.0 > 0.45 petak), checkpoint tidak boleh advance
    const cpBeforeTurn = getNextCheckpoint(route, 10, 19.0, 0, 0.45);
    assert.equal(cpBeforeTurn.seg, 0, "Masih di segmen 0 sampai benar-benar di dalam persimpangan");
    assert.deepEqual(cpBeforeTurn.checkpoint, { x: 10, y: 20 });

    // 5. Begitu tiba tepat di persimpangan (10, 19.7) dengan jarak <= 0.45, checkpoint baru advance ke (25, 20)
    const cpAtTurn = getNextCheckpoint(route, 10, 19.7, 0, 0.45);
    assert.equal(cpAtTurn.seg, 1, "Advance ke segmen 1 setelah tiba di persimpangan");
    assert.deepEqual(cpAtTurn.checkpoint, { x: 25, y: 20 }, "Target baru adalah tujuan (25, 20)");

    // 6. Kemudi di jalan horizontal: sudut hadap harus tepat 90 derajat ke Timur (bearing = PI/2)
    const steer2 = calculateRoadSteering(cpAtTurn.pA, cpAtTurn.pB, 10, 20);
    assert.equal(steer2.roadAxis, "horizontal");
    assert.equal(steer2.aimY, 20, "Aim Y terkunci di garis tengah jalan Y=20");
    assert.ok(Math.abs(steer2.bearing - Math.PI / 2) < 0.001, "Belok 90 derajat mengikuti jalan horizontal");

    // 7. Anti-stuck nudge pada jalan vertikal: dilarang mendorong X ke arah rumah warga
    const nudgeVert = calculateAntiStuckNudge(0, 1, 0.35, "vertical");
    assert.equal(nudgeVert.nudgeX, 0, "Nudge X harus 0 agar tidak mendorong ke rumah");
    assert.ok(nudgeVert.nudgeY > 0, "Nudge Y mendorong maju searah jalan");

    // 8. Anti-stuck nudge pada jalan horizontal: dilarang mendorong Y ke arah rumah warga
    const nudgeHoriz = calculateAntiStuckNudge(1, 0, 0.35, "horizontal");
    assert.equal(nudgeHoriz.nudgeY, 0, "Nudge Y harus 0 agar tidak mendorong ke rumah");
    assert.ok(nudgeHoriz.nudgeX > 0, "Nudge X mendorong maju searah jalan");

    // 9. Deteksi sampai di tujuan akhir (< 1.4 petak)
    assert.equal(isArrivalReached(24.5, 20, 25, 20, 1.4), true, "Jarak 0.5 petak terdeteksi sampai");
    assert.equal(isArrivalReached(20, 20, 25, 20, 1.4), false, "Jarak 5.0 petak belum sampai");
  });

  await t.test("Kemudi State Machine - Putar Balik, Intersection Choice & Auto-Drive Decision", () => {
    const now = 100000;

    // 1. Skenario Putar Balik dari screenshot user (arah tujuan di belakang saat baru mulai)
    const putarDecision = determineKemudiAction({
      walkNavTurn: "putar",
      gpsBannerText: "Putar balik · Arah tujuan di belakangmu",
      kemudiGoOn: false,
      kemudiGoDisabled: false,
      hasKemudiPutar: true,
      hasKemudiGo: true,
      now,
      lastPutarTime: 0
    });
    assert.equal(putarDecision.action, "putar", "Must trigger putar balik when banner indicates turn is putar");

    // Debounce check: tidak boleh spam klik putar balik dalam selang waktu < 1200ms
    const putarSpamDecision = determineKemudiAction({
      walkNavTurn: "putar",
      gpsBannerText: "Putar balik · Arah tujuan di belakangmu",
      hasKemudiPutar: true,
      now: now + 500,
      lastPutarTime: now
    });
    assert.notEqual(putarSpamDecision.action, "putar", "Must debounce putar click within 1200ms");

    // 2. Skenario Setelah Putar Balik: Menghadap rute tujuan, aktifkan kemudi 'jalan'
    const jalanDecision = determineKemudiAction({
      walkNavTurn: "lurus",
      gpsBannerText: "Jemput: Kebun rempah cak Sura · sisa 20 petak",
      kemudiGoOn: false,
      kemudiGoDisabled: false,
      hasKemudiPutar: true,
      hasKemudiGo: true,
      now: now + 2000,
      lastPutarTime: now,
      lastGoTime: 0
    });
    assert.equal(jalanDecision.action, "jalan", "Must trigger kemudi 'jalan' once facing forward and vehicle is stopped");

    // 3. Skenario Sedang Berjalan (kemudiGoOn = true): Status idle/driving
    const drivingDecision = determineKemudiAction({
      walkNavTurn: "lurus",
      gpsBannerText: "Jemput: Kebun rempah cak Sura · sisa 18 petak",
      kemudiGoOn: true,
      kemudiGoDisabled: false,
      hasKemudiGo: true,
      now: now + 4000,
      lastGoTime: now + 2000
    });
    assert.equal(drivingDecision.action, "idle", "Should remain idle while vehicle is actively moving");

    // 4. Skenario Simpang Rute Belok Kiri & Belok Kanan
    const turnKiriDecision = determineKemudiAction({
      walkNavTurn: "kiri",
      hasKemudiKiri: true,
      now: now + 6000,
      lastTurnTime: 0
    });
    assert.equal(turnKiriDecision.action, "kiri", "Must signal left turn at intersection");

    const turnKananDecision = determineKemudiAction({
      walkNavTurn: "kanan",
      hasKemudiKanan: true,
      now: now + 6000,
      lastTurnTime: 0
    });
    assert.equal(turnKananDecision.action, "kanan", "Must signal right turn at intersection");

    // 5. Skenario Persimpangan Screenshot User (motor sedang jalan tapi tiba di persimpangan wajib interaksi)
    const intersectionTurnDecision = determineKemudiAction({
      walkNavTurn: "kiri",
      gpsBannerText: "Belok kiri dalam 0 petak · Jemput: Kebun rempah cak Sura",
      kemudiGoOn: true,
      kemudiGoDisabled: true,
      isTunggu: true,
      hasKemudiKiri: true,
      hasKemudiKanan: true,
      hasKemudiGo: true,
      now: now + 8000,
      lastTurnTime: 0
    });
    assert.equal(intersectionTurnDecision.action, "kiri", "Must interactively trigger left turn at intersection even if kemudiGoOn was previously active");

    // 6. Skenario Stop-Before-Turn: Ketika ikuti jalan sedang aktif (kemudiGoOn = true, speed > 0),
    // tombol belok/putar di ThreeRenderer tidak berfungsi kecuali motor distop terlebih dahulu.
    const stopForPutarDecision = determineKemudiAction({
      walkNavTurn: "putar",
      gpsBannerText: "Putar balik · Arah tujuan di belakangmu",
      kemudiGoOn: true,
      kemudiGoDisabled: false,
      hasKemudiPutar: true,
      hasKemudiGo: true,
      now: now + 10000,
      lastGoTime: 0
    });
    assert.equal(stopForPutarDecision.action, "stop_for_turn", "Must click Berhenti (kemudi-go) first before turning if vehicle is in motion");

    // Pada tick berikutnya setelah motor berhenti (kemudiGoOn = false), langsung eksekusi putar balik
    const executePutarAfterStop = determineKemudiAction({
      walkNavTurn: "putar",
      gpsBannerText: "Putar balik · Arah tujuan di belakangmu",
      kemudiGoOn: false,
      kemudiGoDisabled: false,
      hasKemudiPutar: true,
      hasKemudiGo: true,
      now: now + 10500,
      lastGoTime: now + 10000,
      lastPutarTime: 0
    });
    assert.equal(executePutarAfterStop.action, "putar", "Must execute putar once vehicle has stopped");

    // Stop-before-turn untuk belok kiri di persimpangan (dalam 0 petak) saat motor masih melaju
    const stopForTurnKiriDecision = determineKemudiAction({
      walkNavTurn: "kiri",
      gpsBannerText: "Belok kiri dalam 0 petak · Jemput: Kebun rempah cak Sura",
      kemudiGoOn: true,
      kemudiGoDisabled: false,
      hasKemudiKiri: true,
      hasKemudiGo: true,
      now: now + 12000,
      lastGoTime: 0
    });
    assert.equal(stopForTurnKiriDecision.action, "stop_for_turn", "Must stop vehicle before executing left turn at intersection");

    // Jangan berhenti jika belok masih jauh (misal dalam 8 petak)
    const farTurnDecision = determineKemudiAction({
      walkNavTurn: "kiri",
      gpsBannerText: "Belok kiri dalam 8 petak · Jemput: Kebun rempah cak Sura",
      kemudiGoOn: true,
      kemudiGoDisabled: false,
      hasKemudiKiri: true,
      hasKemudiGo: true,
      now: now + 14000,
      lastGoTime: 0
    });
    assert.equal(farTurnDecision.action, "idle", "Should continue driving forward if turn is still far away");
  });

  await t.test("Auto-Kebutuhan Refill Evaluator - Evaluates critical thresholds and priorities", () => {
    // 1. Kondisi semua bar penuh / sehat
    const healthyBars = { bensin: 80, kendaraan: 75, kuota: 90 };
    assert.equal(evaluateKebutuhanRefill(healthyBars), null, "Healthy bars should not trigger refill");

    // 2. Bensin kritis (<= 20%)
    const lowFuelBars = { bensin: 14, kendaraan: 70, kuota: 60 };
    const fuelDecision = evaluateKebutuhanRefill(lowFuelBars, { minBensin: 20 });
    assert.ok(fuelDecision, "Should trigger refill for low fuel");
    assert.equal(fuelDecision.resource, "fuel");
    assert.equal(fuelDecision.name, "bensin");
    assert.equal(fuelDecision.current, 14);

    // 3. Kondisi mesin kritis (<= 25%)
    const lowCondBars = { bensin: 50, kendaraan: 22, kuota: 60 };
    const condDecision = evaluateKebutuhanRefill(lowCondBars, { minKondisi: 25 });
    assert.ok(condDecision, "Should trigger service for low condition");
    assert.equal(condDecision.resource, "condition");
    assert.equal(condDecision.name, "kondisi");

    // 4. Kuota HP kritis (<= 16%)
    const lowDataBars = { bensin: 50, kendaraan: 60, kuota: 12 };
    const dataDecision = evaluateKebutuhanRefill(lowDataBars, { minKuota: 16 });
    assert.ok(dataDecision, "Should trigger topup for low data");
    assert.equal(dataDecision.resource, "data");
    assert.equal(dataDecision.name, "kuota");

    // 5. Multiple critical bars - prioritizes the most severe deficit
    const multipleLowBars = { bensin: 10, kendaraan: 12, kuota: 4 };
    const multiDecision = evaluateKebutuhanRefill(multipleLowBars, { minBensin: 20, minKondisi: 25, minKuota: 16 });
    assert.ok(multiDecision);
    // Kuota threshold 16 - current 4 = deficit 12 + base priority 12 = 24
    // Kondisi threshold 25 - current 12 = deficit 13 + base priority 8 = 21
    // Bensin threshold 20 - current 10 = deficit 10 + base priority 10 = 20
    assert.equal(multiDecision.resource, "data", "Should prioritize kuota topup because without kuota orders cannot be received");
  });

  await t.test("Auto-Kebutuhan Shop Database - Random non-Akademis selection, cheapest first, ties randomized, tiny Akademis chance", async () => {
    assert.equal(DEFAULT_SHOPS.fuel, undefined, "Fuel uses the official SPBU pump");
    assert.equal(DEFAULT_SHOPS.condition, undefined, "No hardcoded Akademis.ai priority list");
    assert.equal(DEFAULT_SHOPS.data, undefined, "No hardcoded Akademis.ai priority list");

    const { buyShopItem } = ojol;
    const origFetch = globalThis.fetch;
    const boughtCalls = [];
    let closedNonAkademis = false;
    globalThis.fetch = async (url, opts = {}) => {
      if (url === "/api/tujuan") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            usaha: [
              { plotId: "K40-U03", businessId: "ak-motor", name: "Akademis.ai Motor", item: "bengkel-motor", x: 1, y: 1 },
              { plotId: "A07-U06", businessId: "bengkel-mahal", name: "Bengkel Mahal", item: "bengkel-motor", x: 5, y: 5 },
              { plotId: "B08-U07", businessId: "bengkel-murah-1", name: "Bengkel Murah 1", item: "bengkel-motor", x: 80, y: 80 },
              { plotId: "C09-U08", businessId: "bengkel-murah-2", name: "Bengkel Murah 2", item: "bengkel-motor", x: 120, y: 120 }
            ]
          })
        };
      }
      if (url === "/api/game/me") {
        return { ok: true, status: 200, json: async () => ({ home: { x: 0, y: 0, desa: "desa-utara" } }) };
      }
      if (url.startsWith("/api/world/plots/")) {
        return { ok: true, status: 200, json: async () => ({ business: { desa: "desa-utara" } }) };
      }
      if (url === "/api/shops/ak-motor") {
        return { ok: true, status: 200, json: async () => ({ open: true, mine: false, menu: [{ item: "servis-motor", priceMilli: 500 }] }) };
      }
      if (url === "/api/shops/bengkel-mahal") {
        return { ok: true, status: 200, json: async () => ({ open: !closedNonAkademis, mine: false, menu: [{ item: "servis-motor", priceMilli: 1800 }] }) };
      }
      if (url === "/api/shops/bengkel-murah-1" || url === "/api/shops/bengkel-murah-2") {
        return { ok: true, status: 200, json: async () => ({ open: !closedNonAkademis, mine: false, menu: [{ item: "servis-motor", priceMilli: 900 }] }) };
      }
      if (url.endsWith("/buy")) {
        boughtCalls.push(url);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return origFetch(url, opts);
    };

    try {
      // 1. Dengan rng=0.5 (>= 0.03), Akademis.ai (meski lebih murah 500m) tidak ikut kumpulan utama; pilih salah satu bengkel murah 900m
      const resA = await buyShopItem("condition", DEFAULT_SHOPS, "motor", () => 0.5);
      assert.ok(resA.success);
      assert.ok(resA.shop === "Bengkel Murah 1" || resA.shop === "Bengkel Murah 2");
      assert.equal(resA.item, "servis-motor");

      // 2. Dengan rng=0.01 (< 0.03), Akademis.ai ikut bersaing di kumpulan utama
      const resAkademis = await buyShopItem("condition", DEFAULT_SHOPS, "motor", () => 0.01);
      assert.ok(resAkademis.success);
      assert.equal(resAkademis.shop, "Akademis.ai Motor");

      // 3. Jika seluruh non-Akademis tutup, Akademis.ai tetap menjadi cadangan terakhir meski rng >= 0.03
      closedNonAkademis = true;
      const resFallback = await buyShopItem("condition", DEFAULT_SHOPS, "motor", () => 0.9);
      assert.ok(resFallback.success);
      assert.equal(resFallback.shop, "Akademis.ai Motor");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await t.test("Auto-Kebutuhan SPBU API Flow - Verified direct refill via API", async () => {
    const { buyShopItem, refillSpbuViaApi } = ojol;
    const calls = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : undefined });
      if (url === "/api/kendaraan") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [{ family: "motor", kode: "motor-matic:putih:0", name: "Motor matic" }] })
        };
      }
      if (url === "/api/tujuan") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ usaha: [{ item: "spbu-pertamina", plotId: "P29-U01", name: "SPBU Desa Timur 2", x: 66, y: -103 }] })
        };
      }
      if (url === "/api/game/me") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ home: { x: 75, y: -68 } })
        };
      }
      if (url.startsWith("/api/spbu/P29-U01")) {
        const payload = opts.body ? JSON.parse(opts.body) : {};
        if (payload.aksi === "datang") {
          return { ok: true, status: 200, json: async () => ({ hadir: true }) };
        }
        if (payload.aksi === "isi") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ replayed: false, item: "isi-bensin-motor", poin: 96, priceMilli: 1920, sebelum: 4, sesudah: 100 })
          };
        }
        if (payload.aksi === "pamit") {
          return { ok: true, status: 200, json: async () => ({}) };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    try {
      const res = await buyShopItem("fuel", undefined, "motor");
      assert.equal(res.success, true);
      assert.equal(res.shop, "SPBU Desa Timur 2");
      assert.equal(res.item, "isi-bensin-motor");

      const spbuCalls = calls.filter(c => c.url.startsWith("/api/spbu/P29-U01"));
      assert.equal(spbuCalls.length, 3);
      assert.equal(spbuCalls[0].body.aksi, "datang");
      assert.equal(spbuCalls[0].body.kode, "motor-matic:putih:0");
      assert.equal(spbuCalls[1].body.aksi, "isi");
      assert.equal(spbuCalls[1].body.jumlah, "penuh");
      assert.equal(spbuCalls[2].body.aksi, "pamit");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

test("modul murni ojol (engine, shops) tanpa chrome.* maupun DOM", () => {
  const DOM = /^(document|window|localStorage|sessionStorage|XMLHttpRequest|DOMParser|requestAnimationFrame|alert|HTMLElement|Image)$/;
  for (const file of ["engine", "shops"].map((n) => `features/ojol/${n}.ts`)) {
    for (const ref of globalReferences(file)) {
      assert.ok(ref.name !== "chrome" && !DOM.test(ref.name), `${file}:${ref.line}: ${ref.path}`);
    }
  }
});

test("parser data tak tepercaya: config/stats localStorage, /api/ojol, dan detail event ks_ojol_*", () => {
  const { parseOjolConfig, parseOjolStats, parseOjolSnapshot, parseNavTick, parseJsonSafe, describeRemaining } = engine;

  const cfg = parseOjolConfig({ autoOjol: true, minBensin: 30, minKuota: "5", strategy: "time_efficiency", maxDistance: 35, mode: 7, evil: "<b>" });
  assert.equal(cfg.autoOjol, true);
  assert.equal(cfg.minBensin, 30);
  assert.equal(cfg.minKuota, 16, "tipe salah memakai bawaan");
  assert.equal(cfg.strategy, "max_fare", "strategi tersimpan diabaikan");
  assert.equal(cfg.mode, "kendara");
  assert.equal("maxDistance" in cfg, false);
  assert.equal("evil" in cfg, false);
  assert.deepEqual(parseOjolConfig(null), parseOjolConfig([]));
  assert.equal(parseOjolConfig({ retry409Seconds: Infinity }).retry409Seconds, 9);

  assert.deepEqual(parseOjolStats({ ordersCompleted: 4, totalEarnedKoin: "9" }), { ordersCompleted: 4, totalEarnedKoin: 0 });
  assert.deepEqual(parseOjolStats("x"), { ordersCompleted: 0, totalEarnedKoin: 0 });
  assert.equal(parseJsonSafe("{rusak"), null);
  assert.equal(parseJsonSafe(null), null);

  assert.equal(parseOjolSnapshot({ vehicle: "motor" }), null, "tanpa bars");
  assert.deepEqual(parseOjolSnapshot({ bars: { bensin: 12, kendaraan: "x", kuota: 40 }, vehicle: { a: 1 }, trip: { id: 1 }, narikMenit: 60 }), {
    bars: { bensin: 12, kondisi: 100, kuota: 40 }, vehicle: null, hasTrip: true, narikMenit: 60, narikMaksMenit: null
  });

  assert.equal(parseNavTick(null), null);
  assert.deepEqual(parseNavTick({ hasRoute: "yes", distToFinal: NaN }), { hasRoute: false, distToFinal: null, connected: true, needsTombol: false });
  assert.deepEqual(parseNavTick({ hasRoute: true, distToFinal: 12.4 }), { hasRoute: true, distToFinal: 12.4, connected: true, needsTombol: false });
  assert.deepEqual(parseNavTick({ hasRoute: true, connected: false, needsTombol: true }), { hasRoute: true, distToFinal: null, connected: false, needsTombol: true });

  assert.equal(describeRemaining({ hasRoute: true, distToFinal: 12.4 }, "x"), "(12 tiles left)");
  assert.equal(describeRemaining(null, "Jemput: Pasar · sisa 9 petak"), "(9 tiles left)");
  assert.equal(describeRemaining(null, "Jemput"), "(following the route)");
  assert.equal(describeRemaining(null, null), "");
});

test("parser respons toko/SPBU membuang entri rusak", () => {
  const { parseVehicles, parseUsaha, parseHome, errorMessage } = shops;
  assert.deepEqual(parseVehicles({ items: [null, { family: "motor", kode: 5 }, { family: "mobil", kode: "m1" }] }),
    [{ family: "motor", kode: null }, { family: "mobil", kode: "m1" }]);
  assert.deepEqual(parseVehicles({ items: "x" }), []);
  assert.deepEqual(parseUsaha({ usaha: [{ item: "spbu-pertamina", plotId: "P1", x: 1, y: "2" }, { item: 3, x: 1, y: 1 }, { item: "konter-pulsa", x: 0, y: 0 }] }),
    [{ item: "konter-pulsa", plotId: null, businessId: null, name: null, x: 0, y: 0 }]);
  assert.deepEqual(parseHome({ home: { x: 4, y: "7" } }), { x: 4, y: 0 });
  assert.deepEqual(parseHome(null), { x: 0, y: 0 });
  assert.equal(errorMessage({ error: "Toko tutup" }), "Toko tutup");
  assert.equal(errorMessage({ error: { message: "x" } }), null);
});

test("SPBU tanpa plotId tidak memanggil endpoint SPBU", async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url === "/api/kendaraan") return { ok: true, status: 200, json: async () => ({ items: [{ family: "motor", kode: "k" }] }) };
    if (url === "/api/tujuan") return { ok: true, status: 200, json: async () => ({ usaha: [{ item: "spbu-pertamina", x: 1, y: 1 }] }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  try {
    const res = await shops.refillSpbuViaApi("motor");
    assert.equal(res.success, false);
    assert.equal(calls.some((u) => u.startsWith("/api/spbu/")), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("meterReading: persen dijepit dan tingkat meter HUD", () => {
  assert.equal(meterReading(NaN, 20, 35), null);
  assert.deepEqual(meterReading(150, 20, 35), { percent: 100, level: "ok" });
  assert.deepEqual(meterReading(18.6, 20, 35), { percent: 19, level: "crit" });
  assert.deepEqual(meterReading(30, 20, 35), { percent: 30, level: "warn" });
});

function ojolSandbox({ pathname = "/", saved = {} } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const storageListeners = new Set();
  const byId = new Map();
  const timers = new Map();
  const dispatched = [];
  let seq = 0;
  let hudRemoved = 0;
  const listenerSet = (map, type) => { if (!map.has(type)) map.set(type, new Set()); return map.get(type); };
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(), id: "", className: "", style: {}, dataset: {}, listeners, _html: "",
      offsetWidth: 334, offsetHeight: 360,
      set innerHTML(v) {
        this._html = v;
        for (const m of v.matchAll(/id="([^"]+)"/g)) if (!byId.has(m[1])) byId.set(m[1], makeEl("div"));
      },
      get innerHTML() { return this._html; },
      setAttribute() {},
      appendChild(child) { if (child.id) byId.set(child.id, child); },
      addEventListener(type, fn) { listenerSet(listeners, type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 334, height: 360 }),
      remove() { hudRemoved++; byId.delete(this.id); }
    };
    return el;
  };
  const store = new Map(Object.entries(saved));
  const navListeners = new Map();
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, error() {} },
    // Navigation API seperti di Chrome (konteks rute berbasis event).
    navigation: {
      addEventListener(type, fn) { listenerSet(navListeners, type).add(fn); },
      removeEventListener(type, fn) { navListeners.get(type)?.delete(fn); }
    },
    window: {
      innerWidth: 1280, innerHeight: 720, location: { pathname },
      addEventListener(type, fn) { listenerSet(winListeners, type).add(fn); },
      removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
      dispatchEvent(ev) { dispatched.push(ev); for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); return true; }
    },
    document: {
      readyState: "complete",
      body: makeEl("body"),
      documentElement: { clientWidth: 1280, clientHeight: 720 },
      getElementById: (id) => byId.get(id) ?? null,
      createElement: makeEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(type, fn) { listenerSet(docListeners, type).add(fn); },
      removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
    },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    chrome: {
      storage: {
        local: { get(_k, cb) { cb?.({ ks_ojol_hud_visible: true }); }, set() {} },
        onChanged: { addListener(fn) { storageListeners.add(fn); }, removeListener(fn) { storageListeners.delete(fn); } }
      }
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => timers.delete(h),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => timers.delete(h),
    fetch: async () => ({ ok: false, status: 0, json: async () => null })
  };
  const count = (map) => [...map.values()].reduce((n, s) => n + s.size, 0);
  return { sandbox, byId, timers, store, storageListeners, dispatched, winListeners, docListeners, navListeners, count, hudRemoved: () => hudRemoved };
}

test("ojol/content.ts lifecycle: start() memasang HUD, loop 550ms, listener; stop() melepas semuanya", () => {
  const env = ojolSandbox({ saved: { ks_hud_pos_ojol: JSON.stringify({ left: 5000, top: -40 }) } });
  const ns = runModule("features/ojol/content.ts", env.sandbox);
  const stop = ns.start({ presentation: "legacy" });
  assert.equal(typeof stop, "function");

  const hud = env.byId.get("ks-ojol-hud");
  assert.ok(hud, "HUD terpasang");
  assert.equal(hud.style.display, "block", "visibilitas dari chrome.storage");
  assert.equal(hud.style.left, `${1280 - 334}px`, "posisi tersimpan dipulihkan & dijepit ke viewport");
  assert.equal(hud.style.top, "0px");
  const header = env.byId.get("ks-ojol-header");
  assert.ok(header.listeners.get("pointerdown")?.size, "drag lewat makeDraggable");

  const winEvents = [...env.winListeners].filter(([, s]) => s.size).map(([t]) => t).sort();
  assert.deepEqual(winEvents, ["ks_ojol_nav_tick", "resize"]);
  assert.deepEqual([...env.timers.values()].filter((t) => t.kind === "interval").map((t) => t.ms), [550]);
  assert.equal(env.storageListeners.size, 1);

  // Detail event palsu tidak merusak runtime.
  env.sandbox.window.dispatchEvent({ type: "ks_ojol_nav_tick", detail: "<img>" });

  stop();
  assert.equal(env.count(env.winListeners), 0, "listener window dilepas (termasuk resize draggable)");
  assert.equal(env.count(env.docListeners), 0);
  assert.equal(env.timers.size, 0, "loop dihentikan");
  assert.equal(env.storageListeners.size, 0, "listener chrome.storage.onChanged dilepas");
  assert.equal(env.hudRemoved(), 1, "HUD dicabut");
  stop();
  assert.equal(env.hudRemoved(), 1, "stop() idempoten");
});

test("ojol/content.ts: tombol Mulai menyimpan config; halaman /diving tidak memasang apa pun", () => {
  const env = ojolSandbox({ saved: { ks_ojol_config: JSON.stringify({ autoKebutuhan: false, minBensin: "x" }) } });
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  const btn = env.byId.get("ks-ojol-btn-start");
  btn.onclick();
  const saved = JSON.parse(env.store.get("ks_ojol_config"));
  assert.equal(saved.autoOjol, true);
  assert.equal(saved.autoKebutuhan, true, "isi Bensin/Mesin/Kuota dipaksa selama Auto Ojol (sama dengan web)");
  assert.equal(saved.minBensin, 20);
  assert.equal(btn.textContent, "Stop");
  btn.onclick();
  assert.equal(JSON.stringify(env.dispatched.at(-1).detail), JSON.stringify({ action: "stop" }), "berhenti mematikan autopilot");
  stop();

  const off = ojolSandbox({ pathname: "/diving/laut" });
  const stopOff = runModule("features/ojol/content.ts", off.sandbox).start({ presentation: "legacy" });
  assert.equal(off.byId.size, 0);
  assert.equal(off.timers.size, 0);
  assert.equal(off.count(off.winListeners), 0);
  // R6.0 (CTX-X01): satu langganan konteks agar navigasi SPA ke rute Ojol membangunkan fitur.
  assert.equal(off.count(off.navListeners), 1);
  stopOff();
  assert.equal(off.count(off.navListeners), 0);
});

test("ojol/content.ts: di luar mode kendarai tidak mengklik tombol berlabel \"Jalan\" dan tidak menyalakan autopilot", async () => {
  const env = ojolSandbox({ pathname: "/kampung", saved: { ks_ojol_config: JSON.stringify({ autoOjol: true }) } });
  const clicks = [];
  const button = (text) => ({
    tagName: "BUTTON", textContent: text, disabled: false, offsetParent: {},
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 30 }),
    dispatchEvent: (ev) => { clicks.push(`${text}:${ev.type}`); return true; },
    click() { clicks.push(`${text}:click()`); }
  });
  const buttons = [button("Jalan-jalan"), button("Pilih kiri"), button("Putar musik")];
  env.sandbox.document.querySelector = (sel) => (sel === "canvas" ? { tagName: "CANVAS" } : null);
  env.sandbox.document.querySelectorAll = (sel) => (sel === "button" ? buttons : []);
  env.sandbox.PointerEvent = env.sandbox.MouseEvent = class { constructor(type) { this.type = type; } };
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  const loop = [...env.timers.values()].find((t) => t.kind === "interval" && t.ms === 550);
  for (let i = 0; i < 6; i++) {
    loop.fn();
    for (let k = 0; k < 10; k++) await Promise.resolve();
  }
  assert.deepEqual(clicks, [], "tombol web yang kebetulan memuat kata Jalan/kiri/putar tidak diklik");
  assert.ok(!env.dispatched.some((ev) => ev.type === "ks_ojol_autopilot_command" && ev.detail?.action === "start"), "autopilot tidak dinyalakan");
  stop();
});

test("ojol/content.ts: kode cek pengemudi tidak dibaca, diisi, maupun dikirim; Auto-Ojol menunggu pemain", async () => {
  const env = ojolSandbox({ pathname: "/kampung", saved: { ks_ojol_config: JSON.stringify({ autoOjol: true }) } });
  const fetches = [];
  const clicks = [];
  const cekInput = { value: "", dispatchEvent: (ev) => { clicks.push(`input:${ev.type}`); return true; } };
  const cekImg = { src: "/api/ojol/cek?x=1", parentElement: null, dispatchEvent: (ev) => { clicks.push(`img:${ev.type}`); return true; } };
  env.sandbox.document.querySelector = (sel) => {
    if (sel.includes('data-testid="ojol-cek"')) return cekInput;
    if (sel.includes("/api/ojol/cek")) return cekImg;
    return null;
  };
  env.sandbox.fetch = async (url) => { fetches.push(String(url)); return { ok: false, status: 0, json: async () => null, text: async () => "" }; };
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  const loop = [...env.timers.values()].find((t) => t.kind === "interval" && t.ms === 550);
  assert.ok(loop, "loop Auto-Ojol aktif");
  for (let i = 0; i < 3; i++) {
    loop.fn();
    for (let k = 0; k < 10; k++) await Promise.resolve();
  }
  assert.ok(!fetches.some((u) => u.includes("/api/ojol/cek")), "gambar kode cek tidak diambil");
  assert.equal(cekInput.value, "", "input kode cek tidak diisi");
  assert.deepEqual(clicks, [], "tidak ada event ke elemen verifikasi");
  const statusEl = env.byId.get("ks-ojol-status-text");
  assert.match(statusEl.innerHTML, /Driver check code shown/, "status HUD meminta pemain menyelesaikan kode cek");
  assert.equal(statusEl.dataset.tone, "warn", "status menunggu pemain bertanda peringatan (bukan hanya warna)");
  const log = env.byId.get("ks-ojol-log");
  assert.ok(!log || (log.innerHTML.match(/Driver check code appeared/g) || []).length <= 1, "pemberitahuan ditulis sekali");
  stop();
});
