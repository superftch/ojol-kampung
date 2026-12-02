import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");

await import(path.resolve(extDir, "popup.js"));
const {
  formatWibResetCountdown,
  parseBerburuStatus,
  parseMutiaraStatus,
  fetchKampungJson
} = globalThis.__KS_POPUP_STATUS__ || {};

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

  await t.test("popup.html and popup.js wire daily status elements", () => {
    const html = fs.readFileSync(path.resolve(extDir, "popup.html"), "utf-8");
    const js = fs.readFileSync(path.resolve(extDir, "popup.js"), "utf-8");
    assert.match(html, /id="daily-status-card"/, "popup.html missing #daily-status-card");
    for (const id of [
      "status-reset-time",
      "btn-refresh-daily-status",
      "status-berburu-jatah",
      "status-berburu-curug",
      "status-berburu-seberang",
      "status-mutiara-count",
      "status-mutiara-sub"
    ]) {
      assert.match(html, new RegExp(`id="${id}"`), `popup.html missing #${id}`);
      assert.match(js, new RegExp(id), `popup.js missing #${id}`);
    }
  });
});
