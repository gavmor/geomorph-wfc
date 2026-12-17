import { matches } from "./facilities";
import { floorsFor, type Role } from "./highguard";
import type { TilesetData } from "./tileset";

/** A tile that must appear: a name keyword, or a labelled set of alternative keywords. */
export type Requirement = string | { label: string; terms: string[] };

export interface ShipOptions {
  width: number;
  height: number;
  /** hull silhouette, row-major height x width; omitted = every cell */
  mask?: boolean[];
  /** let the solver leave cells empty (it picks the silhouette) */
  free?: boolean;
  seed: number;
  require?: Requirement[];
  minCells?: number;
  /** High Guard 2022 physical floors for a ship role; omitted = no ship rules */
  role?: Role | null;
}

export interface Placement {
  tile: number;
  x: number;
  y: number;
}

export interface Ship {
  width: number;
  height: number;
  /** chunk index per cell, row-major (the empty chunk where nothing is placed) */
  cells: Int32Array;
  placements: Placement[];
}

const fact = (pred: string, ...args: number[]): string => `${pred}(${args.map(Math.trunc).join(",")}).`;

/** Tile orientations whose name contains any of `terms` (case-insensitive). */
export function tilesMatching(data: TilesetData, terms: string | string[]): number[] {
  const wanted = [terms].flat().map((t) => t.toLowerCase());
  const out: number[] = [];
  data.tiles.forEach((t, i) => {
    if (matches(t.name, wanted)) out.push(i);
  });
  return out;
}

/** The per-request facts that go with tileset.lp and ship.lp. Integers only, so nothing needs escaping. */
export function requestFacts(data: TilesetData, opts: ShipOptions): string {
  const { width: w, height: h } = opts;
  const lines = [fact("gw", w), fact("gh", h)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!opts.mask || opts.mask[y * w + x]) lines.push(fact("inmask", x, y));
  if (opts.free) lines.push("free.");
  if (opts.minCells) lines.push(fact("mincells", opts.minCells));
  if (opts.role) for (const f of floorsFor(opts.role)) lines.push(`need(${f.kind},${f.a},${f.b},${f.c}).`);
  (opts.require ?? []).forEach((req, r) => {
    lines.push(fact("required", r));
    const terms = typeof req === "string" ? req : req.terms;
    for (const t of tilesMatching(data, terms)) lines.push(fact("member", r, t));
  });
  return lines.join("\n");
}

/** `place(T,X,Y)` atoms from a Clingo model. */
export function parsePlacements(atoms: string[]): Placement[] {
  return atoms.flatMap((atom) => {
    const m = /^place\((\d+),(\d+),(\d+)\)$/.exec(atom);
    return m ? [{ tile: Number(m[1]), x: Number(m[2]), y: Number(m[3]) }] : [];
  });
}

const chunkIndexCache = new WeakMap<TilesetData, Map<string, number>>();

function chunkIndex(data: TilesetData): Map<string, number> {
  let index = chunkIndexCache.get(data);
  if (!index) {
    const built = new Map<string, number>();
    data.chunks.forEach(([tile, i, j], k) => {
      if (tile >= 0) built.set(`${tile},${i},${j}`, k);
    });
    chunkIndexCache.set(data, built);
    index = built;
  }
  return index;
}

/** Lay placed tiles onto a grid of chunk indices, for drawing. */
export function assembleShip(data: TilesetData, width: number, height: number, placements: Placement[]): Ship {
  const index = chunkIndex(data);
  const cells = new Int32Array(width * height).fill(data.empty);
  for (const p of placements) {
    const t = data.tiles[p.tile]!;
    for (let j = 0; j < t.ch; j++) for (let i = 0; i < t.cw; i++) cells[(p.y + j) * width + p.x + i] = index.get(`${p.tile},${i},${j}`)!;
  }
  const sorted = [...placements].sort((a, b) => a.y - b.y || a.x - b.x);
  return { width, height, cells, placements: sorted };
}

/** "####/.##." style silhouette: any character other than '.' or space is hull. */
export function parseShape(text: string): { width: number; height: number; mask: boolean[] } {
  const rows = text.split("\n").filter((r) => r.trim().length > 0);
  const width = Math.max(...rows.map((r) => r.length));
  const mask = rows.flatMap((r) => Array.from(r.padEnd(width), (ch) => ch !== "." && ch !== " "));
  return { width, height: rows.length, mask };
}
