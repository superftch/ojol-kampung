// R3 (docs/DESIGN-SYSTEM.md §2, §4, §5, §9): token bersama, sistem ikon SVG lokal, baris log
// bertone, dan aturan tata kelola desain. Diuji lewat perilaku fungsi & aset nyata.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { icon, hydrateIcons, isIconName, ICON_MAP } = await import("../src/shared/icons/icon.ts");
const { ICON_PATHS, LUCIDE_VERSION } = await import("../src/shared/icons/icon-paths.generated.ts");
const shell = await import("../src/shared/hud-shell.ts");
const lint = await import("../scripts/check-ui-text.ts");
const { HUD_PANELS } = await import("../src/shared/hud-registry.ts");

// --- Ikon --------------------------------------------------------------------------------------

test("icon(): static decorative SVG with currentColor stroke and a semantic id", () => {
  const svg = icon("refresh");
  assert.match(svg, /^<svg class="kp-icon kp-icon--md" data-icon="refresh" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.match(svg, /focusable="false"/);
  assert.doesNotMatch(svg, /<script|\son\w+=|href=|style=/i, "no active content");
  assert.match(icon("close", { size: "xs" }), /kp-icon--xs/);
});

test("icon(): meaningful icons get an escaped accessible name; unknown ids render nothing", () => {
  const svg = icon("warning", { label: 'Low "fuel" <now>' });
  assert.match(svg, /role="img" aria-label="Low &quot;fuel&quot; &lt;now&gt;"/);
  assert.doesNotMatch(svg, /aria-hidden/);
  assert.equal(icon("not-an-icon"), "");
  assert.equal(isIconName("toString"), false, "prototype keys are not icons");
  assert.equal(isIconName("home"), true);
});

test("every semantic id resolves to vendored Lucide shapes (static elements only)", () => {
  assert.match(LUCIDE_VERSION, /^\d+\.\d+\.\d+$/);
  for (const [name, lucide] of Object.entries(ICON_MAP)) {
    const shapes = ICON_PATHS[lucide];
    assert.ok(shapes, `${name} → ${lucide} missing`);
    for (const el of shapes.match(/<[^>]+>/g)) {
      assert.match(el, /^<(path|circle|rect|line|polyline|polygon|ellipse)\s[^<>]*\/>$/, `${lucide}: ${el}`);
    }
  }
  const licence = fs.readFileSync(path.join(extDir, "src/shared/icons/LICENSE-lucide.txt"), "utf8");
  assert.match(licence, /ISC License/);
  assert.match(licence, /Feather/, "MIT notice for Feather-derived icons retained");
});

test("hydrateIcons fills [data-icon] placeholders and reports unknown ids", () => {
  const make = (name, size) => ({ dataset: { icon: name, ...(size ? { iconSize: size } : {}) }, innerHTML: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const ok = make("home", "lg");
  const bad = make("nope");
  const unknown = hydrateIcons({ querySelectorAll: () => [ok, bad] });
  assert.match(ok.innerHTML, /data-icon="home"/);
  assert.match(ok.innerHTML, /kp-icon--lg/);
  assert.equal(ok.attrs["aria-hidden"], "true");
  assert.equal(bad.innerHTML, "", "unknown id leaves the placeholder empty");
  assert.deepEqual(unknown, ["nope"]);
});

test("HUD registry uses registered icon ids, never emoji", () => {
  for (const p of HUD_PANELS) {
    assert.equal(isIconName(p.icon), true, `${p.id}: ${p.icon}`);
    assert.deepEqual(lint.checkGlyphs(p.label), [], p.label);
  }
});

// --- Log & status bertone ----------------------------------------------------------------------

test("log entries carry tone as metadata; copy/export text stays plain", () => {
  const e = shell.logEntry("Sold 3 fish", "ok", "10:00:00");
  assert.deepEqual(e, { time: "10:00:00", text: "Sold 3 fish", tone: "ok" });
  assert.equal(shell.logText(e), "[10:00:00] Sold 3 fish");
  assert.equal(shell.logText("[09:00:00] legacy line"), "[09:00:00] legacy line");
  assert.deepEqual(shell.logEntry("Neutral", undefined, "10:00:01"), { time: "10:00:01", text: "Neutral" });
});

test("log rows render time, tone icon and escaped message; no icon without tone", () => {
  const row = shell.logRowHtml(shell.logEntry("<b>x</b>", "fail", "10:00:00"));
  assert.match(row, /^<div class="kp-log-row" data-tone="fail"><time>10:00:00<\/time><svg [^>]*data-icon="failure"/);
  assert.match(row, /<span>&lt;b&gt;x&lt;\/b&gt;<\/span><\/div>$/);
  assert.doesNotMatch(shell.logRowHtml(shell.logEntry("plain", undefined, "10:00:00")), /<svg/);
  assert.equal(shell.TONE_ICON.warn, "warning");
});

test("incremental log plan works with typed entries (compared by identity)", () => {
  const a = shell.logEntry("a", "ok", "1");
  const b = shell.logEntry("b", undefined, "2");
  const c = shell.logEntry("c", "warn", "3");
  assert.deepEqual(shell.planLogUpdate([b, a], [c, b, a]), { kind: "prepend", added: 1, removeTail: 0 });
  assert.deepEqual(shell.planLogUpdate([b, a], [b, a]), { kind: "same" });
  assert.deepEqual(shell.planLogUpdate([c, b, a], [shell.logEntry("d", "ok", "4"), c, b]), { kind: "prepend", added: 1, removeTail: 1 });
});

test("setToneText: icon + text + data-tone, and no DOM write when unchanged", () => {
  let writes = 0;
  const el = { dataset: {}, _html: "", set innerHTML(v) { writes++; this._html = v; }, get innerHTML() { return this._html; } };
  shell.setToneText(el, "Low fuel", "warn");
  assert.equal(el.dataset.tone, "warn");
  assert.match(el.innerHTML, /data-icon="warning".*<span>Low fuel<\/span>$/);
  shell.setToneText(el, "Low fuel", "warn");
  assert.equal(writes, 1, "same text & tone: untouched");
  shell.setToneText(el, "Ready");
  assert.equal(el.dataset.tone, undefined);
  assert.equal(el.innerHTML, "<span>Ready</span>");
  assert.equal(writes, 2);
});

test("setToneText: empty text with a tone renders nothing (no orphan icon, no tone colour)", () => {
  const el = { dataset: {}, innerHTML: "" };
  shell.setToneText(el, "Online", "ok");
  shell.setToneText(el, "", "ok");
  assert.equal(el.innerHTML, "");
  assert.equal(el.dataset.tone, undefined);
  assert.equal(shell.toneHtml("", "ok"), "");
});

test("bindMinimize renders chevron icons (no CSS glyph) and persists state", () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let html = 0;
  const attrs = {};
  const button = { dataset: {}, title: "", setAttribute(k, v) { attrs[k] = v; }, _h: "", set innerHTML(v) { html++; this._h = v; }, get innerHTML() { return this._h; } };
  const body = { style: { display: "" } };
  const ctl = shell.bindMinimize({ button, body, storageKey: "k__min" });
  assert.match(button.innerHTML, /data-icon="collapse"/);
  assert.equal(attrs["aria-expanded"], "true");
  assert.equal(attrs["aria-label"], "Collapse panel");
  button.onclick();
  assert.equal(ctl.isMinimized(), true);
  assert.match(button.innerHTML, /data-icon="expand"/);
  assert.equal(store.get("k__min"), "1");
  assert.equal(body.style.display, "none");
  const before = html;
  ctl.set(true);
  assert.equal(html, before, "unchanged state: icon not rewritten");
  delete globalThis.localStorage;
});

// --- Tata kelola -------------------------------------------------------------------------------

test("glyph rule: emoji and icon glyphs flagged; legitimate Unicode allowed", () => {
  for (const bad of ["✅ Done", "Start ▶", "⚠️ Low", "🎣 Mancing", "↻", "● Live", "★ Best"]) {
    assert.notDeepEqual(lint.checkGlyphs(bad), [], bad);
  }
  for (const good of ["Balai Desa → Masjid", "2 × 3", "Resets 00:00–03:00 WIB", "Loading…", "Fuel 20% · Vehicle 90%", "−5 koin", "≥ 30%"]) {
    assert.deepEqual(lint.checkGlyphs(good), [], good);
  }
});

test("design rules flag presentation code, not identifiers or annotated canvas code", () => {
  const rules = (src, file = "src/features/x/hud.ts") => lint.checkDesignLines(file, src).map((f) => f.rule);
  assert.deepEqual(rules('const a = `<div style="color: #fff">x</div>`;'), ["color-literal", "inline-style"]);
  assert.deepEqual(rules("el.style.background = c;"), ["inline-style"]);
  assert.deepEqual(rules("el.style.display = 'none'; el.style.left = `${x}px`;"), [], "layout-only inline styles are fine");
  assert.deepEqual(rules('const css = "backdrop-filter: blur(4px)";'), ["effect"]);
  assert.deepEqual(rules('const h = `<span data-icon="nope"></span>`;'), ["unknown-icon"]);
  assert.deepEqual(rules('const h = `<button type="button">${icon("close")}</button>`;'), ["icon-button-name"]);
  assert.deepEqual(rules('const h = `<button type="button" aria-label="Close">${icon("close")}</button>`;'), []);
  assert.deepEqual(rules('// design-allow: radar dot colour (functional canvas)\nctx.fillStyle = "#ff0000";'), []);
});

test("stylesheet rule: colour literals only inside the token block; no glyph content or tiny text", () => {
  const css = ":is(.ks-hud) { --kp-x: #fff; }\n/* @end-tokens */\n.a { color: #000; }\n.b::before { content: '▶'; }\n.c { font-size: 10px; }\n.d { color: var(--kp-text); } /* rgba(0,0,0,1) */";
  const found = lint.checkStylesheet("public/hud.css", css).map((f) => [f.line, f.rule]);
  assert.deepEqual(found, [[3, "color-literal"], [4, "icon-glyph"], [5, "text-size"]]);
});

test("shared stylesheet and popup pass the governance and terminology lint", () => {
  const files = ["public/hud.css", "src/entrypoints/popup/index.html", "src/entrypoints/popup/popup.ts", "src/entrypoints/popup/status.ts", "src/shared/hud-shell.ts", "src/shared/ui-text.ts", "src/shared/hud-registry.ts"];
  for (const f of files) {
    assert.deepEqual(lint.checkSource(f, fs.readFileSync(path.join(extDir, f), "utf8")), [], f);
  }
});

// --- Token -------------------------------------------------------------------------------------

const css = fs.readFileSync(path.join(extDir, "public/hud.css"), "utf8");

test("tokens and rules are scoped to extension roots and never style the game page", () => {
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  for (const [, selector, body] of blocks) {
    const clean = selector.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (!clean || clean.startsWith("@") || /^(from|to|\d+%)$/.test(clean)) continue;
    for (const sel of clean.split(/,(?![^(]*\))/).map((x) => x.trim())) {
      // Setiap selektor menyasar akar HUD/popup extension atau id ks-* milik extension.
      assert.match(sel, /\.ks-hud|\.kp-popup|#ks-|\.ks-/, `rule escapes the extension roots: ${sel}`);
      if (/--kp-[\w-]+\s*:/.test(body)) assert.match(sel, /\.ks-hud|\.kp-popup/, `token rule outside roots: ${sel}`);
    }
  }
});

test("cream token pairs meet WCAG AA for text (measured from hud.css)", () => {
  const tokenBlock = css.slice(0, css.indexOf("/* @end-tokens */"));
  const value = (name) => tokenBlock.match(new RegExp(`--kp-${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const surfaces = ["screen", "surface", "raised", "hover"].map(value);
  for (const fg of ["text", "text-muted", "primary", "run-text", "wait-text", "stop-text", "info-text", "currency"]) {
    for (const bg of surfaces) assert.ok(ratio(value(fg), bg) >= 4.5, `${fg} on ${bg}: ${ratio(value(fg), bg).toFixed(2)}`);
  }
  assert.ok(ratio(value("text-on-primary"), value("primary")) >= 4.5, "text on primary");
});
