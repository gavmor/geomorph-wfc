// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type * as Solver from "../src/solver";
import { parseShape, type ShipOptions } from "../src/ship";
import type { TilesetData } from "../src/tileset";
import { expectValidShip } from "./oracle";

// tests/setup.js stands the solver in for the UI tests; this file needs the real one.
const { solveShip } = await vi.importActual<typeof Solver>("../src/solver");

const json = new URL("../public/tileset.json", import.meta.url);
const lpFile = new URL("../public/tileset.lp", import.meta.url);

/** Real tiles, the real Clingo rules, and checks that share no code with them (tests/oracle.ts). */
describe.skipIf(!existsSync(json) || !existsSync(lpFile))("clingo solver on the real geomorph tileset", () => {
  const data: TilesetData = JSON.parse(readFileSync(json, "utf8"));
  const lp = readFileSync(lpFile, "utf8");
  const solve = (opts: ShipOptions) => solveShip(lp, data, opts);

  it("fills a free silhouette with valid, connected, whole tiles, including required ones", async () => {
    const ship = await solve({ width: 7, height: 4, free: true, seed: 21, minCells: 8, require: ["Bridge", "Engineering"] });
    expect(ship).not.toBeNull();
    expectValidShip(data, ship!, { minCells: 8, required: [["bridge"], ["engineering"]] });
  }, 120_000);

  it("is deterministic for a seed and varies across seeds", async () => {
    const base = { width: 5, height: 3, free: true, minCells: 4 } as const;
    const a = await solve({ ...base, seed: 5 });
    const b = await solve({ ...base, seed: 5 });
    const c = await solve({ ...base, seed: 6 });
    expect(Array.from(a!.cells)).toEqual(Array.from(b!.cells));
    expect(Array.from(a!.cells)).not.toEqual(Array.from(c!.cells));
    for (const s of [a!, c!]) expectValidShip(data, s, { minCells: 4 });
  }, 180_000);

  it("keeps a custom silhouette and arbitrary required sets", async () => {
    const { width, height, mask } = parseShape("..####..\n.######.\n########\n.######.\n..####..");
    const ship = await solve({
      width, height, mask, free: true, seed: 3, minCells: 14,
      require: [{ label: "Medical bay", terms: ["medical"] }, { label: "Cargo bay or hold", terms: ["cargo bay", "cargo hold"] }],
    });
    expect(ship).not.toBeNull();
    expectValidShip(data, ship!, { mask, minCells: 14, required: [["medical"], ["cargo bay", "cargo hold"]] });
  }, 180_000);

  it("fills every cell of a fixed silhouette when it can", async () => {
    const { width, height, mask } = parseShape("##\n##");
    const ship = await solve({ width, height, mask, seed: 1 });
    expect(ship).not.toBeNull();
    expectValidShip(data, ship!, { mask });
    expect(ship!.cells.every((k) => data.chunks[k]![0] >= 0)).toBe(true);
  }, 120_000);

  it("reports an unfillable silhouette as no ship instead of looping", async () => {
    const { width, height, mask } = parseShape("######\n######\n######");
    expect(await solve({ width, height, mask, seed: 1 })).toBeNull();
  }, 240_000);

  it("reports an impossible requirement as no ship", async () => {
    const ship = await solve({ width: 3, height: 2, free: true, seed: 1, minCells: 2, require: ["no such facility"] });
    expect(ship).toBeNull();
  }, 120_000);
});
