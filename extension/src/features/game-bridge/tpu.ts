// Jembatan scene TPU & Rumah Mbah Rukmi: data posisi live (ks_tpu_data_update) dan perintah stik /
// teleport dari content script TPU. Builder & parser murni; install memasang listener perintah.
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { fiberOf } from "./fiber.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isFiniteNum, isNum, isObj, type Obj, type Vec3 } from "./guards.ts";

export interface TpuData {
  x: number;
  y: number;
  yaw: number;
  diDalam?: boolean;
  sibuk?: boolean;
  jam?: unknown;
  terang?: unknown;
  geledahId: unknown;
  bukaK: unknown;
}

/** Data dari hasil keadaanUsil(); null bila hasil tanpa x/y angka. */
export function tpuDataFromKeadaan(self: Obj, res: unknown): TpuData | null {
  if (!isObj(res) || !isNum(res.x) || !isNum(res.y)) return null;
  return {
    x: res.x,
    y: res.y,
    yaw: isNum(res.yaw) ? res.yaw : 0,
    diDalam: Boolean(res.diDalam),
    sibuk: Boolean(res.sibuk),
    jam: res.jam,
    terang: res.terang,
    geledahId: self.geledahId || null,
    bukaK: self.bukaK || 0
  };
}

/** Data dari instance (inst.me = posisi pemain); null bila me tanpa x/y angka. */
export function tpuDataFromInstance(inst: Obj): TpuData | null {
  const me = isObj(inst.me) ? inst.me : null;
  if (!me || !isNum(me.x) || !isNum(me.y)) return null;
  return {
    x: me.x,
    y: me.y,
    yaw: isNum(inst.yaw) ? inst.yaw : 0,
    geledahId: inst.geledahId || null,
    bukaK: inst.bukaK || 0
  };
}

/** Instance scene TPU dari ref React fiber. */
export const isTpuFiberInstance = (inst: Obj): boolean => isObj(inst.me) && typeof inst.me.x === "number";

/** Detail ks_tpu_set_stick: turn/forward angka hingga (selain itu 0). */
export function parseTpuStick(v: unknown): { turn: number; forward: number } {
  const d = isObj(v) ? v : {};
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return { turn: n(d.turn), forward: n(d.forward) };
}

/** Detail ks_tpu_teleport: x/y angka wajib, h opsional (selain angka = null). */
export function parseTpuTeleport(v: unknown): { x: number; y: number; h: number | null } | null {
  if (!isObj(v) || !isNum(v.x) || !isNum(v.y)) return null;
  return { x: v.x, y: v.y, h: isNum(v.h) ? v.h : null };
}

export function installTpuCommands(life: Lifecycle): void {
  life.listen<CustomEvent<unknown>>(window, "ks_tpu_set_stick", (e) => {
    const inst = getInstance("tpu");
    if (!isObj(inst) || typeof inst.setStick !== "function") return;
    const { turn, forward } = parseTpuStick(e.detail);
    try {
      callMethod(inst, "setStick", turn, forward);
      // Stik game relatif terhadap yaw kamera, dan kamera ikut berputar ke arah jalan (step(): ikutAt).
      // Tahan auto-follow selama autopilot menyetir agar arah stik = arah rute (seperti saat kamera ditarik).
      if ((turn !== 0 || forward !== 0) && isNum(inst.ikutAt)) inst.ikutAt = performance.now() + 400;
    } catch { /* scene TPU sedang dibongkar */ }
  });

  life.listen<CustomEvent<unknown>>(window, "ks_tpu_teleport", (e) => {
    const inst = getInstance("tpu");
    const t = parseTpuTeleport(e.detail);
    if (!isObj(inst) || typeof inst.teleport !== "function" || !t) return;
    try { callMethod(inst, "teleport", t.x, t.y, t.h); } catch { /* scene TPU sedang dibongkar */ }
  });
}

