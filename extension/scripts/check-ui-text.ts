// Lint terminologi teks UI (docs/CONTENT-GUIDELINES.md §8). Dijalankan oleh `npm run lint`.
//
// Membaca sumber sebagai DATA: TypeScript dibuang tipenya dengan esbuild, lalu literal string &
// template dijelajahi dengan acorn. Hanya literal di posisi yang bisa tampil ke pengguna yang
// diperiksa; konteks fungsional dilewati (import, kunci objek, perbandingan, `case`, console.*,
// fetch/path API, selektor DOM, kunci storage). Ini bukan tes perilaku dan bukan bukti bahwa UI
// sudah English — hanya penjaring regresi.
//
// Pengecualian sempit: komentar `// ui-text-allow: <alasan>` di baris yang sama atau baris di atas.
//
// Pemakaian: node scripts/check-ui-text.ts [path…]   (tanpa argumen: seluruh src/)
import { parse } from "acorn";
import { ancestor } from "acorn-walk";
import { transformSync } from "esbuild";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { ICON_MAP } from "../src/shared/icons/icon-map.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Istilah game & teknis yang dipertahankan (CONTENT-GUIDELINES §2.5), dihapus sebelum diperiksa. */
export const GAME_TERMS = [
  "Jam Angker", "Laut Lepas", "Hutan Curug", "Pulau Seberang", "Kerja Malam", "Tas Harian", "Kantor", "SPBU", "Bengkel",
  "Kulkas", "Tas", "Loket", "Diving", "Mancing", "Ojol", "TPU", "Berburu", "Airsoft", "Futsal", "Kerja", "Kebutuhan",
  "Minigame", "Celup", "Lempar", "Sentak", "Gulung", "Umpan", "Jaring", "Joran", "Kerang", "Mutiara", "Celeng", "Urusan",
  "Kejadian", "Absen", "Koin", "koin", "Makan", "Kesehatan", "Fisik", "Rekreasi", "Kebersihan", "WC", "Penampilan", "Rumah",
  "Bensin", "Mesin", "Kuota", "KampungSebelah", "Kampung Sebelah",
  "Usaha", "Tahap", "Bahan baku", "Pemasok", "Percepat", "Warga Plus", "Kavling", "Dermaga", "Kapal nelayan", "habis", "cukup"
];
/** Kata UI Indonesia yang umum (huruf kecil). Istilah game di GAME_TERMS tidak dimasukkan. */
export const INDONESIAN_WORDS = new Set([
  "mulai", "berhenti", "simpan", "batal", "muat", "memuat", "tampil", "sembunyi", "sembunyikan", "aktif", "nonaktif",
  "gagal", "sedang", "belum", "sudah", "pilih", "dipilih", "semua", "hapus", "salin", "unduh", "lipat", "buka", "tutup",
  "siap", "menunggu", "tunggu", "sisa", "jatah", "tidak", "dan", "atau", "untuk", "dengan", "ke", "dari", "yang", "ini",
  "itu", "klik", "tekan", "otomatis", "berjalan", "selesai", "lanjut", "jeda", "perlu", "cek", "ambil", "jual", "beli",
  "pindah", "buang", "lewati", "cari", "kembali", "harian", "hari", "menit", "detik", "baru", "penuh", "kosong", "habis",
  "saja", "akan", "bisa", "dapat", "setelah", "sebelum", "saat", "karena", "masih", "lagi", "ikan", "dijual", "terjual",
  "berhasil", "mencari", "menuju", "ada", "tanpa", "pakai", "atur", "ubah", "perbarui", "muat ulang", "matikan",
  "nyalakan", "mati", "nyala", "diam", "jalan", "berenang", "tersedia", "dipegang", "langka", "ekor", "lunas", "poin",
  "tugas", "kantor", "hadiah", "skor", "klaim", "jam", "buru", "tembak", "lepas", "tarik", "kapal", "pemain", "musuh",
  "target", "lokasi", "posisi", "rute", "jarak", "kecepatan", "mode", "aman", "bahaya", "hiu", "oksigen", "isi",
  "servis", "tidur", "bau", "terlalu", "kurang", "lebih", "maks", "minimal", "maksimal", "ulang", "lain", "per",
  "cepat", "lambat", "pelan", "jalan", "lari", "berhasil", "terima", "kirim", "masuk", "keluar", "naik", "turun", "kiri",
  "kanan", "atas", "bawah", "depan", "belakang", "dekat", "jauh", "besar", "kecil", "tinggi", "rendah", "ramai", "sepi",
  "lumayan", "biasa", "langka", "hilang", "rusak", "segar", "busuk", "terbaik", "termurah", "terdekat", "hasil", "pesan",
  "riwayat", "ringkasan", "utama", "setelan", "pengaturan", "opsi", "lanjutan", "diagnostik", "tentang", "versi", "kosongkan"
]);
/** Kata yang sama persis dengan kata English/teknis; tidak dipakai sebagai bukti bahasa Indonesia. */
const AMBIGUOUS = new Set(["target", "mode", "per", "posisi", "isi", "lokasi", "rute", "skor"]);

