import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPort, opposite, type TilesetData } from "../src/tileset";
import { buildAdjacency, exhaustClear } from "./oracle";

const path = new URL("../public/tileset.json", import.meta.url);

/** Tile-data invariants the Clingo rules rely on, checked against the exported tileset. */
describe.skipIf(!existsSync(path))("exported tileset", () => {
  const data: TilesetData = JSON.parse(readFileSync(path, "utf8"));
  const adjacency = buildAdjacency(data);

  it("keeps engine exhausts facing open space, never another tile", () => {
    const portChunks = data.ports!.flatMap((mask, k) => (mask ? [k] : []));
    expect(portChunks.length).toBeGreaterThan(0);
    for (const k of portChunks) {
      const mask = data.ports![k]!;
      for (let d = 0; d < 4; d++) {
        if (!((mask >> d) & 1)) continue;
        expect(adjacency.allowed(d, k)).toEqual([data.empty]);
        expect(adjacency.allowed(opposite(d), data.empty)).toContain(k);
      }
    }
    // No ordinary tile side may be placed against any exhaust port.
    for (let origin = 0; origin < data.chunks.length; origin++) {
      if (origin === data.empty) continue;
      for (let d = 0; d < 4; d++) {
        expect(adjacency.allowed(d, origin).some((k) => isPort(data, k, (d + 2) % 4))).toBe(false);
      }
    }
  });

  it("rejects an exhaust firing at a cell or at a facing engine across a gap", () => {
    const tile = (name: string, rot: number) => data.tiles.findIndex((t) => t.name.startsWith(name + " ") && t.rot === rot);
    const chunksOf = (tileIndex: number) => data.chunks.flatMap(([ti], k) => (ti === tileIndex ? [k] : []));
    const a = chunksOf(tile("361", 0)); // exhaust north
    const b = chunksOf(tile("361", 2)); // exhaust south
    expect(a.length).toBe(2);
    expect(b.length).toBe(2);
    const empty = data.empty;
    const width = 2;
    expect(exhaustClear(data, { width, height: 1, cells: Int32Array.from(a) })).toBe(true);
    expect(exhaustClear(data, { width, height: 3, cells: Int32Array.from([empty, empty, empty, empty, ...a]) })).toBe(true);
    expect(exhaustClear(data, { width, height: 2, cells: Int32Array.from([0, 0, ...a]) })).toBe(false);
    expect(exhaustClear(data, { width, height: 3, cells: Int32Array.from([...b, empty, empty, ...a]) })).toBe(false);
  });
});
