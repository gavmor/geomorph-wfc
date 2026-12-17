import type { Adjacency } from "@quokkaquery/wfc";
import { matches } from "./facilities";

/** What `pipeline/geomorph_wfc/export_site.py` writes to tileset.json. */
export interface TilesetData {
  cellPx: number;
  marginPx: number;
  tiles: { name: string; img: number; rot: number; cw: number; ch: number; zone?: number }[];
  /** chunk -> [tile index, column in tile, row in tile]; the last chunk is the empty one */
  chunks: [number, number, number][];
  /** chunk -> socket id per side N E S W, -1 where the side borders a sibling chunk */
  sockets: [number, number, number, number][];
  /** chunk -> the sibling chunk that must sit on that side, or -1 */
  partner: [number, number, number, number][];
  /** chunk -> bitmask N=1 E=2 S=4 W=8 of sides an engine exhaust fires through */
  ports?: number[];
  /** chunk -> 1 where that side can be walked through */
  open: [number, number, number, number][];
  /** socket id -> socket ids it may face */
  match: number[][];
  weights: number[];
  empty: number;
}

/** Directions follow @quokkaquery/wfc's DIR4: 0 N, 1 E, 2 S, 3 W. */
export const opposite = (d: number): number => (d + 2) % 4;

/** Does chunk k fire an engine exhaust through side d? */
export const isPort = (data: TilesetData, k: number, d: number): boolean =>
  (((data.ports?.[k] ?? 0) >> d) & 1) === 1;

// Acoustic zoning bits on tiles. A loud tile may not share an edge with a
// personnel tile; utility/support tiles can sit between them as buffers.
export const ZONE_LOUD = 1;
export const ZONE_UTILITY = 2;
export const ZONE_PERSONNEL = 4;

export function zoneNames(zone: number | undefined): string[] {
  const out: string[] = [];
  if (zone && zone & ZONE_LOUD) out.push("loud");
  if (zone && zone & ZONE_UTILITY) out.push("utility");
  if (zone && zone & ZONE_PERSONNEL) out.push("personnel");
  return out;
}

/**
 * A geomorph is cut into one chunk per 50-ft cell. A side facing the outside
 * carries a socket id; a side between two chunks of one tile carries none and
 * only accepts that sibling. Chunk b may sit in direction d of chunk a iff the
 * socket of a's side d may face the socket of b's side opposite(d).
 */
export function buildAdjacency(data: TilesetData): Adjacency {
  const n = data.chunks.length;
  // chunks whose side d carries socket s. Engine ports are excluded: they accept only empty space.
  const bySocket: Map<number, number[]>[] = [0, 1, 2, 3].map(() => new Map());
  const portsBySide: number[][] = [[], [], [], []];
  for (let k = 0; k < n; k++) {
    for (let d = 0; d < 4; d++) {
      if (isPort(data, k, d)) {
        portsBySide[d]!.push(k);
        continue;
      }
      const s = data.sockets[k]![d]!;
      if (s < 0) continue;
      const m = bySocket[d]!;
      const list = m.get(s);
      if (list) list.push(k);
      else m.set(s, [k]);
    }
  }
  // zone per chunk; profile bit 1 = origin is personnel (excludes loud), bit 2 = origin is loud (excludes personnel)
  const chunkZone = new Int8Array(n);
  for (let k = 0; k < n; k++) {
    const tile = data.chunks[k]![0];
    chunkZone[k] = tile >= 0 ? data.tiles[tile]!.zone ?? 0 : 0;
  }
  // allowedBySocket[d][profile][s]: chunks that may sit in direction d of a
  // chunk whose side d is socket s, respecting its acoustic profile.
  const allowedBySocket: Map<number, number[]>[][] = [0, 1, 2, 3].map(() =>
    [0, 1, 2, 3].map(() => new Map()),
  );
  const lookup = (d: number, s: number, profile: number): number[] => {
    const cache = allowedBySocket[d]![profile]!;
    let out = cache.get(s);
    if (!out) {
      out = [];
      const facing = bySocket[opposite(d)]!;
      for (const t of data.match[s]!) {
        const list = facing.get(t);
        if (!list) continue;
        for (const k of list) {
          const z = chunkZone[k]!;
          if (profile & 1 && z & ZONE_LOUD) continue;
          if (profile & 2 && z & ZONE_PERSONNEL) continue;
          out.push(k);
        }
      }
      cache.set(s, out);
    }
    return out;
  };
  return {
    patternCount: n,
    directionCount: 4,
    allowed(d, k) {
      if (isPort(data, k, d)) return [data.empty];
      const s = data.sockets[k]![d]!;
      if (s >= 0) {
        const z = chunkZone[k]!;
        const profile = (z & ZONE_PERSONNEL ? 1 : 0) | (z & ZONE_LOUD ? 2 : 0);
        const normal = lookup(d, s, profile);
        // Empty space may also face an engine exhaust.
        return k === data.empty ? [...normal, ...portsBySide[opposite(d)]!] : normal;
      }
      return [data.partner[k]![d]!];
    },
  };
}

export class Tileset {
  readonly adjacency: Adjacency;
  constructor(readonly data: TilesetData) {
    this.adjacency = buildAdjacency(data);
  }

  get patternCount(): number {
    return this.data.chunks.length;
  }

  /** Chunks belonging to a tile whose name contains any of `terms` (case-insensitive). */
  matching(terms: string | string[]): Set<number> {
    const out = new Set<number>();
    this.data.chunks.forEach(([tile], k) => {
      if (tile >= 0 && matches(this.data.tiles[tile]!.name, [terms].flat().map((t) => t.toLowerCase()))) out.add(k);
    });
    return out;
  }
}
