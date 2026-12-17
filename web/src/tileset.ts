/** What `pipeline/geomorph_wfc/export_site.py` writes to tileset.json. */
export interface TilesetData {
  cellPx: number;
  marginPx: number;
  tiles: { name: string; img: number; rot: number; cw: number; ch: number; zone?: number }[];
  /** chunk -> [tile index, column in tile, row in tile]; the last chunk is the empty one. Chunks are how ships are drawn and checked. */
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

/** Directions: 0 N, 1 E, 2 S, 3 W. */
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
