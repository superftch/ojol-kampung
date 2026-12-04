// R3: HUD persisten (Ojol, Kerja, Kebutuhan, Minigame, TPU) tanpa emoji/glyph di teks extension;
// makna status lewat tone (ikon + data-tone), bukan warna atau emoji. Diuji lewat nilai ekspor & render.
import test from "node:test";
import assert from "node:assert/strict";

const lint = await import("../scripts/check-ui-text.ts");
const { OJOL_STATUS } = await import("../src/features/ojol/content.ts");
const { OJOL_TEXT, ojolHudHtml } = await import("../src/features/ojol/hud.ts");
const { KERJA_STATUS } = await import("../src/features/kerja/content.ts");
const { KERJA_TEXT, renderKerjaHudHtml } = await import("../src/features/kerja/hud.ts");
const { DEFAULT_KERJA_CONFIG } = await import("../src/features/kerja/engine.ts");
const { KEBUTUHAN_STATUS } = await import("../src/features/kebutuhan/content.ts");
const { KEBUTUHAN_TEXT } = await import("../src/features/kebutuhan/hud.ts");
const { NEED_META } = await import("../src/features/kebutuhan/engine.ts");
const { MINIGAME_ERROR } = await import("../src/features/minigame/content.ts");
const { MINIGAME_TEXT } = await import("../src/features/minigame/hud.ts");
const { MINIGAME_META } = await import("../src/features/minigame/engine.ts");
const { TPU_TEXT, tpuStatusTone } = await import("../src/features/tpu/hud.ts");
const { BENDA_TPU } = await import("../src/features/tpu/engine.ts");

/** Semua string yang dihasilkan tabel teks (fungsi dipanggil dengan argumen contoh). */
function textsOf(table) {
  const out = [];
  for (const [key, value] of Object.entries(table)) {
    if (typeof value === "string") out.push([key, value]);
    else if (typeof value === "function") {
      const args = Array.from({ length: value.length }, (_, i) => (i === 0 ? "Item" : 3));
      const result = value(...args);
      if (typeof result === "string") out.push([key, result]);
    }
  }
  return out;
}

test("tabel teks HUD persisten bebas emoji & glyph ikon", () => {
  const tables = { OJOL_STATUS, OJOL_TEXT, KERJA_STATUS, KERJA_TEXT, KEBUTUHAN_STATUS, KEBUTUHAN_TEXT, MINIGAME_ERROR, MINIGAME_TEXT, TPU_TEXT };
  for (const [name, table] of Object.entries(tables)) {
    for (const [key, text] of textsOf(table)) assert.deepEqual(lint.checkGlyphs(text), [], `${name}.${key}: ${text}`);
  }
  // Kedua builder status yang dulu memakai flag boolean.
  for (const on of [true, false]) {
    assert.deepEqual(lint.checkGlyphs(OJOL_STATUS.refillOption(on)), []);
    assert.deepEqual(lint.checkGlyphs(TPU_TEXT.lines(on)), []);
  }
  for (const mode of ["kilat", "jalan"]) {
    assert.deepEqual(lint.checkGlyphs(TPU_TEXT.modeSwitched(mode)), []);
    assert.deepEqual(lint.checkGlyphs(TPU_TEXT.autoStarted(mode)), []);
  }
});

test("META buatan extension tidak membawa emoji; label game tetap", () => {
  for (const meta of Object.values(NEED_META)) {
    assert.equal("icon" in meta, false, meta.label);
    assert.deepEqual(lint.checkGlyphs(meta.label), [], meta.label);
  }
  assert.equal(NEED_META.bensin.label, "Bensin");
  assert.equal(NEED_META.kendaraan.label, "Mesin");
  for (const meta of Object.values(MINIGAME_META)) assert.equal("icon" in meta, false, meta.name);
  for (const benda of BENDA_TPU) assert.equal("icon" in benda, false, benda.nama);
  assert.equal(TPU_TEXT.nextTarget("Sumur tua"), "Next target: Sumur tua");
});

test("TPU: tone status cari dari kode state game (bukan teks)", () => {
  assert.equal(tpuStatusTone("siap"), "ok");
  assert.equal(tpuStatusTone("semua"), "ok");
  assert.equal(tpuStatusTone("jeda"), "wait");
  assert.equal(tpuStatusTone("bukan-jam"), "info");
  assert.equal(tpuStatusTone("nonaktif"), "warn");
  assert.equal(tpuStatusTone("selesai-kunjungan"), "warn");
  assert.equal(tpuStatusTone("tak-terbaca"), "fail");
});

test("header HUD memakai ikon aktivitas & tombol tutup SVG berlabel", () => {
  const ojol = ojolHudHtml();
  assert.match(ojol, /data-icon="ojol"/);
  assert.match(ojol, /aria-label="Hide panel" title="Hide panel"><svg[^>]*data-icon="close"/);
  const kerja = renderKerjaHudHtml(DEFAULT_KERJA_CONFIG);
  assert.match(kerja, /data-icon="kerja"/);
  assert.match(kerja, /aria-label="Refresh Kantor status"><svg[^>]*data-icon="refresh"/);
  assert.match(kerja, /aria-label="Open the Kantor room in the game"><svg[^>]*data-icon="open"/);
  for (const html of [ojol, kerja]) assert.doesNotMatch(html, /\p{Extended_Pictographic}|×</u);
});
