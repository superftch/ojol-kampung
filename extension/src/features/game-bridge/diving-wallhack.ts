// Wallhack ikan & kerang diving: overlay ESP 2D di atas canvas game dan "chams" 3D: berlian
// berwarna di setiap ikan yang digambar menembus batu, plus model ikan game (bila sudah dibuat)
// ikut menembus dinding. Game hanya membuat/menampilkan model ikan dalam radius pandang 16-42 m,
// jadi penanda berlian adalah satu-satunya cara ikan jauh tetap terlihat. Default mati; diatur lewat ks_fish_wallhack_config /
// ks_shell_wallhack_config. Objek scene (kamera, mesh, material) berasal dari engine game.
import type { Lifecycle } from "../../shared/lifecycle.ts";
import divingHunt from "../diving/hunt.ts";
import { callMethod, isObj, isVec3, numOr, type Obj, type Vec3 } from "./guards.ts";
import {
  chamsDiamondSize, commitOverlayMesh, createSceneOverlayMesh, DIAMOND_VERTICES, scenePos, sceneFishEntries, sceneKerang,
  writeDiamond
} from "./diving-scene.ts";

const OVERLAY_ID = "ks-diving-fish-esp-overlay";
const CHAMS_MAX_FISH_PER_COLOR = 96;

/** Warna hex CSS ESP → angka warna Three.js. */
export const hexColorNumber = (hex: string): number => Number.parseInt(hex.replace("#", ""), 16) || 0xffffff;

export interface WallhackDeps {
  scene(): unknown;
  /** Indeks kerang target auto-pilot (bukan target ikan saja), atau null. */
  activeShellId(): number | null;
  /** Indeks ikan target berburu, atau null. */
  activeFishId(): unknown;
  reachable(): Map<unknown, boolean> | null;
}

export interface FishWallhackConfig { esp2d?: boolean; chams3d?: boolean; filter?: string }

export function parseFishWallhackConfig(v: unknown): FishWallhackConfig {
  const d = isObj(v) ? v : {};
  const out: FishWallhackConfig = {};
  if (typeof d.esp2d === "boolean") out.esp2d = d.esp2d;
  if (typeof d.chams3d === "boolean") out.chams3d = d.chams3d;
  if (typeof d.filter === "string") out.filter = d.filter;
  return out;
}

/**
 * Warna kotak ESP ikan: merah kabur, hijau target, lalu per jenis. Kanvas overlay di atas adegan
 * 3D gelap (bukan HUD krem), jadi warna terang ini fungsional dan tidak memakai token HUD.
 */
export function fishEspColor(kaburT: unknown, jenisId: unknown, isTarget: boolean): string {
  if (typeof kaburT === "number" && kaburT > 0) return "#ef4444"; // design-allow: warna ESP kanvas (ikan kabur)
  if (isTarget) return "#4ade80"; // design-allow: warna ESP kanvas (target)
  if (jenisId === "barakuda") return "#f97316"; // design-allow: warna ESP kanvas per jenis ikan
  if (jenisId === "kerapu" || jenisId === "udang") return "#facc15"; // design-allow: warna ESP kanvas per jenis ikan
  if (jenisId === "kakap" || jenisId === "baronang" || jenisId === "kepiting") return "#22d3ee"; // design-allow: warna ESP kanvas per jenis ikan
  return "#c084fc"; // design-allow: warna ESP kanvas per jenis ikan
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Ikan mentah sc.tangkapan.ekor lolos filter wallhack (mis. hanya tombak/tangan/mahal). */
function matchesFilter(e: Obj, filter: string): boolean {
  const j = isObj(e.j) ? e.j : null;
  return divingHunt.matchesFishWallhackFilter({
    sudah: Boolean(e.sudah),
    diambil: Boolean(e.diambil),
    cara: str(e.cara),
    jenis: str(e.jenis),
    j: j ? { cara: str(j.cara), id: str(j.id) } : undefined
  }, filter);
}

type Projector = (world: Vec3) => { x: number; y: number } | null;

/**
 * Proyektor titik dunia ke layar lewat kamera Three.js milik game, dibuat sekali per frame: arah
 * kamera dihitung sekali (getWorldDirection memperbarui matriks dunia kamera) dan satu vektor
 * dipakai ulang untuk semua entitas, agar ESP tidak membuat ratusan objek per frame (jeda GC).
 * Hasil null bila titik di belakang kamera.
 */
export function createProjector(cam: Obj, camPos: Obj & Vec3, width: number, height: number): Projector | null {
  try {
    const Ctor = camPos.constructor;
    if (typeof Ctor !== "function") return null;
    const v: unknown = Reflect.construct(Ctor, []);
    if (!isObj(v) || typeof v.project !== "function" || typeof v.set !== "function") return null;

    let dir: Vec3 | null = null;
    if (typeof cam.getWorldDirection === "function") {
      const d: unknown = Reflect.construct(Ctor, []);
      callMethod(cam, "getWorldDirection", d);
      if (isVec3(d)) dir = { x: d.x, y: d.y, z: d.z };
    }
    const cx = camPos.x, cy = camPos.y, cz = camPos.z;

    return (world) => {
      try {
        if (dir && (world.x - cx) * dir.x + (world.y - cy) * dir.y + (world.z - cz) * dir.z <= 0.1) return null;
        callMethod(v, "set", world.x, world.y, world.z);
        callMethod(v, "project", cam);
        if (!isVec3(v) || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z) || v.z > 1) return null;
        return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height };
      } catch {
        return null;
      }
    };
  } catch {
    return null;
  }
}

