import { describe, expect, it } from "vitest";
import { assembleShip, parsePlacements, parseShape, requestFacts, tilesMatching } from "../src/ship";
import type { TilesetData } from "../src/tileset";

/** Two 1x1 tiles (Bridge, Engineering) and one 2x1 tile (Cargo Bay), plus the empty chunk. */
const data: TilesetData = {
  cellPx: 1, marginPx: 0,
  tiles: [
    { name: "1 Bridge (Stations)", img: 0, rot: 0, cw: 1, ch: 1 },
    { name: "2 Engineering", img: 1, rot: 0, cw: 1, ch: 1 },
    { name: "3 Cargo Bay & Launch", img: 2, rot: 0, cw: 2, ch: 1 },
  ],
  chunks: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 1, 0], [-1, 0, 0]],
  sockets: [], partner: [], open: [], match: [], weights: [], empty: 4,
};

describe("request facts", () => {
  it("states the grid, hull cells, flags and required sets as integer facts", () => {
    const facts = requestFacts(data, { width: 2, height: 2, mask: [true, false, true, true], free: true, seed: 1, minCells: 3, require: [{ label: "x", terms: ["bridge"] }, "CARGO"] }).split("\n");
    expect(facts).toContain("gw(2).");
    expect(facts).toContain("gh(2).");
    expect(facts.filter((f) => f.startsWith("inmask"))).toEqual(["inmask(0,0).", "inmask(0,1).", "inmask(1,1)."]);
    expect(facts).toContain("free.");
    expect(facts).toContain("mincells(3).");
    expect(facts).toContain("required(0).");
    expect(facts).toContain("member(0,0).");
    expect(facts).toContain("required(1).");
    expect(facts).toContain("member(1,2).");
  });

  it("leaves out what was not asked for", () => {
    const facts = requestFacts(data, { width: 1, height: 1, seed: 1 }).split("\n");
    expect(facts).toEqual(["gw(1).", "gh(1).", "inmask(0,0)."]);
  });

  it("matches a requirement against the whole tile name, case-insensitively", () => {
    expect(tilesMatching(data, "stations")).toEqual([0]);
    expect(tilesMatching(data, ["launch", "engineering"])).toEqual([1, 2]);
    expect(tilesMatching(data, "nothing like this")).toEqual([]);
  });

  it("only ever writes integers into the program", () => {
    const facts = requestFacts(data, { width: 1.9, height: 1, seed: 1, minCells: 2.7 });
    expect(facts).toContain("gw(1).");
    expect(facts).toContain("mincells(2).");
  });
});

describe("model to ship", () => {
  it("reads place/3 atoms and ignores everything else", () => {
    expect(parsePlacements(["place(2,0,1)", "other(3)", "place(0,1,0)"])).toEqual([
      { tile: 2, x: 0, y: 1 },
      { tile: 0, x: 1, y: 0 },
    ]);
  });

  it("lays whole tiles onto chunk cells, empty elsewhere, in reading order", () => {
    const ship = assembleShip(data, 3, 2, [{ tile: 2, x: 1, y: 1 }, { tile: 0, x: 0, y: 0 }]);
    expect(Array.from(ship.cells)).toEqual([0, 4, 4, 4, 2, 3]);
    expect(ship.placements.map((p) => p.tile)).toEqual([0, 2]);
  });

  it("parses a silhouette sketch", () => {
    expect(parseShape("##.\n.##")).toEqual({ width: 3, height: 2, mask: [true, true, false, false, true, true] });
  });
});
