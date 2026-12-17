// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type * as Solver from "../src/solver";
import { parseShape, type ShipOptions } from "../src/ship";
import type { TilesetData } from "../src/tileset";
import { ROLES } from "../src/highguard";
import { expectRole, expectValidShip } from "./oracle";

// tests/setup.js stands the solver in for the UI tests; this file needs the real one.
const { solveShip } = await vi.importActual<typeof Solver>("../src/solver");

const json = new URL("../public/tileset.json", import.meta.url);
const lpFile = new URL("../public/tileset.lp", import.meta.url);

describe("independent physical oracle", () => {
  // At H=200, J=1, M=1: drive 10+2, plant 16/3, fuel 20+8/15,
  // cargo 50, and four crew plus four passengers. Values sit on each boundary.
  const hg = { tons: 200, fuel: 20 + 8 / 15, eng: 12 + 16 / 3, cargo: 50, berths: 8, rooms: 0, uses: {}, exact: 1 };
  const ship = { placements: [{ tile: 0, x: 0, y: 0 }] };
  const dataFor = (physical: typeof hg | undefined) => ({ tiles: [{ name: "fixture", img: 0, rot: 0, cw: 1, ch: 1, hg: physical }] }) as TilesetData;
  it("accepts a hand-calculated boundary and rejects each deficit and missing data", () => {
    const role = ROLES[0]!;
    expectRole(dataFor(hg), ship, role);
    for (const key of ["tons", "fuel", "eng", "cargo", "berths"] as const) {
      expect(() => expectRole(dataFor({ ...hg, [key]: hg[key] - 1 }), ship, role), key).toThrow();
    }
    expect(() => expectRole(dataFor(undefined), ship, role)).toThrow();
  });
});

/** Real tiles, the real Clingo rules, and checks that share no code with them (tests/oracle.ts). */
describe("clingo solver on the real geomorph tileset", () => {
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

  // Every preset is tested at both sizes and with a cut-corner 10x6 mask.
  const masked = parseShape(".########.\n##########\n##########\n##########\n##########\n.########.");
  describe.each(ROLES.flatMap((role) => [11, 21, 31].flatMap((seed) => [
    { label: "10x6", width: 10, height: 6, minCells: 30, mask: undefined, seed, role },
    { label: "10x6 masked", width: masked.width, height: masked.height, minCells: 30, mask: masked.mask, seed, role },
  ])))("role $role.id on $label seed $seed", ({ label, width, height, minCells, mask, seed, role }) => {
    it("meets independent physical floors and structural requirements", async () => {
      const t0 = performance.now();
      let outcome = "error";
      let elapsed = 0;
      try {
        const ship = await solve({ width, height, mask, free: true, seed, minCells, role, require: ["Bridge", "Engineering"] });
        elapsed = performance.now() - t0;
        outcome = ship ? "solved" : "no model";
        expect(ship).not.toBeNull();
        expectValidShip(data, ship!, { mask, minCells, required: [["bridge"], ["engineering"]] });
        expectRole(data, ship!, role);
      } finally {
        console.log(`${role.id} ${label} seed ${seed}: ${outcome} in ${((elapsed || performance.now() - t0) / 1000).toFixed(2)} s`);
      }
    }, 300_000);
  });

  it("refuses a role on a grid that cannot hold the minimum hull", async () => {
    expect(await solve({ width: 2, height: 2, free: true, seed: 1, minCells: 1, role: ROLES[0] })).toBeNull();
  }, 120_000);
});
