// Pembaca DOM game mancing (hanya baca, tanpa klik dan tanpa state): panel/sheet yang menghalangi,
// stok umpan di chip, dan Sonar (kedalaman, keramaian, bar 0-5). Akar dokumen dan pembaca gaya
// bisa disuntikkan untuk pengujian.

type StyleOf = (el: Element) => Pick<CSSStyleDeclaration, "display" | "visibility" | "opacity" | "fill" | "backgroundColor">;

const defaultStyleOf: StyleOf = (el) => getComputedStyle(el);

/** Panel game yang menghalangi loop (toko, kapal, tas, kru, cara main). */
const BLOCKING_SHEETS = [
  '[data-testid="pancing-toko"]',
  '[data-testid="pancing-kapal"]',
  '[data-testid="pancing-tas"]',
  '[data-testid="pancing-kru"]',
  '[data-testid="pancing-cara"]'
];

/** Elemen modal terlihat: bukan bagian HUD kita, tidak aria-hidden/disembunyikan, ukuran > 0. */
export function isVisibleModalElement(el: Element | null | undefined, styleOf: StyleOf = defaultStyleOf): boolean {
  if (!el) return false;
  if (typeof el.closest === "function" && el.closest("#ks-mancing-hud")) return false;
  if (typeof el.getAttribute === "function" && el.getAttribute("aria-hidden") === "true") return false;
  try {
    const st = styleOf(el);
    if (st && (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0)) return false;
  } catch { /* elemen sudah lepas */ }
  if (typeof el.getBoundingClientRect === "function") {
    try {
      const rect = el.getBoundingClientRect();
      if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
    } catch { /* elemen sudah lepas */ }
  }
  return true;
}

/**
 * Panel game terbuka yang menghalangi loop, atau null. Kartu hasil tangkapan (pancing-hasil)
 * ditangani handleCatch; kartu ajakan naik kapal ditangani autoAcceptAjakan, jadi keduanya
 * bukan penghalang.
 */
export function getOpenSheetElement(root: ParentNode = document, styleOf: StyleOf = defaultStyleOf): Element | null {
  for (const sel of BLOCKING_SHEETS) {
    const el = root.querySelector(sel);
    if (isVisibleModalElement(el, styleOf)) return el;
  }
  const pancingRoot = root.querySelector('[data-testid="pancing"]');
  if (!pancingRoot || typeof pancingRoot.querySelectorAll !== "function") return null;
  for (const dlg of Array.from(pancingRoot.querySelectorAll('[role="dialog"]'))) {
    const testId = typeof dlg.getAttribute === "function" ? dlg.getAttribute("data-testid") : "";
    if (testId === "pancing-hasil") continue;
    if (testId === "pancing-ajakan" || dlg.closest?.('[data-testid="pancing-ajakan"]') || dlg.querySelector?.('[data-testid="pancing-ajakan-naik"]')) continue;
    if (isVisibleModalElement(dlg, styleOf)) return dlg;
  }
  return null;
}

/** Sisa stok umpan dari chip umpan game; -1 bila chip tidak ada. */
export function readUmpanStok(root: ParentNode = document): number {
  const btnUmpan = root.querySelector('[data-testid="pancing-umpan"]');
  if (!btnUmpan) return -1;
  const bEl = btnUmpan.querySelector("b");
  if (bEl) {
    const val = parseInt((bEl.textContent || "").trim(), 10);
    return Number.isNaN(val) ? 0 : val;
  }
  const match = (btnUmpan.textContent || "").trim().match(/(\d+)\s*$/);
  return match ? parseInt(match[1]!, 10) : 0;
}

const RGB_RE = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i;

/** Kecerahan warna CSS rgb()/rgba() × opacity; null bila bukan rgb. */
export function colorBrightness(color: string, opacity = 1): number | null {
  const m = color.match(RGB_RE);
  if (!m) return null;
  const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
  return (0.299 * parseFloat(m[1]!) + 0.587 * parseFloat(m[2]!) + 0.114 * parseFloat(m[3]!)) * alpha * opacity;
}

/** Jumlah bar Sonar menyala (0-5) dari aria-label, atribut, atau kecerahan bar; null bila tak terbaca. */
export function countLitSonarBars(sonarEl: Element | null | undefined, styleOf: StyleOf = defaultStyleOf): number | null {
  if (!sonarEl) return null;
  const ariaBarMatch = (sonarEl.getAttribute("aria-label") || "").match(/(\d)\s*\/\s*5/);
  if (ariaBarMatch) return parseInt(ariaBarMatch[1]!, 10);

  let barNodes: Element[] | null = null;
  const svgRects = sonarEl.querySelectorAll("svg rect");
  if (svgRects.length === 5) {
    barNodes = Array.from(svgRects);
  } else {
    for (const el of [sonarEl, ...Array.from(sonarEl.querySelectorAll("*"))]) {
      if (el.children.length !== 5) continue;
      const kids = Array.from(el.children);
      if (kids.every((k) => (k.textContent || "").trim() === "")) {
        barNodes = kids;
        break;
      }
    }
  }
  if (!barNodes || barNodes.length !== 5) return null;

  // 1. Atribut aktif eksplisit
  const explicit = barNodes.filter((b) =>
    b.hasAttribute("data-nyala") || b.hasAttribute("data-aktif") || b.hasAttribute("data-on") || b.getAttribute("aria-current") === "true"
  ).length;
  if (explicit > 0) return explicit;

  // 2. Kecerahan warna & opacity (bar menyala jauh lebih terang)
  let lit = 0;
  for (const bar of barNodes) {
    try {
      const cs = styleOf(bar);
      const opacity = parseFloat(cs.opacity);
      const color = bar.tagName.toLowerCase() === "rect" ? (cs.fill || cs.backgroundColor || "") : (cs.backgroundColor || cs.fill || "");
      const brightness = colorBrightness(color, Number.isFinite(opacity) ? opacity : 1);
      if (brightness !== null && brightness >= 115) lit++;
    } catch { /* bar sudah lepas */ }
  }
  return lit;
}

export interface SonarReading {
  depth: number;
  crowd: "Sepi" | "Lumayan" | "Ramai" | "unknown";
  bars: number | null;
  raw: string;
}

/** Data Sonar dari HUD game: kedalaman (m), keramaian, dan jumlah bar. */
export function readSonar(root: ParentNode = document, styleOf: StyleOf = defaultStyleOf): SonarReading {
  const sonarEl = root.querySelector('[data-testid="pancing-sonar"]');
  if (!sonarEl) return { depth: 0, crowd: "unknown", bars: null, raw: "" };
  const aria = sonarEl.getAttribute("aria-label") || "";
  const text = sonarEl.textContent || "";

  const depthMatch = aria.match(/Kedalaman\s*(\d+)/i) ?? text.match(/(\d+)\s*m/i);
  const depth = depthMatch ? parseInt(depthMatch[1]!, 10) : 0;

  const ariaLower = aria.toLowerCase();
  const crowd = ariaLower.includes("ramai") || text.includes("Ramai") ? "Ramai"
    : ariaLower.includes("lumayan") || text.includes("Lumayan") ? "Lumayan"
    : "Sepi";
  return { depth, crowd, bars: countLitSonarBars(sonarEl, styleOf), raw: aria || text };
}

export function formatSonarText(sonar: Pick<SonarReading, "depth" | "crowd" | "bars"> | null | undefined): string {
  if (!sonar || sonar.depth <= 0) return "-";
  const barSuffix = typeof sonar.bars === "number" ? ` · ${sonar.bars}/5` : "";
  return `${sonar.depth}m (${sonar.crowd}${barSuffix})`;
}
