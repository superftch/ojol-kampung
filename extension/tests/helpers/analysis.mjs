// Analisis statis untuk tes arsitektur. Graf import diambil dari resolver esbuild (sama dengan build),
// dan pemeriksaan API memakai AST (acorn) atas kode yang sudah dibuang tipenya oleh esbuild, sehingga
// string, komentar, dan nama properti tidak menghasilkan temuan palsu seperti pencarian teks.
import fs from "node:fs";
import path from "node:path";
import { buildSync, transformSync } from "esbuild";
import * as acorn from "acorn";
import * as walk from "acorn-walk";
import { extDir } from "./bundle.mjs";

export const srcDir = path.join(extDir, "src");
const toRel = (p) => path.relative(srcDir, path.resolve(extDir, p)).split(path.sep).join("/");

/** Semua file sumber (.ts/.js, tanpa .d.ts) relatif ke src/. */
export function sourceFiles() {
  const out = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (/\.(ts|js)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(toRel(full));
    }
  };
  visit(srcDir);
  return out.sort();
}

/** Graf import hasil resolusi esbuild per entrypoint: Map<file, Set<file>> dan file yang terjangkau. */
export function importGraph(entrypoints) {
  const graph = new Map();
  const reach = {};
  for (const [name, entry] of Object.entries(entrypoints)) {
    const { metafile } = buildSync({
      absWorkingDir: extDir, entryPoints: [entry], bundle: true, write: false, metafile: true,
      format: "iife", platform: "browser", logLevel: "silent", define: { __EXTENSION_VERSION__: '"test"' }
    });
    reach[name] = new Set();
    for (const [input, info] of Object.entries(metafile.inputs)) {
      const file = toRel(input);
      reach[name].add(file);
      const deps = graph.get(file) ?? new Set();
      for (const imp of info.imports) if (!imp.external) deps.add(toRel(imp.path));
      graph.set(file, deps);
    }
  }
  return { graph, reach };
}

/** Siklus di graf (daftar jalur), via DFS. */
export function findCycles(graph) {
  const state = new Map();
  const cycles = [];
  const visit = (file, trail) => {
    if (state.get(file) === 2) return;
    if (state.get(file) === 1) { cycles.push([...trail.slice(trail.indexOf(file)), file]); return; }
    state.set(file, 1);
    for (const dep of graph.get(file) ?? []) visit(dep, [...trail, file]);
    state.set(file, 2);
  };
  for (const file of graph.keys()) visit(file, []);
  return cycles;
}

const astCache = new Map();
/** AST modul (tipe TypeScript dibuang esbuild, tanpa bundling). */
export function parseModule(file) {
  if (!astCache.has(file)) {
    const source = fs.readFileSync(path.join(srcDir, file), "utf8");
    const { code } = transformSync(source, { loader: file.endsWith(".ts") ? "ts" : "js", format: "esm", target: "es2022" });
    astCache.set(file, acorn.parse(code, { ecmaVersion: "latest", sourceType: "module", locations: true }));
  }
  return astCache.get(file);
}

/** Nama yang dideklarasikan di file (fungsi, parameter, variabel, import, kelas, catch). */
function declaredNames(ast) {
  const names = new Set();
  const addPattern = (p) => {
    if (!p) return;
    if (p.type === "Identifier") names.add(p.name);
    else if (p.type === "ObjectPattern") p.properties.forEach((q) => addPattern(q.type === "RestElement" ? q.argument : q.value));
    else if (p.type === "ArrayPattern") p.elements.forEach(addPattern);
    else if (p.type === "RestElement") addPattern(p.argument);
    else if (p.type === "AssignmentPattern") addPattern(p.left);
  };
  walk.full(ast, (node) => {
    if (node.type === "VariableDeclarator") addPattern(node.id);
    else if (/Function/.test(node.type)) { if (node.id) names.add(node.id.name); node.params.forEach(addPattern); }
    else if (node.type === "ClassDeclaration" && node.id) names.add(node.id.name);
    else if (node.type === "CatchClause") addPattern(node.param);
    else if (/^Import(Default|Namespace)?Specifier$/.test(node.type)) names.add(node.local.name);
  });
  return names;
}

