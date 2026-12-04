// R2 (docs/CONTENT-GUIDELINES.md §4): kontrak formatter tampilan & lint terminologi.
import test from "node:test";
import assert from "node:assert/strict";

const f = await import("../src/shared/format.ts");
const lint = await import("../scripts/check-ui-text.ts");

test("formatKoin: zero, positive, negative, large, fractional, invalid", () => {
  assert.equal(f.formatKoin(0), "0.00 koin");
  assert.equal(f.formatKoin(12.5), "12.50 koin");
  assert.equal(f.formatKoin(-3), "-3.00 koin");
  assert.equal(f.formatKoin(1234567.891), "1,234,567.89 koin");
  assert.equal(f.formatKoin(0.005, 2), "0.01 koin");
  assert.equal(f.formatKoin(-0), "0.00 koin");
  assert.equal(f.formatKoin(7, 0), "7 koin");
  for (const bad of [NaN, Infinity, null, undefined, "12", {}]) assert.equal(f.formatKoin(bad), "– koin");
});

test("milli-koin units are divided by exactly 1000", () => {
  assert.equal(f.milliToKoin(1500), 1.5);
  assert.ok(Number.isNaN(f.milliToKoin("1500")));
  assert.equal(f.formatMilliKoin(1500), "1.50 koin");
  assert.equal(f.formatMilliKoin(1_234_567), "1,234.57 koin");
  assert.equal(f.formatMilliKoin(0), "0.00 koin");
  assert.equal(f.formatMilliKoin(undefined), "– koin");
  // Satuan berbeda → hasil berbeda 1000×; fungsi tidak menebak.
  assert.notEqual(f.formatKoin(1500), f.formatMilliKoin(1500));
});

test("deltas carry an explicit sign; rounding-to-zero negatives show +", () => {
  assert.equal(f.formatKoinDelta(12.5), "+12.50 koin");
  assert.equal(f.formatKoinDelta(-3), "−3.00 koin");
  assert.equal(f.formatKoinDelta(0), "+0.00 koin");
  assert.equal(f.formatKoinDelta(-0.001), "+0.00 koin");
  assert.equal(f.formatMilliKoinDelta(-2500), "−2.50 koin");
  assert.equal(f.formatKoinDelta(NaN), "– koin");
});

test("compact koin for narrow stats", () => {
  assert.equal(f.formatKoinCompact(950), "950 koin");
  assert.equal(f.formatKoinCompact(12_500), "12.5K koin");
  assert.equal(f.formatKoinCompact(1_000), "1K koin");
  assert.equal(f.formatKoinCompact(3_210_000), "3.2M koin");
  assert.equal(f.formatKoinCompact(-44_500), "−44.5K koin");
  assert.equal(f.formatKoinCompact(null), "– koin");
});

test("number, percent and ratio", () => {
  assert.equal(f.formatNumber(1234), "1,234");
  assert.equal(f.formatNumber(1234.56, 1), "1,234.6");
  assert.equal(f.formatNumber("x"), f.UNKNOWN);
  assert.equal(f.formatPercent(41.6), "42%");
  assert.equal(f.formatPercent(0), "0%");
  assert.equal(f.formatPercent(undefined), "–");
  assert.equal(f.formatRatio(3, 12), "3/12");
  assert.equal(f.formatRatio(1200, 5000), "1,200/5,000");
  assert.equal(f.formatRatio(3, NaN), "–");
});

test("formatDuration floors to the second and handles boundaries", () => {
  assert.equal(f.formatDuration(0), "0s");
  assert.equal(f.formatDuration(999), "0s");
  assert.equal(f.formatDuration(45_000), "45s");
  assert.equal(f.formatDuration(59_999), "59s");
  assert.equal(f.formatDuration(60_000), "1m 00s");
  assert.equal(f.formatDuration(125_000), "2m 05s");
  assert.equal(f.formatDuration(3_599_999), "59m 59s");
  assert.equal(f.formatDuration(3_600_000), "1h 0m");
  assert.equal(f.formatDuration(4_800_000), "1h 20m");
  assert.equal(f.formatDuration(-5000), "0s");
  assert.equal(f.formatDuration(NaN), "–");
});

