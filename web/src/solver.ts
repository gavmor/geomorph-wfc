import clingo from "clingo-wasm";
import rules from "./ship.lp?raw";
import { assembleShip, parsePlacements, requestFacts, type Ship, type ShipOptions } from "./ship";
import type { TilesetData } from "./tileset";

/**
 * Clingo runs in the worker that clingo-wasm starts itself, so the page stays
 * responsive while a ship is solved; `stopSolver` ends it by replacing that worker.
 * Randomness: a fresh seed gives a different ship, the same seed the same ship.
 */
const SEARCH = ["--rand-freq=0.05", "--sign-def=rnd"];

/** Fetch the tile facts the pipeline wrote and start the solver. Resolves to the tileset.lp text. */
export async function loadSolver(base: string): Promise<string> {
  const [lp] = await Promise.all([
    fetch(`${base}tileset.lp`).then((r) => {
      if (!r.ok) throw new Error("Tile facts request failed");
      return r.text();
    }),
    clingo.init(),
  ]);
  return lp;
}

/** A ship, or null when no ship satisfies the settings. Throws if the solver itself fails or is stopped. */
export async function solveShip(tilesetLp: string, data: TilesetData, opts: ShipOptions): Promise<Ship | null> {
  const program = `${rules}\n${tilesetLp}\n${requestFacts(data, opts)}`;
  const result = await clingo.run(program, 1, [...SEARCH, `--seed=${opts.seed >>> 0}`]);
  if (result.Result === "ERROR") throw new Error(result.Error);
  const model = result.Call[0]?.Witnesses?.[0];
  if (!model) return null;
  return assembleShip(data, opts.width, opts.height, parsePlacements(model.Value));
}

/** Abort a running solve, then bring a fresh solver up. */
export async function stopSolver(): Promise<void> {
  await clingo.restart();
  await clingo.init();
}