/** Rantai anggota statis, mis. `chrome.tabs.update` -> ["chrome","tabs","update"]; null bila dinamis. */
export function memberPath(node) {
  const parts = [];
  let cur = node;
  while (cur.type === "MemberExpression") {
    if (cur.computed) {
      if (cur.property.type !== "Literal") return null;
      parts.unshift(String(cur.property.value));
    } else parts.unshift(cur.property.name);
    cur = cur.object;
  }
  if (cur.type !== "Identifier") return null;
  parts.unshift(cur.name);
  return parts;
}

/**
 * Referensi ke global (identifier yang tidak dideklarasikan di file), beserta rantai anggotanya.
 * Hasil: [{ name, path: "chrome.tabs.update", line }].
 */
export function globalReferences(file) {
  const ast = parseModule(file);
  const declared = declaredNames(ast);
  const refs = [];
  walk.fullAncestor(ast, (node, _state, ancestors) => {
    if (node.type !== "Identifier" || declared.has(node.name)) return;
    const parent = ancestors[ancestors.length - 2];
    if (!parent) return;
    if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return;
    if ((parent.type === "Property" || parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") &&
      parent.key === node && !parent.computed && !parent.shorthand) return;
    if (/^(Labeled|Break|Continue)Statement$/.test(parent.type)) return;
    if (/^Export/.test(parent.type) || /Specifier$/.test(parent.type)) return;
    // Naik ke rantai anggota terpanjang: chrome -> chrome.tabs -> chrome.tabs.update
    let top = node;
    for (let i = ancestors.length - 2; i >= 0; i--) {
      const a = ancestors[i];
      if (a.type === "MemberExpression" && a.object === top) top = a;
      else break;
    }
    const parts = memberPath(top) ?? [node.name];
    refs.push({ name: node.name, path: parts.join("."), line: node.loc.start.line });
  });
  return refs;
}

/** Semua pemanggilan fungsi dengan rantai callee statis: [{ callee: "a.b.c", node, ancestors }]. */
export function calls(file) {
  const out = [];
  walk.fullAncestor(parseModule(file), (node, _s, ancestors) => {
    if (node.type !== "CallExpression" && node.type !== "NewExpression") return;
    const parts = node.callee.type === "Identifier" ? [node.callee.name] : node.callee.type === "MemberExpression" ? memberPath(node.callee) : null;
    out.push({ callee: parts ? parts.join(".") : null, node, ancestors: ancestors.slice(0, -1) });
  });
  return out;
}

/** Nilai `type` literal dari objek argumen pertama, mis. sendMessage({ type: "x" }). */
export function literalType(callNode) {
  const arg = callNode.arguments[0];
  if (arg?.type !== "ObjectExpression") return null;
  const prop = arg.properties.find((p) => p.type === "Property" && !p.computed && (p.key.name ?? p.key.value) === "type");
  return prop?.value.type === "Literal" ? prop.value.value : null;
}

/** Fungsi listener untuk addEventListener("<nama>", fn) beserta nama event-nya. */
export function eventListeners(file) {
  const out = [];
  for (const c of calls(file)) {
    if (!c.callee) continue;
    // target.addEventListener("ev", fn) atau lifecycle.listen(target, "ev", fn) (shared/lifecycle.ts)
    const args = c.node.arguments;
    const at = /(^|\.)addEventListener$/.test(c.callee) ? 0 : /(^|\.)listen$/.test(c.callee) && args.length >= 3 ? 1 : -1;
    if (at < 0 || args[at]?.type !== "Literal") continue;
    out.push({ event: String(args[at].value), handler: args[at + 1], line: c.node.loc.start.line });
  }
  return out;
}