const BANNED_STATE = /\b(IDLE|ON|OFF|LIVE|Farming)\b/;

/** Pemanggil yang argumennya bukan teks UI. */
const NON_UI_CALLEES = new Set([
  "fetch", "post", "get", "put", "del", "apiGet", "apiPost", "gameFetch", "postJson", "getJson", "fetchKampungJson",
  "querySelector", "querySelectorAll", "getElementById", "closest", "matches", "getAttribute", "hasAttribute",
  "removeAttribute", "addEventListener", "removeEventListener", "dispatchEvent", "createElement", "getItem", "setItem",
  "removeItem", "includes", "startsWith", "endsWith", "indexOf", "split", "replace", "replaceAll", "match", "test", "RegExp",
  "require", "import", "postMessage", "sendMessage", "send", "dlog", "debugLog", "trace", "reportAvoid", "callMethod",
  "Error", "TypeError", "Symbol", "Number", "parseInt", "parseFloat", "JSON.parse", "localeCompare", "toggle", "contains",
  "has", "delete", "insertAdjacentHTML_position", "setProperty", "getPropertyValue", "padStart", "padEnd", "join",
  "Date.parse", "Intl.DateTimeFormat", "Intl.NumberFormat", "toLocaleTimeString", "toLocaleString", "createTextNode_",
  "find", "filter", "evaluate", "sendManual", "sendCmd", "emit", "telemetry", "kirim", "push_", "Blob", "dataset",
  "URLSearchParams", "URL", "set_", "warn_", "hasText", "lowerHas", "textIncludes", "findButton", "findByText"
]);
/** Objek yang semua pemanggilan metodenya bukan UI. */
const NON_UI_OBJECTS = new Set(["console", "localStorage", "sessionStorage", "chrome", "JSON", "Reflect", "Object", "performance", "navigator"]);
/** Properti yang menerima nilai fungsional, bukan teks. */
const NON_UI_PROPS = new Set([
  "type", "id", "className", "cssText", "href", "src", "key", "code", "action", "aksi", "pilihan", "mode", "kind", "tag",
  "name_", "role", "display", "cursor", "width", "height", "left", "top", "right", "bottom", "transform", "background",
  "color", "position", "zIndex", "opacity", "transition", "pointerEvents", "userSelect", "touchAction", "font", "url",
  "path", "method", "state", "phase", "reason", "level", "tone", "status_", "value_", "event", "src_"
]);

export interface Finding { file: string; line: number; rule: string; text: string }

interface Node { type: string; start: number; end: number; [k: string]: unknown }

const calleeName = (callee: Node): string => {
  if (callee.type === "Identifier") return String(callee.name);
  if (callee.type === "MemberExpression") {
    const obj = callee.object as Node;
    const prop = callee.property as Node;
    const p = prop.type === "Identifier" ? String(prop.name) : "";
    const o = obj.type === "Identifier" ? String(obj.name) : obj.type === "MemberExpression" ? calleeName(obj) : "";
    return o ? `${o}.${p}` : p;
  }
  return "";
};

