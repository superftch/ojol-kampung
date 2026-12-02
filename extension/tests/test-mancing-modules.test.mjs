// Tes langsung modul murni mancing (settings, report, loot) lewat import, tanpa memotong teks sumber.
import test from "node:test";
import assert from "node:assert/strict";
import * as settings from "../src/features/mancing/settings.ts";
import * as report from "../src/features/mancing/report.ts";
import * as loot from "../src/features/mancing/loot.ts";

test("settings: data tersimpan rusak/asing tidak mengubah konfigurasi", () => {
  const base = { strategiUmpan: "just-go", justGoUmpan: "umpan-cumi", stopRule: "all-full", autoCelup: true };
  for (const junk of [null, "x", 42]) {
    assert.deepEqual(settings.applySavedSettings({ ...base }, junk), base, `input ${JSON.stringify(junk)}`);
  }
  const cfg = settings.applySavedSettings({ ...base }, {
    strategiUmpan: "<script>", justGoUmpan: "umpan-emas", stopRule: 7, autoCelup: "yes", ternakTarget: -5, sellMinPrice: NaN,
    activeTab: "admin", __proto__: { polluted: true }
  });
  assert.equal(cfg.strategiUmpan, "just-go");
  assert.equal(cfg.justGoUmpan, "umpan-cumi");
  assert.equal(cfg.stopRule, "all-full");
  assert.equal(cfg.autoCelup, true);
  assert.equal(cfg.ternakTarget, undefined);
  assert.equal(cfg.activeTab, undefined);
  assert.equal({}.polluted, undefined);
});

test("settings: nilai valid dipulihkan, nilai wajib dipaksa, round-trip stabil", () => {
  const cfg = settings.applySavedSettings({ zeroLossGuard: false, lootMode: "pilih" }, {
    strategiUmpan: "ternak-ikan", ternakMode: "agresif", ternakTarget: 1234.6, sellMinPrice: 1.234, autoUmpan: false,
    stopRule: "sell-full", rodCountMode: "2", sellMethod: "above-min", activeTab: "lobby", crewMode: "numpang"
  });
  assert.equal(cfg.preferredUmpan, "umpan-cacing");
  assert.equal(cfg.ternakTarget, 999);
  assert.equal(cfg.sellMinPrice, 1.23);
  assert.equal(cfg.autoUmpan, true, "Ternak Agresif selalu memakai Auto Umpan");
  assert.equal(cfg.zeroLossGuard, true);
  assert.equal(cfg.lootMode, "jual-semua");
  assert.equal(cfg.crewMode, "pilot");

  const stored = JSON.parse(JSON.stringify(settings.serializeSettings(cfg)));
  const again = settings.applySavedSettings({}, stored);
  for (const key of ["strategiUmpan", "ternakMode", "ternakTarget", "sellMinPrice", "stopRule", "rodCountMode", "sellMethod", "activeTab"]) {
    assert.deepEqual(again[key], cfg[key], key);
  }
  assert.equal(settings.SETTINGS_KEY, "ks_mancing_settings_v1", "kunci v2 dipertahankan");
});

test("report: jam WIB, durasi, dan baris riwayat dari entri lama/rusak", () => {
  const ts = Date.UTC(2026, 11, 3, 17, 5, 9); // 00:05:09 WIB 4 Des
  assert.equal(report.getTodayWibKey(ts), "2026-12-04");
  assert.equal(report.formatCatchClockFull(ts), "00:05:09 WIB");
  assert.equal(report.formatCatchClock("x"), "");
  assert.equal(report.formatDurationCompact(3_725_000), "1j 2m");
  assert.equal(report.formatDurationCompact(-1), "-");
  const row = report.formatHistoryRowData({ name: 42, sellPrice: "mahal", profit: 1.5, action: "jual" });
  assert.equal(row.lineText, "--:-- | --:-- | - | 42 | - | 0.00 | +1.50 | jual");
  assert.equal(report.formatHistoryRowData(null).nameText, "Ikan");
  assert.equal(report.getHistoryActionColor("JUAL", true), "#4ade80");
  assert.equal(report.getHistoryActionColor("aneh", true), "#f87171");
  assert.deepEqual(report.computeMancingTimeStats("bukan array"),
    { sampleCount: 0, waitSampleCount: 0, avgDurationMs: null, avgWaitMs: null, totalDurationMs: 0 });
});

test("loot: harga tertulis diutamakan, lalu perkiraan dari kelas & berat", () => {
  assert.equal(loot.parseListedPrice("Kerapu 2 kg Dijual: 1,6 koin", null), 1.6);
  assert.equal(loot.parseListedPrice("tanpa harga", "Jual +2,05"), 2.05);
  assert.equal(loot.parseListedPrice("tanpa harga", "Jual"), null);
  assert.equal(loot.estimateFishPrice("Sandal jepit", "", ""), 0);
  assert.equal(loot.estimateFishPrice("Tuna", "", "60 kg"), 4);
  assert.equal(loot.estimateFishPrice("Kakap", "", "300 g"), 0.8);
  assert.equal(loot.isTrashLabel("Botol", "", "Sampah laut terangkat"), true);
  assert.equal(loot.evaluateStopRule("all-full", { loaded: false, jualMaks: 1, jualHariIni: 1, tasMaks: 1, tasIkan: 1 }), null);
});
