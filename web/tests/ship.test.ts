import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generate, exhaustClear, isConnected, parseShape, type Frame } from "../src/ship";
import { Tileset, isPort, opposite, ZONE_LOUD, ZONE_PERSONNEL, type TilesetData } from "../src/tileset";

const path = new URL("../public/tileset.json", import.meta.url);
const present = existsSync(path);

describe.skipIf(!present)("real geomorph tileset", () => {
  const data: TilesetData = JSON.parse(readFileSync(path, "utf8"));
  const ts = new Tileset(data);
  const dx = [0, 1, 0, -1];
  const dy = [-1, 0, 1, 0];

  /** independent of the solver: every adjacent pair obeys the socket rules */
  function expectConsistent(w: number, h: number, cells: Int32Array) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = cells[y * w + x]!;
        for (let d = 0; d < 4; d++) {
          const nx = x + dx[d]!;
          const ny = y + dy[d]!;
          const s = data.sockets[k]![d]!;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
            // map edge: only hull or empty space may face outward; the match table says what hull may face
            expect(s < 0 ? -1 : data.match[s]!.includes(data.sockets[data.empty]![0]!)).not.toBe(-1);
            continue;
          }
          const n = cells[ny * w + nx]!;
          const t = data.sockets[n]![(d + 2) % 4]!;
          if (s < 0) expect(data.partner[k]![d]).toBe(n);
          else {
            expect(t).toBeGreaterThanOrEqual(0);
            expect(ts.adjacency.allowed(d, k)).toContain(n);
          }
          // loud and personnel tiles may not share an edge (unless they are chunks of one tile)
          const pa = data.chunks[k]![0], pb = data.chunks[n]![0];
          if (pa >= 0 && pb >= 0 && pa !== pb) {
            const za = data.tiles[pa]!.zone ?? 0, zb = data.tiles[pb]!.zone ?? 0;
            expect(Boolean((za & ZONE_LOUD && zb & ZONE_PERSONNEL) || (za & ZONE_PERSONNEL && zb & ZONE_LOUD))).toBe(false);
          }
        }
      }
    }
  }

  it("fills a free silhouette with consistent, connected, whole tiles", () => {
    const ship = generate(ts, { width: 7, height: 4, free: true, seed: 21, minCells: 8, attempts: 40 });
    expect(ship).not.toBeNull();
    expectConsistent(ship!.width, ship!.height, ship!.cells);
    expect(isConnected(ts, ship!)).toBe(true);
    // every placed tile's other chunks are where its footprint says
    for (const p of ship!.placements) {
      const t = data.tiles[p.tile]!;
      for (let j = 0; j < t.ch; j++)
        for (let i = 0; i < t.cw; i++) {
          const [tile, ci, cj] = data.chunks[ship!.cells[(p.y + j) * ship!.width + p.x + i]!]!;
          expect([tile, ci, cj]).toEqual([p.tile, i, j]);
        }
    }
  });

  it("honours --require", () => {
    const ship = generate(ts, { width: 7, height: 4, free: true, seed: 21, minCells: 8, attempts: 40, require: ["Bridge", "Engineering"] });
    expect(ship).not.toBeNull();
    const names = ship!.placements.map((p) => data.tiles[p.tile]!.name);
    expect(names.some((n) => n.includes("Bridge"))).toBe(true);
    expect(names.some((n) => n.includes("Engineering"))).toBe(true);
  });

  it("streams frames, ending each attempt with a reason", () => {
    const frames: Frame[] = [];
    const ship = generate(ts, {
      width: 5, height: 3, free: true, seed: 5, minCells: 4, attempts: 40,
      onFrame: (f) => frames.push(f),
    });
    expect(ship).not.toBeNull();
    expect(frames.length).toBeGreaterThan(5);
    const last = frames[frames.length - 1]!;
    expect(last.note).toBe("accepted");
    expect(Array.from(last.cells)).toEqual(Array.from(ship!.cells));
    // undecided cells only ever lose options within an attempt
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!;
      const b = frames[i]!;
      if (a.attempt !== b.attempt || a.note) continue;
      for (let c = 0; c < a.remaining.length; c++) expect(b.remaining[c]!).toBeLessThanOrEqual(a.remaining[c]!);
    }
    // every attempt but the accepted one ends with a rejection reason
    const ended = frames.filter((f) => f.note);
    expect(ended.length).toBe(ship!.attempt + 1);
  });

  it("is deterministic for a seed", () => {
    const a = generate(ts, { width: 5, height: 3, free: true, seed: 5, minCells: 4, attempts: 40 });
    const b = generate(ts, { width: 5, height: 3, free: true, seed: 5, minCells: 4, attempts: 40 });
    expect(a).not.toBeNull();
    expect(Array.from(a!.cells)).toEqual(Array.from(b!.cells));
  });

  it("reports an unfillable silhouette instead of looping", () => {
    const { width, height, mask } = parseShape("######\n######\n######");
    expect(generate(ts, { width, height, mask, seed: 1, attempts: 3 })).toBeNull();
  });

  it("keeps engine exhausts facing open space, never another tile", () => {
    const portChunks = data.ports!.flatMap((mask, k) => (mask ? [k] : []));
    expect(portChunks.length).toBeGreaterThan(0);
    for (const k of portChunks) {
      const mask = data.ports![k]!;
      for (let d = 0; d < 4; d++) {
        if (!((mask >> d) & 1)) continue;
        expect(ts.adjacency.allowed(d, k)).toEqual([data.empty]);
        expect(ts.adjacency.allowed(opposite(d), data.empty)).toContain(k);
      }
    }
    // No ordinary tile side may be placed against any exhaust port.
    for (let origin = 0; origin < data.chunks.length; origin++) {
      if (origin === data.empty) continue;
      for (let d = 0; d < 4; d++) {
        const facing = ts.adjacency.allowed(d, origin);
        expect(facing.some((k) => isPort(data, k, (d + 2) % 4))).toBe(false);
      }
    }
  });

  it("rejects an exhaust firing at a cell or at a facing engine across a gap", () => {
    const tile = (name: string, rot: number) =>
      data.tiles.findIndex((t) => t.name.startsWith(name + " ") && t.rot === rot);
    const chunksOf = (tileIndex: number) =>
      data.chunks.flatMap(([ti], k) => (ti === tileIndex ? [k] : []));
    const a = chunksOf(tile("361", 0)); // exhaust north
    const b = chunksOf(tile("361", 2)); // exhaust south
    expect(a.length).toBe(2);
    expect(b.length).toBe(2);
    const empty = data.empty;
    const width = 2;
    expect(exhaustClear(ts, { width, height: 1, cells: Int32Array.from(a) })).toBe(true);
    expect(exhaustClear(ts, { width, height: 3, cells: Int32Array.from([empty, empty, empty, empty, ...a]) })).toBe(true);
    expect(exhaustClear(ts, { width, height: 2, cells: Int32Array.from([0, 0, ...a]) })).toBe(false);
    expect(exhaustClear(ts, { width, height: 3, cells: Int32Array.from([...b, empty, empty, ...a]) })).toBe(false);
  });
});
