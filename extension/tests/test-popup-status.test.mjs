import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

const popup = (await import(path.resolve(extDir, "src/entrypoints/popup/popup.js"))).default;
const {
  formatWibResetCountdown,
  formatTpuAngkerStatus,
  parseBerburuStatus,
  parseMutiaraStatus,
  parseMancingStatus,
  parseOjolStatus,
  parseKebutuhanStatus,
  parseKerjaMalamStatus,
  fetchKampungJson
} = popup || {};

test("Popup daily status helpers", async (t) => {
  await t.test("formatWibResetCountdown computes remaining time until 00:00 WIB", () => {
    // 2026-12-02 18:20:00 WIB = 2026-12-02 11:20:00 UTC -> 5h 40m until 00:00 WIB
    const nowMs = Date.UTC(2026, 11, 2, 11, 20, 0);
    const res = formatWibResetCountdown(nowMs);
    assert.equal(res.resetLabel, "00:00 WIB");
    assert.equal(res.remainText, "5j 40m");
    assert.equal(res.text, "Reset 00:00 WIB (5j 40m)");

    // 2026-12-02 23:45:00 WIB = 2026-12-02 16:45:00 UTC -> 15m
    const lateMs = Date.UTC(2026, 11, 2, 16, 45, 0);
    const lateRes = formatWibResetCountdown(lateMs);
    assert.equal(lateRes.remainText, "15m");
  });

  await t.test("parseBerburuStatus parses kuota babi-hutan, celeng, and daily user quota", () => {
    const parsed = parseBerburuStatus({
      hariIni: 2,
      perHari: 5,
      kuota: { "babi-hutan": 4, celeng: 1 }
    });
    assert.deepEqual(parsed, {
      hariIni: 2,
      perHari: 5,
      babiHutan: 4,
      celeng: 1
    });

    assert.equal(parseBerburuStatus(null), null);
    assert.equal(parseBerburuStatus({}), null);
  });

  await t.test("parseMutiaraStatus computes available pearls and clamps negative values", () => {
    const parsed = parseMutiaraStatus({
      serverTime: "2026-12-02T11:20:00.000Z",
      mutiara: {
        perHari: 7,
        ketemu: 3,
        dipegang: 1,
        langka: { perHari: 2 }
      }
    });
    assert.deepEqual(parsed, {
      tersedia: 4,
      perHari: 7,
      ketemu: 3,
      dipegang: 1,
      langkaPerHari: 2,
      serverTimeMs: Date.UTC(2026, 11, 2, 11, 20, 0)
    });

    const exhausted = parseMutiaraStatus({
      mutiara: { perHari: 7, ketemu: 9 }
    });
    assert.equal(exhausted.tersedia, 0);
    assert.equal(parseMutiaraStatus({}), null);
  });

  await t.test("fetchKampungJson falls back to non-www origin on 401/error", async () => {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.startsWith("https://www.kampungsebelah.com")) {
        return { ok: false, status: 401, json: async () => null };
      }
      return { ok: true, status: 200, json: async () => ({ mutiara: { perHari: 7, ketemu: 2 } }) };
    };
    const res = await fetchKampungJson("/api/diving", mockFetch);
    assert.equal(res.ok, true);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(res.data.mutiara.ketemu, 2);
  });

  await t.test("fetchKampungJson reports authError when both origins return 401", async () => {
    const mockFetch = async () => ({ ok: false, status: 401, json: async () => null });
    const res = await fetchKampungJson("/api/berburu?hutan=buru-curug", mockFetch);
    assert.equal(res.ok, false);
    assert.equal(res.authError, true);
    assert.equal(res.status, 401);
  });

  await t.test("formatTpuAngkerStatus computes active & countdown around 23:00-03:00 WIB", () => {
    // 2026-12-02 20:15:00 WIB = 13:15:00 UTC -> starts in 2j 45m
    const beforeMs = Date.UTC(2026, 11, 2, 13, 15, 0);
    const beforeRes = formatTpuAngkerStatus(beforeMs);
    assert.equal(beforeRes.active, false);
    assert.equal(beforeRes.remainText, "2j 45m");
    assert.equal(beforeRes.label, "Mulai 2j 45m");

    // 2026-12-02 23:30:00 WIB = 16:30:00 UTC -> active, 3j 30m left until 03:00 WIB
    const activeNightMs = Date.UTC(2026, 11, 2, 16, 30, 0);
    const activeNightRes = formatTpuAngkerStatus(activeNightMs);
    assert.equal(activeNightRes.active, true);
    assert.equal(activeNightRes.remainText, "3j 30m");
    assert.equal(activeNightRes.label, "Aktif · sisa 3j 30m");

    // 2026-12-03 01:45:00 WIB = 2026-12-02 18:45:00 UTC -> active, 1j 15m left
    const earlyMorningMs = Date.UTC(2026, 11, 2, 18, 45, 0);
    const earlyRes = formatTpuAngkerStatus(earlyMorningMs);
    assert.equal(earlyRes.active, true);
    assert.equal(earlyRes.remainText, "1j 15m");
  });

  await t.test("parseMancingStatus computes remaining sell quota and bag capacity", () => {
    const parsed = parseMancingStatus({
      jual: { hariIni: 12, maks: 30 },
      tas: { ikan: 7, maks: 20 }
    });
    assert.deepEqual(parsed, {
      jualHariIni: 12,
      jualMaks: 30,
      sisaJual: 18,
      tasIkan: 7,
      tasMaks: 20,
      sisaTas: 13
    });
    assert.equal(parseMancingStatus({}), null);
  });

  await t.test("parseOjolStatus, parseKebutuhanStatus, and parseKerjaMalamStatus extract summaries", () => {
    const ojol = parseOjolStatus({
      mitra: true,
      enabled: true,
      bars: { bensin: 80, kendaraan: 95, kuota: 60 },
      narikMenit: 120,
      narikMaksMenit: 720,
      trip: null
    });
    assert.equal(ojol.mitra, true);
    assert.equal(ojol.bensin, 80);
    assert.equal(ojol.narikMenit, 120);
    assert.equal(parseOjolStatus({}), null);

    const keb = parseKebutuhanStatus({
      asleep: false,
      kondisi: { bau: false },
      needs: [
        { id: "energi", value: 72 },
        { id: "lapar", value: 24 },
        { id: "haus", value: 65 }
      ]
    });
    assert.equal(keb.minKey, "lapar");
    assert.equal(keb.minLabel, "Lapar");
    assert.equal(keb.minVal, 24);
    assert.equal(parseKebutuhanStatus({}), null);

    const malam = parseKerjaMalamStatus({ enabled: true, buka: true, lampuMati: ["a", "b"] });
    assert.deepEqual(malam, { enabled: true, buka: true, lampuMati: 2 });
  });

  await t.test("popup.html and popup.js wire daily status elements", () => {
    const html = fs.readFileSync(path.resolve(extDir, "src/entrypoints/popup/index.html"), "utf-8");
    const js = fs.readFileSync(path.resolve(extDir, "src/entrypoints/popup/popup.js"), "utf-8");
    assert.match(html, /id="daily-status-card"/, "popup.html missing #daily-status-card");
    for (const id of [
      "status-reset-time",
      "btn-refresh-daily-status",
      "status-berburu-jatah",
      "status-berburu-curug",
      "status-berburu-seberang",
      "status-mutiara-count",
      "status-mutiara-sub",
      "status-mancing-jual",
      "status-mancing-sub",
      "status-tpu-angker",
      "status-tpu-sub",
      "status-aktivitas-summary",
      "status-aktivitas-sub"
    ]) {
      assert.match(html, new RegExp(`id="${id}"`), `popup.html missing #${id}`);
      assert.match(js, new RegExp(id), `popup.js missing #${id}`);
    }
  });
});