// ---------------------------------------------------------------------------------------------
// State game dari React komponen JelajahTpu (satu-satunya sumber checklist, jeda, jam, benda terdekat)

/** Elemen akar yang dirender JelajahTpu sendiri (bundle 3vnvj5vtantkf.js): fiber.return = komponennya. */
const TPU_ROOT_SELECTORS = ['[data-testid="jelajah-tpu"]', '[data-testid="tpu-suara"]', '[data-testid="tpu-geledah"]'];
const MAX_FIBER_UP = 60;

/** Hasil/progres geledah (`_`): {tahap, perabot, pusaka, kosong, galat}. */
export interface TpuHasilRaw { tahap: "geledah" | "hasil"; perabot: string | null; pusaka: string | null; kecil: boolean; galat: string | null }

export interface TpuFiberState {
  /** Komponen JelajahTpu ditemukan. */
  found: boolean;
  /** Alasan state tidak bisa dibaca (pola hook berbeda dari bundle terverifikasi), atau null. */
  alasan: string | null;
  sesiId: string | null;
  /** props.sesi.hangus (ISO): kunjungan berakhir. */
  hangus: string | null;
  /** `t.pusaka?.aktif !== false`. */
  pusakaAktif: boolean;
  /** `w`: tempat pemain ("gerbang", "tpu", "rumah", ...). */
  tempat: string | null;
  /** `B`: jam server (ms), diperbarui game tiap 1 dtk. */
  serverNow: number | null;
  /** `N.id`: benda yang dipilih game untuk tombol Geledah (tv.w, jarak <= 1,1 m), atau null. */
  dekat: string | null;
  /** `L`: jeda cari berikutnya (ms), atau null. */
  jedaSampai: number | null;
  /** `$`: daftar id benda yang sudah digeledah (state server dari /api/tpu). */
  sudah: string[] | null;
  hasil: TpuHasilRaw | null;
}

const KOSONG: TpuFiberState = {
  found: false, alasan: null, sesiId: null, hangus: null, pusakaAktif: false, tempat: null,
  serverNow: null, dekat: null, jedaSampai: null, sudah: null, hasil: null
};

const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 32 && v.every((x) => typeof x === "string");
const str = (v: unknown, max = 120): string | null => (typeof v === "string" ? v.slice(0, max) : null);

/**
 * Urutan hook JelajahTpu (bundle live 3 Des 2026):
 * c, m, g, y = useRef; x = useMemo; [w] tempat; [j] jumlah warga; [S] volume; [E], [I], [A] boolean;
 * [B] jam server; [N] benda terdekat; [L] jedaSampai; [$] sudah; [_] hasil geledah.
 * Setiap posisi diperiksa bentuknya; satu saja berbeda = state tidak dipakai (tanpa tebakan).
 */
const HOOK_POLA: readonly [string, (v: unknown) => boolean][] = [
  ["ref c", (v) => isObj(v) && "current" in v],
  ["ref m", (v) => isObj(v) && "current" in v],
  ["ref g", (v) => isObj(v) && "current" in v],
  ["ref y", (v) => isObj(v) && "current" in v],
  ["memo x", (v) => Array.isArray(v) && v.length === 2],
  ["tempat", (v) => typeof v === "string"],
  ["warga", (v) => isNum(v)],
  ["volume", (v) => isNum(v)],
  ["kartu", (v) => typeof v === "boolean"],
  ["cerita", (v) => typeof v === "boolean"],
  ["keluar", (v) => typeof v === "boolean"],
  ["server clock", (v) => isFiniteNum(v)],
  ["terdekat", (v) => v === null || (isObj(v) && typeof v.id === "string")],
  ["jeda", (v) => v === null || isFiniteNum(v)],
  ["sudah", isStrArr],
  ["hasil", (v) => v === null || (isObj(v) && (v.tahap === "geledah" || v.tahap === "hasil"))]
];