/** Apakah literal di posisi fungsional (bukan teks UI)? */
function isFunctional(ancestors: Node[]): boolean {
  for (let i = ancestors.length - 2; i >= 0; i--) {
    const parent = ancestors[i]!;
    const child = ancestors[i + 1]!;
    switch (parent.type) {
      case "ImportDeclaration": case "ExportNamedDeclaration": case "ExportAllDeclaration": case "ImportExpression":
        return true;
      case "Property":
        if (parent.key === child && !parent.computed) return true;
        break;
      case "BinaryExpression":
        if (["===", "!==", "==", "!=", "in", "instanceof"].includes(String(parent.operator))) return true;
        break;
      case "SwitchCase":
        if (parent.test === child) return true;
        break;
      case "MemberExpression":
        if (parent.property === child) return true;
        break;
      case "CallExpression": case "NewExpression": {
        const name = calleeName(parent.callee as Node);
        const last = name.split(".").pop() ?? "";
        const first = name.split(".")[0] ?? "";
        if (NON_UI_CALLEES.has(name) || NON_UI_CALLEES.has(last) || NON_UI_OBJECTS.has(first)) return true;
        if (last === "setAttribute") {
          const attr = (parent.arguments as Node[])[0];
          // setAttribute("aria-label"|"title"|"placeholder", teks) = UI; nama atribut & nilai lain bukan.
          if (attr === child) return true;
          const attrName = attr && attr.type === "Literal" ? String(attr.value) : "";
          return !["aria-label", "title", "placeholder", "aria-description", "alt"].includes(attrName);
        }
        return false;
      }
      case "AssignmentExpression": {
        const left = parent.left as Node;
        if (left.type === "MemberExpression") {
          const prop = (left.property as Node).type === "Identifier" ? String((left.property as Node).name) : "";
          const obj = left.object as Node;
          if (NON_UI_PROPS.has(prop)) return true;
          if (obj.type === "MemberExpression" && ["style", "dataset"].includes(String(((obj.property as Node).name)))) return true;
        }
        return false;
      }
      case "TaggedTemplateExpression":
        return true;
      default:
        break;
    }
    if (parent.type.endsWith("Statement") || parent.type === "VariableDeclarator" || parent.type.includes("Function")) break;
  }
  return false;
}