function drawLabel(ctx: CanvasRenderingContext2D, label: string, anchorX: number, boxTop: number, color: string): void {
  ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
  const tw = ctx.measureText(label).width;
  const lx = anchorX - tw / 2 - 4;
  const ly = boxTop - 17;
  ctx.fillStyle = "rgba(6, 17, 26, 0.78)"; // design-allow: latar label ESP kanvas di atas adegan 3D
  ctx.fillRect(lx, ly, tw + 8, 15);
  ctx.fillStyle = color;
  ctx.fillText(label, lx + 4, ly + 11);
}

interface MatSaved { depthTest: unknown; fog: unknown; emissive: unknown; emissiveIntensity: unknown }

export function createDivingWallhack(life: Lifecycle, deps: WallhackDeps) {
  const fishState = { esp2d: false, chams3d: false, filter: "all" };
  const shellState = { esp2d: false };
  const origObjProps = new WeakMap<object, { renderOrder: unknown; frustumCulled: unknown }>();
  const origMatProps = new WeakMap<object, MatSaved>();
  const modifiedNodes = new Set<Obj>();
  const chamsMeshes = new Map<string, { mesh: Obj; arr: Float32Array }>();
  let rafRunning = false;

  const anyActive = () => fishState.esp2d || fishState.chams3d || shellState.esp2d;
  // Loop per-frame hanya hidup di /diving; ensureLoop() dipanggil lagi oleh liveTick saat kembali.
  const onDivingPage = () => location.pathname.startsWith("/diving");

  function ensureCanvas(targetCanvas: unknown): { overlay: HTMLCanvasElement; w: number; h: number } | null {
    const existing = document.getElementById(OVERLAY_ID);
    let canvas: HTMLCanvasElement;
    if (existing instanceof HTMLCanvasElement) {
      canvas = existing;
    } else {
      canvas = document.createElement("canvas");
      canvas.id = OVERLAY_ID;
      // design-allow: kanvas overlay ESP fungsional; hanya tata letak (posisi, lapisan, tampil).
      canvas.style.cssText = ["position:fixed", "pointer-events:none", "z-index:2147483639", "display:none"].join(";");
      document.body.appendChild(canvas);
    }
    if (!(targetCanvas instanceof Element)) {
      canvas.style.display = "none";
      return null;
    }
    const rect = targetCanvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      canvas.style.display = "none";
      return null;
    }
    // Tulis style hanya bila posisi/ukuran berubah: tulisan tiap frame membuat
    // getBoundingClientRect frame berikutnya memaksa layout ulang.
    const rectKey = `${rect.left},${rect.top},${rect.width},${rect.height}`;
    if (canvas.style.display !== "block" || canvas.dataset.ksRect !== rectKey) {
      canvas.dataset.ksRect = rectKey;
      canvas.style.display = "block";
      canvas.style.left = `${rect.left}px`;
      canvas.style.top = `${rect.top}px`;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { overlay: canvas, w, h };
  }

  function hideCanvas(): void {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay instanceof HTMLCanvasElement && overlay.style.display !== "none") {
      const ctx = overlay.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, overlay.width, overlay.height);
      overlay.style.display = "none";
    }
  }

  function renderShells(sc: Obj, project: Projector, p: Vec3, ctx: CanvasRenderingContext2D): void {
    const kerang = sceneKerang(sc);
    if (!shellState.esp2d || !kerang) return;
    const activeShellId = deps.activeShellId();
    const reachMap = deps.reachable();

    for (const raw of kerang) {
      if (!isObj(raw) || raw.dibuka) continue;
      const k = isObj(raw.k) ? raw.k : {};
      const sx = numOr(k.x, 0);
      const sy = (typeof raw.y === "number" ? raw.y : -(numOr(k.d, 0) || 1)) + 0.3;
      const sz = numOr(k.z, 0);

      const pCenter = project({ x: sx, y: sy, z: sz });
      const pTop = project({ x: sx, y: sy + 0.5, z: sz });
      const anchor = pCenter || pTop;
      if (!anchor) continue;

      const dist = Math.round(Math.hypot(sx - p.x, sy - p.y, sz - p.z));
      const d = typeof k.d === "number" ? k.d : Math.abs(numOr(raw.y, 0) || 0);
      const isTarget = activeShellId !== null && activeShellId === k.i;
      const isUnreachable = reachMap ? reachMap.get(k.i) === false : false;

      // Label kanvas teks polos: nilai mutiara per kategori kedalaman (bukan ikon/emoji).
      let color = "#64748b"; // design-allow: warna ESP kanvas (kerang dangkal)
      let reward = "";
      if (d >= 40) reward = " · 300";
      else if (d >= 18) reward = " · 100";
      if (isUnreachable) color = "#ef4444"; // design-allow: warna ESP kanvas (tak terjangkau)
      else if (isTarget) color = "#38bdf8"; // design-allow: warna ESP kanvas (target)
      else if (d >= 40) color = "#c084fc"; // design-allow: warna ESP kanvas (kerang langka)
      else if (d >= 18) color = "#facc15"; // design-allow: warna ESP kanvas (kerang biasa)

      const boxH = pCenter && pTop
        ? Math.max(16, Math.min(120, Math.abs(pCenter.y - pTop.y) * 2.1))
        : Math.max(14, Math.min(90, 520 / Math.max(3, dist)));
      const boxW = boxH * 1.25;
      const by = anchor.y - boxH / 2;

      ctx.strokeStyle = color;
      ctx.lineWidth = isTarget ? 2.2 : 1.5;
      ctx.strokeRect(anchor.x - boxW / 2, by, boxW, boxH);

      ctx.fillStyle = isUnreachable ? "#ef4444" : (dist <= 3.2 ? "#4ade80" : color); // design-allow: titik ESP kanvas (jangkauan)
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
      ctx.fill();

      const suffix = isUnreachable ? " [blocked]" : isTarget ? " [target]" : "";
      drawLabel(ctx, `#${String(k.i)}${reward} · ${dist}m${suffix}`, anchor.x, by, color);
    }
  }

  function renderEsp(scRaw: unknown): void {
    const sc = isObj(scRaw) ? scRaw : null;
    const cam = sc && isObj(sc.cam) ? sc.cam : null;
    const p = scenePos(sc);
    if (!(fishState.esp2d || shellState.esp2d) || !sc || !cam || !p) {
      hideCanvas();
      return;
    }
    const renderer = isObj(sc.renderer) ? sc.renderer : null;
    const targetCanvas = renderer?.domElement || document.querySelector("canvas");
    const info = ensureCanvas(targetCanvas);
    if (!info) return;
    const { overlay, w, h } = info;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    callMethod(cam, "updateMatrixWorld");
    const camPos = isVec3(cam.position) ? cam.position : null;
    if (!camPos) return;
    const project = createProjector(cam, camPos, w, h);
    if (!project) return;

    if (shellState.esp2d) renderShells(sc, project, p, ctx);

    const ekor = sceneFishEntries(sc);
    if (!fishState.esp2d || !ekor) return;
    const activeTargetId = deps.activeFishId();

    for (const e of ekor) {
      if (!isObj(e) || !isObj(e.t) || !isObj(e.j) || !isVec3(e.pos)) continue;
      if (!matchesFilter(e, fishState.filter)) continue;
      const pos = e.pos;
      const halfH = Math.max(0.22, (numOr(e.t.panjang, 0) || 0.4) * 0.45);
      const pCenter = project({ x: pos.x, y: pos.y, z: pos.z });
      const pTop = project({ x: pos.x, y: pos.y + halfH, z: pos.z });
      const anchor = pCenter || pTop;
      if (!anchor) continue;

      const dist = Math.round(Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z));
      const isTarget = activeTargetId !== null && activeTargetId === e.t.i;
      const isFleeing = typeof e.kaburT === "number" && e.kaburT > 0;
      const color = fishEspColor(e.kaburT, e.j.id, isTarget);

      const boxH = pCenter && pTop
        ? Math.max(16, Math.min(140, Math.abs(pCenter.y - pTop.y) * 2.2))
        : Math.max(14, Math.min(100, 600 / Math.max(3, dist)));
      const boxW = boxH * 1.4;
      const by = anchor.y - boxH / 2;

      ctx.strokeStyle = color;
      ctx.lineWidth = isTarget || isFleeing ? 2 : 1.5;
      ctx.strokeRect(anchor.x - boxW / 2, by, boxW, boxH);

      // Dot tengah: hijau jika dalam jangkauan tangkap, merah jika kabur, kuning jika di luar jangkauan
      const reachM = e.j.cara === "tangan" ? 2.2 : 7.0;
      ctx.fillStyle = isFleeing ? "#ef4444" : (dist <= reachM ? "#4ade80" : "#fbbf24"); // design-allow: titik ESP kanvas (jangkauan tangkap)
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2);
      ctx.fill();

      const method = e.j.cara === "tangan" ? " [hand]" : "";
      const statusSuffix = isFleeing ? " [fleeing]" : isTarget ? " [target]" : "";
      drawLabel(ctx, `${String(e.j.nama || e.j.id)} ${dist}m${method}${statusSuffix}`, anchor.x, by, color);
    }
  }

  const materialsOf = (node: Obj): Obj[] =>
    (Array.isArray(node.material) ? node.material : [node.material]).filter(isObj);

  function restoreNode(node: Obj): void {
    const objSaved = origObjProps.get(node);
    if (objSaved) {
      node.renderOrder = objSaved.renderOrder;
      node.frustumCulled = objSaved.frustumCulled;
      origObjProps.delete(node);
    }
    for (const mat of materialsOf(node)) {
      const saved = origMatProps.get(mat);
      if (!saved) continue;
      mat.depthTest = saved.depthTest;
      mat.fog = saved.fog;
      if (isObj(mat.emissive) && saved.emissive) callMethod(mat.emissive, "copy", saved.emissive);
      if (typeof saved.emissiveIntensity === "number") mat.emissiveIntensity = saved.emissiveIntensity;
      mat.needsUpdate = true;
      origMatProps.delete(mat);
    }
    modifiedNodes.delete(node);
  }

  function applyNode(node: Obj): void {
    if (!node.isMesh || !node.material) return;
    if (!origObjProps.has(node)) origObjProps.set(node, { renderOrder: node.renderOrder, frustumCulled: node.frustumCulled });
    node.renderOrder = 999;
    node.frustumCulled = false;
    for (const mat of materialsOf(node)) {
      if (!origMatProps.has(mat)) {
        origMatProps.set(mat, {
          depthTest: mat.depthTest,
          fog: mat.fog,
          emissive: isObj(mat.emissive) && typeof mat.emissive.clone === "function" ? callMethod(mat.emissive, "clone") : null,
          emissiveIntensity: mat.emissiveIntensity
        });
        mat.needsUpdate = true;
      }
      mat.depthTest = false;
      mat.fog = false;
    }
    modifiedNodes.add(node);
  }

  function restoreAll(): void {
    for (const node of Array.from(modifiedNodes)) restoreNode(node);
  }

  function chamsMesh(sc: Obj, color: string): { mesh: Obj; arr: Float32Array } | null {
    const hit = chamsMeshes.get(color);
    if (hit && hit.mesh.parent === sc.scene) return hit;
    if (hit) callMethod(hit.mesh.parent, "remove", hit.mesh);
    const made = createSceneOverlayMesh(sc, {
      maxVertices: CHAMS_MAX_FISH_PER_COLOR * DIAMOND_VERTICES,
      color: hexColorNumber(color),
      opacity: 0.8
    });
    if (made) chamsMeshes.set(color, made);
    else chamsMeshes.delete(color);
    return made;
  }

  function hideChamsMarkers(): void {
    for (const { mesh } of chamsMeshes.values()) mesh.visible = false;
  }

  function removeChamsMarkers(): void {
    for (const { mesh } of chamsMeshes.values()) callMethod(mesh.parent, "remove", mesh);
    chamsMeshes.clear();
  }

  /** Berlian tembus-dinding untuk semua ikan yang lolos filter, dikelompokkan per warna. */
  function syncChamsMarkers(sc: Obj, ekor: unknown[]): void {
    const p = scenePos(sc);
    const activeTargetId = deps.activeFishId();
    const counts = new Map<string, number>();
    for (const e of ekor) {
      if (!isObj(e) || !isObj(e.t) || !isObj(e.j) || !isVec3(e.pos)) continue;
      if (!matchesFilter(e, fishState.filter)) continue;
      const color = fishEspColor(e.kaburT, e.j.id, activeTargetId !== null && activeTargetId === e.t.i);
      const made = chamsMesh(sc, color);
      if (!made) continue;
      const dist = p ? Math.hypot(e.pos.x - p.x, e.pos.y - p.y, e.pos.z - p.z) : 10;
      const { halfW, halfH } = chamsDiamondSize(e.t.panjang, dist);
      const center = { x: e.pos.x, y: e.pos.y + halfH * 0.6, z: e.pos.z };
      counts.set(color, writeDiamond(made.arr, counts.get(color) ?? 0, center, halfW, halfH));
    }
    for (const [color, { mesh }] of chamsMeshes) commitOverlayMesh(mesh, counts.get(color) ?? 0);
  }

  function syncChams(scRaw: unknown): void {
    const sc = isObj(scRaw) ? scRaw : null;
    const ekor = sceneFishEntries(scRaw);
    if (!fishState.chams3d || !sc || !ekor) {
      if (modifiedNodes.size > 0) restoreAll();
      hideChamsMarkers();
      return;
    }
    syncChamsMarkers(sc, ekor);
    const activeNodes = new Set<Obj>();
    for (const e of ekor) {
      if (!isObj(e) || !isObj(e.g) || typeof e.g.traverse !== "function") continue;
      if (!matchesFilter(e, fishState.filter)) continue;
      callMethod(e.g, "traverse", (node: unknown) => {
        if (isObj(node) && node.isMesh && node.material) {
          activeNodes.add(node);
          applyNode(node);
        }
      });
    }
    for (const node of Array.from(modifiedNodes)) {
      if (!activeNodes.has(node)) restoreNode(node);
    }
  }

  function loop(): void {
    if (life.disposed) {
      rafRunning = false;
      return;
    }
    const onPage = onDivingPage();
    const active = anyActive() && onPage;
    const sc = onPage ? deps.scene() : null; // di luar /diving: sembunyikan overlay & pulihkan material
    renderEsp(sc);
    syncChams(sc);
    if (active && typeof requestAnimationFrame === "function") requestAnimationFrame(loop);
    else rafRunning = false;
  }

  function ensureLoop(): void {
    if (anyActive() && onDivingPage() && !rafRunning && typeof requestAnimationFrame === "function") {
      rafRunning = true;
      requestAnimationFrame(loop);
    }
  }

  life.listen<CustomEvent<unknown>>(window, "ks_fish_wallhack_config", (e) => {
    const cfg = parseFishWallhackConfig(e.detail);
    if (cfg.esp2d !== undefined) fishState.esp2d = cfg.esp2d;
    if (cfg.chams3d !== undefined) fishState.chams3d = cfg.chams3d;
    if (cfg.filter !== undefined) fishState.filter = cfg.filter;
    const sc = deps.scene();
    renderEsp(sc);
    syncChams(sc);
    ensureLoop();
  });

  life.listen<CustomEvent<unknown>>(window, "ks_shell_wallhack_config", (e) => {
    const d = e.detail;
    if (isObj(d) && typeof d.esp2d === "boolean") shellState.esp2d = d.esp2d;
    renderEsp(deps.scene());
    ensureLoop();
  });

  life.add(() => {
    restoreAll();
    removeChamsMarkers();
    document.getElementById(OVERLAY_ID)?.remove();
  });

  return { ensureLoop };
}