function hasilRaw(v: unknown): TpuHasilRaw | null {
  if (!isObj(v) || (v.tahap !== "geledah" && v.tahap !== "hasil")) return null;
  const perabot = isObj(v.perabot) ? str(v.perabot.id, 32) : null;
  const pusaka = isObj(v.pusaka) ? v.pusaka : null;
  return { tahap: v.tahap, perabot, pusaka: pusaka ? str(pusaka.nama, 80) ?? "" : null, kecil: Boolean(pusaka?.kecil), galat: str(v.galat, 160) };
}

/** Baca state JelajahTpu dari fiber komponennya (props.sesi + daftar hook). */
export function tpuStateFromComponent(node: Obj): TpuFiberState {
  const props = node.memoizedProps;
  const sesi = isObj(props) && isObj(props.sesi) ? props.sesi : {};
  const base: TpuFiberState = {
    ...KOSONG,
    found: true,
    sesiId: str(sesi.id, 80),
    hangus: str(sesi.hangus, 40),
    pusakaAktif: !isObj(sesi.pusaka) || sesi.pusaka.aktif !== false
  };
  const states: unknown[] = [];
  let hook: unknown = node.memoizedState;
  for (let n = 0; isObj(hook) && n < HOOK_POLA.length; n++) {
    states.push(hook.memoizedState);
    hook = hook.next;
  }
  for (let i = 0; i < HOOK_POLA.length; i++) {
    const [nama, cek] = HOOK_POLA[i] ?? ["?", () => false];
    if (i >= states.length || !cek(states[i])) return { ...base, alasan: `hook #${i} (${nama}) doesn't match the game version` };
  }
  const [, , , , , w, , , , , , B, N, L, $, _] = states;
  return {
    ...base,
    tempat: str(w, 32),
    serverNow: B as number,
    dekat: isObj(N) ? str(N.id, 32) : null,
    jedaSampai: (L as number | null) ?? null,
    sudah: [...($ as string[])],
    hasil: hasilRaw(_)
  };
}

/** Cari fiber `JelajahTpu({sesi, look, nickname, ringan, onSelesai})` dari fiber elemen ke atas. */
export function tpuSudahFromFiber(start: unknown): TpuFiberState {
  let node: unknown = start;
  for (let depth = 0; isObj(node) && depth < MAX_FIBER_UP; depth++) {
    const props = node.memoizedProps;
    const sesi = isObj(props) && isObj(props.sesi) ? props.sesi : null;
    if (sesi && "hangus" in sesi && "id" in sesi) return tpuStateFromComponent(node);
    node = node.return;
  }
  return KOSONG;
}

export function readTpuFiberState(): TpuFiberState {
  for (const sel of TPU_ROOT_SELECTORS) {
    const el = document.querySelector(sel);
    const f = el ? fiberOf(el) : undefined;
    if (!f) continue;
    const res = tpuSudahFromFiber(f);
    if (res.found) return res;
  }
  return KOSONG;
}

// ---------------------------------------------------------------------------------------------
// Penanda garis: tarik garis dari pemain ke setiap benda yang masih bisa digeledah

export interface TpuGarisItem { id: string; x: number; y: number; h: number; color: number }

/** Detail ks_tpu_garis: {on, items[]} (data dari content script divalidasi ulang, maks 12 item). */
export function parseTpuGaris(v: unknown): { on: boolean; items: TpuGarisItem[] } {
  const d = isObj(v) ? v : {};
  const items: TpuGarisItem[] = [];
  if (Array.isArray(d.items)) {
    for (const it of d.items.slice(0, 12)) {
      if (!isObj(it) || typeof it.id !== "string" || !/^[a-z]{1,16}$/.test(it.id)) continue;
      if (!isFiniteNum(it.x) || !isFiniteNum(it.y) || !isFiniteNum(it.h) || !isFiniteNum(it.color)) continue;
      if (Math.abs(it.x) > 500 || Math.abs(it.y) > 500 || Math.abs(it.h) > 100) continue;
      items.push({ id: it.id, x: it.x, y: it.y, h: it.h, color: Math.max(0, Math.min(0xffffff, Math.round(it.color))) });
    }
  }
  return { on: d.on === true, items };
}