test("formatClockWib always uses Asia/Jakarta and 00 at midnight", () => {
  // 2026-01-01T17:00:00Z = 2026-01-02 00:00 WIB (UTC+7).
  const midnightWib = Date.UTC(2026, 0, 1, 17, 0, 0);
  assert.equal(f.formatClockWib(midnightWib), "00:00 WIB");
  assert.equal(f.formatClockWib(midnightWib + 5 * 60_000 + 7_000, { seconds: true }), "00:05:07 WIB");
  assert.equal(f.formatClockWib(Date.UTC(2026, 0, 1, 16, 59, 0)), "23:59 WIB");
  assert.equal(f.formatClockWib(Date.UTC(2026, 0, 1, 7, 5, 0)), "14:05 WIB");
  assert.equal(f.formatClockWib("nope"), "–");
});

test("formatLogTime is HH:MM:SS 24-hour; invalid is a placeholder", () => {
  assert.match(f.formatLogTime(), /^\d{2}:\d{2}:\d{2}$/);
  const local = new Date(2026, 0, 2, 0, 3, 9).getTime();
  assert.equal(f.formatLogTime(local), "00:03:09");
  assert.equal(f.formatLogTime(new Date(2026, 0, 2, 23, 59, 59).getTime()), "23:59:59");
  assert.equal(f.formatLogTime(NaN), "--:--:--");
});

test("formatTimeRangeWib uses an en dash", () => {
  assert.equal(f.formatTimeRangeWib("23:00", "03:00"), "23:00–03:00 WIB");
});

// --- Lint terminologi --------------------------------------------------------------------------

test("checkText flags Indonesian UI text and banned state words", () => {
  assert.deepEqual(lint.checkText("Gagal memuat data").map((h) => h.rule), ["indonesian"]);
  assert.deepEqual(lint.checkText("Mulai").map((h) => h.rule), ["indonesian"]);
  assert.deepEqual(lint.checkText("Status: IDLE").map((h) => h.rule), ["state-word"]);
  assert.deepEqual(lint.checkText("Couldn't load the Ojol status. Try again."), []);
  // Istilah game dipertahankan dan tidak dihitung.
  assert.deepEqual(lint.checkText("Sell all Kulkas fish at Laut Lepas"), []);
  assert.deepEqual(lint.checkText("🐚 Kerang ESP · Enabled"), []);
});

test("checkSource skips functional contexts and honours narrow annotations", () => {
  const src = [
    'import x from "./mulai-semua.ts";',
    'const a = { "simpan data": 1 };',
    'if (el.textContent === "Jual Semua") go();',
    'console.log("gagal memuat data");',
    'document.querySelector("[aria-label=\'Tutup semua\']");',
    'el.setAttribute("data-state", "sedang jalan");',
    '// ui-text-allow: game DOM text',
    'const gameButton = "Jual semua ikan";',
    'el.textContent = "Gagal memuat status";',
    'el.setAttribute("aria-label", "Tutup panel ini");',
    'el.innerHTML = `<b title="Sembunyikan panel">x</b>`;'
  ].join("\n");
  const found = lint.checkSource("fixture.ts", src);
  assert.deepEqual(found.map((x) => [x.line, x.rule]), [[9, "indonesian"], [10, "indonesian"], [11, "indonesian"]]);
});

test("checkSource flags leaked internals, device log time and ad-hoc koin formatting", () => {
  const src = [
    'el.textContent = "Couldn\'t load /api/minigame";',
    'msg.textContent = `Request failed (HTTP 403)`;',
    'const t = new Date().toTimeString().slice(0, 8);',
    'const s = new Date().toLocaleTimeString("id-ID", { hour12: false });',
    'out.textContent = `${(milli / 1000).toFixed(2)} koin`;'
  ].join("\n");
  const rules = lint.checkSource("fixture.ts", src).map((x) => x.rule).sort();
  assert.deepEqual(rules, ["koin-format", "leaked-internal", "leaked-internal", "log-time", "log-time"]);
});

test("checkSource scans static markup text but not scripts or styles", () => {
  const html = [
    "<style>.x::after { content: 'Memuat data'; }</style>",
    '<span class="status-val">Memuat...</span>',
    '<button title="Tutup panel">x</button>',
    "<span>Loading…</span>",
    "<script>const a = 'gagal memuat';</script>"
  ].join("\n");
  assert.deepEqual(lint.checkSource("popup.html", html).map((x) => x.line), [2, 3]);
});