/** Teks yang terlihat dari literal: markup dibuang kecuali title/aria-label/placeholder. */
export function visibleText(raw: string): string {
  if (!/[<>]/.test(raw)) return raw;
  const attrs = [...raw.matchAll(/\b(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  const text = raw
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/<[^>]*$/g, " ")
    .replace(/^[^<]*>/, " ");
  return [text, ...attrs].join(" ");
}

const looksLikeIdentifier = (s: string): boolean => /^[\w$./:#\-[\]=*>~+,()@%'"!?|^&{}]*$/.test(s.trim()) && !/\s/.test(s.trim());

export function checkText(text: string): Array<{ rule: string; text: string }> {
  const out: Array<{ rule: string; text: string }> = [];
  let t = text.replace(/&[a-z]+;|&#\d+;/g, " ");
  for (const term of GAME_TERMS) t = t.split(term).join(" ");
  if (!/[A-Za-z]{2}/.test(t)) return out;
  const words = t.toLowerCase().match(/[a-z]+(?:-[a-z]+)?/g) ?? [];
  const hits = words.filter((w) => INDONESIAN_WORDS.has(w) && !AMBIGUOUS.has(w));
  // Dua kata Indonesia (atau satu kata pada label pendek) = teks UI berbahasa Indonesia.
  if (hits.length >= 2 || (hits.length === 1 && words.length <= 3)) out.push({ rule: "indonesian", text: text.trim() });
  if (BANNED_STATE.test(text)) out.push({ rule: "state-word", text: text.trim() });
  return out;
}

// --- Tata kelola desain (docs/DESIGN-SYSTEM.md §9) ------------------------------------------------
// Sempit dan eksplisit: hanya teks terlihat & kode presentasi. Pengecualian per baris:
// `// design-allow: <alasan>` (kanvas fungsional, pencocok DOM game, data dari server).

/** Emoji (Extended_Pictographic + variation selector) di teks UI buatan extension. */
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{20E3}]/u;
/**
 * Glyph Unicode yang dipakai sebagai ikon. Tanda baca sah (–, −, …, ·, →, ×, ÷, ≥) tidak termasuk;
 * × hanya dilarang bila berdiri sendiri sebagai tombol tutup.
 */
const ICON_GLYPHS = /[\u25A0-\u25FF\u2600-\u26FF\u2700-\u27BF\u2B00-\u2BFF\u23E9-\u23FA\u21BA\u21BB\u27F2\u27F3\u2630\u22EE\u22EF]/u;
const LONE_GLYPH = /^\s*[×✕+−\-]\s*$/;

export function checkGlyphs(text: string): Array<{ rule: string; text: string }> {
  const out: Array<{ rule: string; text: string }> = [];
  if (EMOJI.test(text)) out.push({ rule: "emoji", text: text.trim() });
  else if (ICON_GLYPHS.test(text)) out.push({ rule: "icon-glyph", text: text.trim() });
  return out;
}

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const INLINE_PRESENTATION = /style="[^"]*\b(color|background|border|font|box-shadow|padding|margin|gap|border-radius)\s*:/;
const STYLE_ASSIGN = /\.style\.(color|background|backgroundColor|borderColor|boxShadow|fontSize|fontWeight|fontFamily|filter|padding|margin)\s*=|\.style\.cssText\s*=|setProperty\(\s*["'](color|background|border-color|box-shadow|font-size)["']/;
const EFFECTS = /backdrop-filter|filter\s*:\s*(blur|drop-shadow|brightness)/;
/**
 * Gerak yang disetujui (DESIGN-SYSTEM §6): hanya keyframes bernama ini, hanya transform/opacity.
 * Animasi tak terbatas hanya untuk putaran Refresh (`kp-spin`, terikat [aria-busy]). Keyframes lain,
 * animasi infinite lain, atau keyframes yang menganimasikan bayangan/filter/blur ditolak.
 */
export const APPROVED_KEYFRAMES: Readonly<Record<string, { infinite: boolean }>> = {
  "kp-panel-in": { infinite: false },
  "kp-reveal": { infinite: false },
  "kp-spin": { infinite: true }
};
function motionFindings(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/@keyframes\s+([\w-]+)\s*(\{.*)?/g)) {
    if (!Object.hasOwn(APPROVED_KEYFRAMES, m[1]!)) out.push("effect");
    else if (m[2] && /box-shadow|filter|blur|width|height|top|left/.test(m[2])) out.push("effect");
  }
  for (const m of code.matchAll(/animation(?:-name)?\s*:([^;"`]*)/g)) {
    const value = m[1]!;
    const names = Object.keys(APPROVED_KEYFRAMES).filter((k) => new RegExp(`\\b${k}\\b`).test(value));
    if (/^\s*none\b/.test(value)) continue;
    if (names.length === 0) out.push("effect");
    else if (/\binfinite\b/.test(value) && !names.every((k) => APPROVED_KEYFRAMES[k]!.infinite)) out.push("effect");
  }
  return out;
}
const ICON_REF = /data-icon="([^"$]+)"/g;
const isDesignAllowed = (lines: string[], line: number): boolean =>
  /design-allow:/.test(lines[line - 1] ?? "") || /design-allow:/.test(lines[line - 2] ?? "");

/** Aturan baris untuk kode presentasi TS/HTML (warna, gaya inline, efek, ikon tak terdaftar, tombol ikon tanpa nama). */
export function checkDesignLines(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  const lines = source.split("\n");
  const isHtml = file.endsWith(".html");
  let inStyle = false;
  lines.forEach((l, i) => {
    const n = i + 1;
    if (isHtml && /<style\b/.test(l)) inStyle = true;
    // Komentar bukan kode presentasi: `// …`, `/* … */`, dan baris lanjutan JSDoc ` * …`.
    const code = l.replace(/\/\*.*?\*\//g, "").replace(/(^|[^:])\/\/.*$/, "$1").replace(/^\s*(\/\*\*?|\*).*$/, "");
    const push = (rule: string): void => { if (!isDesignAllowed(lines, n)) findings.push({ file, line: n, rule, text: l.trim().slice(0, 110) }); };
    if (COLOR_LITERAL.test(code) && !/^\s*(import|\/\/)/.test(l)) push("color-literal");
    if (!inStyle && INLINE_PRESENTATION.test(code)) push("inline-style");
    if (STYLE_ASSIGN.test(code)) push("inline-style");
    if (EFFECTS.test(code)) push("effect");
    for (const rule of motionFindings(code)) push(rule);
    for (const m of code.matchAll(ICON_REF)) if (!Object.hasOwn(ICON_MAP, m[1]!)) push("unknown-icon");
    // Tombol ikon-saja: <button …> lalu langsung ikon lalu </button>, tanpa aria-label di tag.
    for (const m of code.matchAll(/<button\b([^>]*)>\s*(\$\{icon\([^)]*\)\}|<span data-icon="[^"]*"[^>]*><\/span>)\s*<\/button>/g)) {
      if (!/aria-label=/.test(m[1]!)) push("icon-button-name");
    }
    if (isHtml && /<\/style>/.test(l)) inStyle = false;
  });
  return findings;
}

/** hud.css: literal warna hanya di blok token (sebelum penanda), tanpa efek berat atau glyph `content`. */
export function checkStylesheet(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  const lines = source.split("\n");
  const tokensEnd = lines.findIndex((l) => l.includes("/* @end-tokens */"));
  lines.forEach((l, i) => {
    const push = (rule: string): void => { if (!/design-allow:/.test(l)) findings.push({ file, line: i + 1, rule, text: l.trim().slice(0, 110) }); };
    const code = l.replace(/\/\*.*?\*\//g, "");
    if (i > tokensEnd && COLOR_LITERAL.test(code)) push("color-literal");
    if (EFFECTS.test(code)) push("effect");
    for (const rule of motionFindings(code)) push(rule);
    const content = code.match(/content:\s*(['"])(.*?)\1/);
    if (content && content[2] && (EMOJI.test(content[2]) || ICON_GLYPHS.test(content[2]) || LONE_GLYPH.test(content[2]))) push("icon-glyph");
    const fs = code.match(/font(?:-size)?:[^;]*?\b(\d+(?:\.\d+)?)px/);
    if (fs && Number(fs[1]) < 11) push("text-size");
  });
  return findings;
}

const isAllowed = (lines: string[], line: number): boolean =>
  /ui-text-allow:/.test(lines[line - 1] ?? "") || /ui-text-allow:/.test(lines[line - 2] ?? "");

/** Markup statis (popup index.html): teks & atribut terlihat per baris, tanpa <script>/<style>. */
export function checkMarkup(file: string, source: string): Finding[] {
  const lines = source.split("\n");
  const findings: Finding[] = [];
  let skip = false;
  lines.forEach((l, i) => {
    if (/<(style|script)\b/.test(l)) skip = true;
    if (!skip && !isAllowed(lines, i + 1)) {
      const visible = visibleText(l);
      for (const hit of [...checkText(visible), ...checkGlyphs(visible)]) findings.push({ file, line: i + 1, rule: hit.rule, text: l.trim() });
    }
    if (/<\/(style|script)>/.test(l)) skip = false;
  });
  return [...findings, ...checkDesignLines(file, source)];
}

export function checkSource(file: string, source: string): Finding[] {
  if (file.endsWith(".css")) return checkStylesheet(file, source);
  if (file.endsWith(".html")) return checkMarkup(file, source);
  const findings: Finding[] = [];
  const lines = source.split("\n");
  // Baris pertama tempat potongan teks muncul di sumber asli (esbuild tidak menjaga nomor baris).
  const lineOf = (needle: string): number => {
    const probe = needle.trim().slice(0, 40);
    const idx = probe ? source.indexOf(probe) : -1;
    return idx < 0 ? 0 : source.slice(0, idx).split("\n").length;
  };
  const report = (rule: string, text: string, needle = text): void => {
    const line = lineOf(needle);
    if (line && isAllowed(lines, line)) return;
    findings.push({ file, line, rule, text: text.length > 110 ? `${text.slice(0, 107)}…` : text });
  };

  // Aturan berbasis kode (bukan literal).
  lines.forEach((l, i) => {
    if (/\.toTimeString\(\)/.test(l) && !isAllowed(lines, i + 1)) findings.push({ file, line: i + 1, rule: "log-time", text: l.trim() });
    if (/toLocaleTimeString\(\s*"id-ID"/.test(l) && !isAllowed(lines, i + 1)) findings.push({ file, line: i + 1, rule: "log-time", text: l.trim() });
  });

  const js = transformSync(source, { loader: "ts", format: "esm", target: "es2022" }).code;
  const ast = parse(js, { ecmaVersion: "latest", sourceType: "module" }) as unknown as Node;
  const visit = (ancestors: Node[], raw: string, needle: string): void => {
    if (!raw.trim() || looksLikeIdentifier(raw)) return;
    if (isFunctional(ancestors)) return;
    const visible = visibleText(raw);
    for (const hit of checkText(visible)) report(hit.rule, hit.text, needle);
    for (const hit of checkGlyphs(visible)) {
      if (!isDesignAllowed(lines, lineOf(needle))) report(hit.rule, hit.text, needle);
    }
    if (LONE_GLYPH.test(visible) && /[×✕]/.test(visible)) report("icon-glyph", visible.trim(), needle);
    if (/\/api\//.test(visible) || /\bHTTP \d{3}\b/.test(visible)) report("leaked-internal", visible.trim(), needle);
  };
  ancestor(ast as never, {
    Literal(n: Node, _s: unknown, anc: Node[]) {
      if (typeof n.value === "string") visit(anc, String(n.value), String(n.value));
    },
    TemplateLiteral(n: Node, _s: unknown, anc: Node[]) {
      const quasis = (n.quasis as Array<{ value: { cooked: string | null; raw: string } }>);
      const joined = quasis.map((q) => q.value.cooked ?? q.value.raw).join(" ⟨⟩ ");
      const firstText = quasis.map((q) => q.value.raw).find((r) => r.trim().length > 3) ?? quasis[0]?.value.raw ?? "";
      visit(anc, joined, firstText);
      const exprs = (n.expressions as Node[]);
      if (/koin/.test(joined) && exprs.some((e) => js.slice(e.start, e.end).includes(".toFixed("))) {
        report("koin-format", joined.trim(), firstText);
      }
    }
  } as never);
  return [...findings, ...checkDesignLines(file, source)];
}

function listFiles(target: string): string[] {
  const st = statSync(target);
  if (st.isFile()) return (target.endsWith(".ts") && !target.endsWith(".d.ts")) || target.endsWith(".html") || target.endsWith(".css") ? [target] : [];
  return readdirSync(target).flatMap((f) => listFiles(path.join(target, f)));
}

/** Modul tanpa teks UI (protokol, data, matematika). Dilewati seluruhnya. */
const SKIP_FILES = [/src\/manifest\.ts$/, /src\/core\//, /\/globals\.d\.ts$/, /src\/shared\/icons\//];

if (import.meta.url === `file://${process.argv[1]}`) {
  const targets = process.argv.slice(2).length ? process.argv.slice(2).map((p) => path.resolve(p)) : [path.join(root, "src"), path.join(root, "public/hud.css")];
  const files = targets.flatMap(listFiles).filter((f) => !SKIP_FILES.some((re) => re.test(f)));
  const findings = files.flatMap((f) => checkSource(path.relative(root, f), readFileSync(f, "utf8")));
  for (const f of findings) console.log(`${f.file}:${f.line}  [${f.rule}]  ${f.text}`);
  if (findings.length) {
    console.error(`\n✖ ui-text: ${findings.length} temuan di ${new Set(findings.map((f) => f.file)).size} berkas (docs/CONTENT-GUIDELINES.md §8).`);
    process.exit(1);
  }
  console.log(`✔ ui-text: ${files.length} berkas bersih.`);
}