/** Vertex per garis: dua pita bersilang (datar & tegak) agar terlihat dari sudut mana pun. */
export const GARIS_VERTICES = 12;

/**
 * Tulis pita a->b selebar `w` ke `out` mulai vertex `at` (koordinat Three.js). Mengembalikan indeks
 * vertex berikutnya, atau `at` bila kapasitas kurang / garis terlalu pendek.
 */
export function writeGaris(out: Float32Array, at: number, a: Vec3, b: Vec3, w: number): number {
  if (out.length < (at + GARIS_VERTICES) * 3) return at;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) return at;
  // Pita datar: geser tegak lurus di bidang tanah. Pita tegak: geser ke atas.
  const px = (-dz / len) * (w / 2);
  const pz = (dx / len) * (w / 2);
  let i = at * 3;
  const quad = (ox: number, oy: number, oz: number): void => {
    const v = [
      [a.x - ox, a.y - oy, a.z - oz], [a.x + ox, a.y + oy, a.z + oz], [b.x + ox, b.y + oy, b.z + oz],
      [a.x - ox, a.y - oy, a.z - oz], [b.x + ox, b.y + oy, b.z + oz], [b.x - ox, b.y - oy, b.z - oz]
    ];
    for (const [x, y, z] of v) { out[i++] = x ?? 0; out[i++] = y ?? 0; out[i++] = z ?? 0; }
  };
  quad(px, 0, pz);
  quad(0, w / 2, 0);
  return at + GARIS_VERTICES;
}

interface ThreeCtors { Mesh: Function; Geom: Function; Attr: Function; Mat: Function; basic: boolean; matType: string }

const MAT_TYPES = new Set(["MeshBasicMaterial", "MeshLambertMaterial", "MeshStandardMaterial", "MeshPhongMaterial"]);

/**
 * Mesh biasa yang aman dijadikan sumber konstruktor. Scene TPU memasang nisan/pohon sebagai InstancedMesh
 * (`pasang()`: new YJ(geom, mat, count), bundle 3vnvj5vtantkf.js); konstruktor itu tanpa `count` tidak
 * menggambar apa pun, jadi hanya `type === "Mesh"` yang dipakai.
 */
export function isPlainMesh(o: unknown): o is Obj {
  return isObj(o) && o.type === "Mesh" && o.isMesh === true && !o.isInstancedMesh && !o.isSkinnedMesh &&
    isObj(o.geometry) && isObj(o.material) && !Array.isArray(o.material);
}

/** Konstruktor Three.js dari objek scene TPU (halaman tidak mengekspos modul THREE). */
function threeCtorsFrom(scene: Obj): ThreeCtors | null {
  let refMesh: Obj | null = null;
  let basicMat: Obj | null = null;
  let anyMat: Obj | null = null;
  try {
    callMethod(scene, "traverse", (o: unknown) => {
      if (!isObj(o)) return;
      // Material boleh dipinjam dari objek apa pun (termasuk InstancedMesh); MeshBasic diutamakan karena
      // tidak butuh cahaya maupun atribut normal.
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!isObj(mat) || typeof mat.type !== "string") continue;
        if (!basicMat && mat.type === "MeshBasicMaterial") basicMat = mat;
        if (!anyMat && MAT_TYPES.has(mat.type)) anyMat = mat;
      }
      if (!refMesh && isPlainMesh(o) && isObj((o.geometry as Obj).attributes)) refMesh = o;
    });
  } catch { return null; }
  const mesh = refMesh as Obj | null;
  if (!mesh) return null;
  const geom = mesh.geometry as Obj;
  const pos = callMethod(geom, "getAttribute", "position");
  if (!isObj(pos) || typeof pos.constructor !== "function" || typeof mesh.constructor !== "function") return null;
  // Geometri referensi bisa subkelas (BoxGeometry, dst.): naik ke BufferGeometry dasar.
  let Geom: unknown = geom.constructor;
  for (let n = 0; typeof Geom === "function" && n < 6; n++) {
    try {
      const g: unknown = Reflect.construct(Geom, []);
      if (isObj(g) && g.type === "BufferGeometry" && g.index === null) break;
    } catch { /* konstruktor butuh argumen */ }
    Geom = Object.getPrototypeOf(Geom);
  }
  const matSrc = (basicMat ?? anyMat) as Obj | null;
  if (!matSrc) return null;
  if (typeof Geom !== "function" || typeof matSrc.constructor !== "function") return null;
  return { Mesh: mesh.constructor, Geom, Attr: pos.constructor, Mat: matSrc.constructor, basic: basicMat !== null, matType: String(matSrc.type) };
}

