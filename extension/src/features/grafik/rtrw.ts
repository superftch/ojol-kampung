// Hiasan RT/RW peta desa (modul murni). Game membangun ulang seluruh hiasan (~0,75 dtk, makin lama
// makin banyak petak termuat) setiap tanda tangannya berubah, dan tanda tangan itu memuat jumlah
// petak berhalaman: setiap wilayah baru termuat memicunya walau hiasan tidak berubah. Penempatan
// hiasan hanya bergantung pada petak di sebelah jalan berhias, blok untuk teladan/acara, dan apakah
// jumlah itu nol. Penempat game membuat peta seluruh petak di setiap ruas jalan, jadi membangun
// dengan petak sebelah jalan saja memberi hasil sama ~4× lebih cepat.
// Data game tidak tepercaya: bentuk tak terduga = undefined (biarkan game membangun seperti biasa).

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null;
const arr = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

interface Rtrw { hias: Rec[]; fitting: Rec[]; teladan: unknown[]; acara: Rec[] }

function readRtrw(world: Rec): Rtrw | null | undefined {
  const r = world.rtrw;
  if (r === null || r === undefined) return null;
  if (!isRec(r)) return undefined;
  const hias = arr(r.hias), fitting = arr(r.fitting), teladan = arr(r.teladan), acara = arr(r.acara);
  if (!hias || !fitting || !teladan || !acara) return undefined;
  if (![...hias, ...fitting, ...acara].every(isRec)) return undefined;
  return { hias: hias as Rec[], fitting: fitting as Rec[], teladan, acara: acara as Rec[] };
}

function plotsOf(world: Rec): Rec[] | null {
  const plots = arr(world.plots);
  return plots && plots.every(isRec) ? (plots as Rec[]) : null;
}

/** Jumlah petak berhalaman (`e`) seperti dihitung game; 0 bila tidak ada hias/perlengkapan. */
function yardCount(r: Rtrw, plots: Rec[]): number {
  return r.hias.length || r.fitting.length ? plots.filter((p) => p.e).length : 0;
}

/** Tanda tangan `rtrwSig` game (salinan rumusnya). undefined = bentuk data tak dikenal. */
export function rtrwSignature(world: unknown): string | undefined {
  if (!isRec(world)) return undefined;
  const r = readRtrw(world);
  if (r === undefined) return undefined;
  if (r === null) return "";
  const plots = plotsOf(world);
  if (!plots) return undefined;
  return JSON.stringify([
    r.hias.map((h) => [h.b, h.t]), r.fitting.map((f) => [f.b, f.w]), r.teladan,
    r.acara.map((a) => [a.id, a.b, a.judul]), yardCount(r, plots)
  ]);
}

/** Petak (x,y) di sebelah jalan berhias yang dibaca penempat hiasan game. */
function roadSideTiles(r: Rtrw): Set<string> | null {
  const tiles = new Set<string>();
  for (const item of [...r.hias, ...r.fitting]) {
    const roads = arr(item.r);
    if (!roads) return null;
    for (const road of roads) {
      if (!isRec(road)) return null;
      if (road.kind === "horizontal") {
        if (!fin(road.x_start) || !fin(road.x_end) || !fin(road.y)) return null;
        for (let x = road.x_start; x <= road.x_end + 1; x++) for (const dy of [-1, 1]) tiles.add(`${x},${road.y + dy}`);
      } else {
        if (!fin(road.y_start) || !fin(road.y_end) || !fin(road.x)) return null;
        for (let y = road.y_start; y <= road.y_end + 1; y++) for (const dx of [-1, 1]) tiles.add(`${road.x + dx},${y}`);
      }
      if (tiles.size > 50_000) return null;
    }
  }
  return tiles;
}

/**
 * Semua yang memengaruhi bentuk hiasan RT/RW. Sama = bangun ulang menghasilkan hiasan yang sama.
 * undefined = tidak bisa dipastikan (bangun seperti biasa).
 */
export function rtrwLayoutKey(world: unknown): string | undefined {
  if (!isRec(world)) return undefined;
  const r = readRtrw(world);
  if (r === undefined) return undefined;
  if (r === null) return "";
  const plots = plotsOf(world);
  const blocks = arr(world.blocks);
  const tiles = roadSideTiles(r);
  if (!plots || !blocks || !tiles) return undefined;
  const side: string[] = [];
  for (const p of plots) {
    const key = `${String(p.x)},${String(p.y)}`;
    if (tiles.has(key)) side.push(`${key}=${String(p.e ?? p.id)}`);
  }
  side.sort();
  const wanted = new Set<unknown>([...r.teladan, ...r.acara.map((a) => a.b)]);
  const used = blocks
    .filter((b) => isRec(b) && wanted.has(b.id))
    .map((b) => JSON.stringify([(b as Rec).id, (b as Rec).papan ?? null, (b as Rec).origin ?? null]))
    .sort();
  return JSON.stringify([
    r.hias.map((h) => [h.b, h.t, h.r]), r.fitting.map((f) => [f.b, f.w, f.r, f.hex]), r.teladan,
    r.acara.map((a) => [a.id, a.b, a.judul, a.jenis ?? null]), yardCount(r, plots) > 0, side, used
  ]);
}

/**
 * Dunia untuk `updateRtrw` dengan petak sebelah jalan berhias saja (hasil hiasan sama), beserta
 * tanda tangan dunia lengkap yang harus disimpan game setelahnya. undefined = pakai dunia asli.
 */
export function rtrwBuildWorld(world: unknown): { world: Rec; sig: string } | undefined {
  if (!isRec(world)) return undefined;
  const r = readRtrw(world);
  const plots = plotsOf(world);
  const sig = rtrwSignature(world);
  if (!r || !plots || sig === undefined) return undefined;
  const tiles = roadSideTiles(r);
  if (!tiles) return undefined;
  const side = plots.filter((p) => tiles.has(`${String(p.x)},${String(p.y)}`));
  // Game hanya memakai "ada petak berhalaman atau tidak": pertahankan dengan satu petak asli.
  if (yardCount(r, plots) > 0 && !side.some((p) => p.e)) {
    const yard = plots.find((p) => p.e);
    if (yard) side.push(yard);
  }
  if (side.length >= plots.length) return undefined;
  return { world: { ...world, plots: side }, sig };
}