interface GarisMesh { item: TpuGarisItem; mesh: Obj; mat: Obj; geom: Obj; arr: Float32Array; glow: boolean }

/** Normal (0, 1, 0) untuk semua vertex: material berpencahayaan tanpa atribut normal menghasilkan NaN. */
export function garisNormals(): Float32Array {
  const n = new Float32Array(GARIS_VERTICES * 3);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  return n;
}

/** Array posisi atribut bila berupa Float32Array dengan kapasitas satu garis, selain itu null. */
export function garisArray(v: unknown): Float32Array | null {
  return v instanceof Float32Array && v.length >= GARIS_VERTICES * 3 ? v : null;
}

/** Titik awal garis: dada pemain (posisi scene + 1 m), atau null bila pemain belum ada. */
function playerAnchor(inst: Obj): Vec3 | null {
  const me = isObj(inst.me) ? inst.me : null;
  if (!me || !isFiniteNum(me.x) || !isFiniteNum(me.y)) return null;
  const obj = isObj(me.obj) && isObj(me.obj.position) ? me.obj.position : null;
  const y = obj && isFiniteNum(obj.y) ? obj.y : 0;
  return { x: me.x, y: y + 1, z: me.y };
}

export function installTpuGaris(life: Lifecycle): void {
  let meshes: GarisMesh[] = [];
  let builtFor: unknown = null;
  let builtKey = "";
  let stopFollow: (() => void) | null = null;

  const clear = (): void => {
    stopFollow?.();
    stopFollow = null;
    for (const m of meshes) {
      try {
        callMethod(m.mesh, "removeFromParent");
        callMethod(m.geom, "dispose");
        callMethod(m.mat, "dispose");
      } catch { /* scene sudah dibongkar */ }
    }
    meshes = [];
    builtFor = null;
    builtKey = "";
  };

  /** Ikuti pemain: tulis ulang ujung garis tiap ~33 ms selama garis tampil. */
  function follow(): void {
    const inst = getInstance("tpu");
    if (builtFor !== inst || !isObj(inst)) {
      clear();
      return;
    }
    const from = playerAnchor(inst);
    const t = performance.now() / 1000;
    for (const m of meshes) {
      const n = from ? writeGaris(m.arr, 0, from, { x: m.item.x, y: m.item.h + 0.6, z: m.item.y }, m.glow ? 0.45 : 0.08) : 0;
      m.mesh.visible = n > 0;
      if (n > 0) {
        callMethod(m.geom, "setDrawRange", 0, n);
        const attr = callMethod(m.geom, "getAttribute", "position");
        if (isObj(attr)) attr.needsUpdate = true;
      }
      m.mat.opacity = m.glow ? 0.14 + 0.08 * Math.sin(t * 4) : 0.75 + 0.2 * Math.sin(t * 4);
    }
  }

  let matType = "";
  const report = (ok: boolean, count: number, alasan: string | null): void => {
    window.dispatchEvent(new CustomEvent("ks_tpu_garis_status", { detail: { ok, count, alasan, material: matType } }));
  };

  const build = (inst: Obj, items: TpuGarisItem[]): void => {
    clear();
    const scene = isObj(inst.scene) ? inst.scene : null;
    const ctors = scene ? threeCtorsFrom(scene) : null;
    matType = ctors?.matType ?? "";
    if (!scene || !ctors) {
      report(false, 0, scene ? "line material not found in the scene" : "TPU scene isn't ready yet");
      return;
    }
    for (const item of items) {
      for (const glow of [false, true]) {
        try {
          const geom: unknown = Reflect.construct(ctors.Geom, []);
          // Konstruktor atribut yang dipinjam bisa Float32BufferAttribute (menyalin array masukan): tulis
          // selalu ke `attr.array` milik atribut, bukan ke array yang kita berikan.
          const attr: unknown = Reflect.construct(ctors.Attr, [new Float32Array(GARIS_VERTICES * 3), 3]);
          const arr = isObj(attr) ? garisArray(attr.array) : null;
          if (!arr) continue;
          callMethod(geom, "setAttribute", "position", attr);
          callMethod(geom, "setAttribute", "normal", Reflect.construct(ctors.Attr, [garisNormals(), 3]));
          const params: Obj = {
            color: item.color, side: 2, transparent: true, opacity: glow ? 0.18 : 0.85,
            depthTest: false, depthWrite: false, fog: false, blending: 2, toneMapped: false
          };
          if (!ctors.basic) {
            // Lambert/Standard: warna dari emissive saja agar terang di malam hari.
            params.color = 0x000000;
            params.emissive = item.color;
            params.emissiveIntensity = 1.6;
          }
          const mat: unknown = Reflect.construct(ctors.Mat, [params]);
          const mesh: unknown = Reflect.construct(ctors.Mesh, [geom, mat]);
          if (!isObj(mesh) || !isObj(mat) || !isObj(geom)) continue;
          mesh.frustumCulled = false;
          mesh.renderOrder = 998;
          mesh.visible = false;
          callMethod(scene, "add", mesh);
          meshes.push({ item, mesh, mat, geom, arr, glow });
        } catch { /* gagal membuat satu garis: lewati */ }
      }
    }
    builtFor = inst;
    if (meshes.length) {
      follow();
      stopFollow = life.interval(follow, 33);
    }
    const tampil = meshes.filter((m) => !m.glow && m.mesh.visible).length;
    report(meshes.length > 0 && tampil > 0, meshes.length / 2, meshes.length === 0 ? "couldn't create the lines" : tampil ? null : "player position not read yet");
  };

  life.listen<CustomEvent<unknown>>(window, "ks_tpu_garis", (e) => {
    const { on, items } = parseTpuGaris(e.detail);
    const inst = getInstance("tpu");
    if (!on || !isObj(inst) || items.length === 0) {
      if (on && items.length > 0) report(false, 0, "TPU scene not captured yet");
      clear();
      return;
    }
    const key = JSON.stringify(items);
    if (builtFor === inst && key === builtKey) return;
    build(inst, items);
    builtKey = key;
  });

  life.add(clear);
}

/**
 * Kirim state game TPU (ks_tpu_game_state) tiap 250 ms selama komponen TPU ada (game memperbarui benda
 * terdekat tiap 200 ms), dan segera saat diminta (ks_tpu_refresh). Di luar TPU satu querySelector per tick.
 */
export function installTpuRefresh(life: Lifecycle): void {
  const emit = (force: boolean): void => {
    const res = readTpuFiberState();
    if (res.found || force) window.dispatchEvent(new CustomEvent("ks_tpu_game_state", { detail: { ...res, paksa: force } }));
  };
  life.interval(() => {
    if (document.querySelector(TPU_ROOT_SELECTORS[0] ?? "")) emit(false);
  }, 250);
  life.listen(window, "ks_tpu_refresh", () => emit(true));
}
