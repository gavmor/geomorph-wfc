import { Wfc, grid2d, type WfcStatus } from "@quokkaquery/wfc";
import type { Tileset } from "./tileset";

export type Requirement = string | { label: string; terms: string[] };

export interface ShipOptions {
  width: number;
  height: number;
  /** hull silhouette, row-major height x width; omitted = every cell */
  mask?: boolean[];
  /** let the solver leave cells empty (it picks the silhouette) */
  free?: boolean;
  seed: number;
  /** tiles that must appear: a name keyword, or a labelled set of alternative keywords */
  require?: Requirement[];
  minCells?: number;
  attempts?: number;
  backtrackDepth?: number;
  emptyWeight?: number;
  /** called before each attempt (0-based) */
  onAttempt?: (attempt: number) => void;
  /** called as the solver works: after every observation, and once more with a `note` when an attempt is rejected */
  onFrame?: (frame: Frame) => void;
}

/** A snapshot of the board for live display. */
export interface Frame {
  attempt: number;
  step: number;
  width: number;
  height: number;
  /** chunk index per cell, or -1 while the cell is still undecided */
  cells: Int32Array;
  /** how many chunks each cell could still be */
  remaining: Uint16Array;
  /** why this attempt ended, on its last frame */
  note?: string;
  /** what the solver is doing between observations */
  phase?: string;
}

export interface Placement {
  tile: number;
  x: number;
  y: number;
}

export interface Ship {
  width: number;
  height: number;
  /** chunk index per cell, row-major */
  cells: Int32Array;
  placements: Placement[];
  attempt: number;
  backtracks: number;
}

/** The solver works on the ship plus a one-cell ring of empty space, so that
 *  hull sides at the edge of the map are held to the same rule as everywhere else. */
export function generate(ts: Tileset, opts: ShipOptions): Ship | null {
  const { width: w, height: h } = opts;
  const attempts = opts.attempts ?? 20;
  const empty = ts.data.empty;
  const weights = Float64Array.from(ts.data.weights);
  weights[empty] = opts.emptyWeight ?? 0.15;
  const topology = grid2d(w + 2, h + 2);
  const ringIndex = (x: number, y: number) => topology.index(x + 1, y + 1);

  for (let attempt = 0; attempt < attempts; attempt++) {
    opts.onAttempt?.(attempt);
    const wfc = new Wfc({
      topology,
      adjacency: ts.adjacency,
      weights,
      seed: opts.seed + attempt,
      backtrackDepth: opts.backtrackDepth ?? 8,
    });
    // constraints are replayed after a failed `require` try, so keep them as data
    const base: [number, number][] = [];
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        const inside = x >= 0 && x < w && y >= 0 && y < h;
        if (!inside || (opts.mask && !opts.mask[y * w + x])) base.push([topology.index(x + 1, y + 1), empty]);
      }
    }
    const applyBase = () => {
      wfc.clearConstraints().reset(opts.seed + attempt);
      for (const [cell, pattern] of base) {
        wfc.set(cell, pattern);
        frame(undefined, "applying hull and silhouette");
      }
      if (!opts.free) {
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) if (!opts.mask || opts.mask[y * w + x]) wfc.ban(ringIndex(x, y), empty);
      }
    };
    const frame = (note?: string, phase?: string) => {
      if (!opts.onFrame) return;
      const cells = new Int32Array(w * h).fill(-1);
      const remaining = new Uint16Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = wfc.possibilities(ringIndex(x, y));
          remaining[y * w + x] = p.length;
          if (p.length === 1) cells[y * w + x] = p[0]!;
        }
      }
      opts.onFrame({ attempt, step: wfc.steps, width: w, height: h, cells, remaining, note, phase });
    };
    applyBase();
    if (wfc.status === "contradiction") {
      frame("this silhouette cannot be filled with these tiles");
      return null; // no attempt can do better
    }

    const banned: [number, number][] = [];
    const rng = mulberry(opts.seed + attempt * 7919);
    let placed = true;
    for (const kw of opts.require ?? []) {
      const label = typeof kw === "string" ? kw : kw.label;
      const wanted = ts.matching(typeof kw === "string" ? kw : kw.terms);
      const cells = shuffled(openCells(w, h, opts.mask), rng);
      let ok = false;
      for (const [x, y] of cells) {
        const cell = ringIndex(x, y);
        const drop = wfc.possibilities(cell).filter((p) => !wanted.has(p));
        if (drop.length === wfc.remaining(cell)) continue;
        for (const p of drop) wfc.ban(cell, p);
        if ((wfc.status as WfcStatus) !== "contradiction") {
          banned.push(...drop.map((p): [number, number] => [cell, p]));
          ok = true;
          frame(undefined, `placing required: ${label}`);
          break;
        }
        applyBase();
        for (const [c, p] of banned) wfc.ban(c, p);
      }
      if (!ok) {
        placed = false;
        break;
      }
    }
    if (!placed) {
      frame("could not place every required tile");
      continue;
    }

    while ((wfc.status as WfcStatus) !== "done" && (wfc.status as WfcStatus) !== "contradiction") {
      wfc.step();
      frame();
    }
    if ((wfc.status as WfcStatus) !== "done") {
      frame("contradiction: backtracking exhausted");
      continue;
    }
    const result = wfc.result();
    const cells = new Int32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = result[ringIndex(x, y)]!;

    const ship = describe(ts, w, h, cells, attempt, wfc.backtracks);
    if (cells.reduce((n, k) => n + (k === empty ? 0 : 1), 0) < (opts.minCells ?? 0)) {
      frame("rejected: too few cells");
      continue;
    }
    if (!isConnected(ts, ship)) {
      frame("rejected: doors do not connect every tile");
      continue;
    }
    if (!exhaustClear(ts, ship)) {
      frame("rejected: engine exhaust would hit the ship or another engine");
      continue;
    }
    frame("accepted");
    return ship;
  }
  return null;
}

function describe(ts: Tileset, w: number, h: number, cells: Int32Array, attempt: number, backtracks: number): Ship {
  const placements: Placement[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [tile, i, j] = ts.data.chunks[cells[y * w + x]!]!;
      if (tile >= 0 && i === 0 && j === 0) placements.push({ tile, x, y });
    }
  }
  return { width: w, height: h, cells, placements, attempt, backtracks };
}

/** Do doors and open floor link every occupied cell to every other? */
export function isConnected(ts: Tileset, ship: Ship): boolean {
  const { width: w, height: h, cells } = ship;
  const occupied = (x: number, y: number) => ts.data.chunks[cells[y * w + x]!]![0] >= 0;
  const all: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (occupied(x, y)) all.push(y * w + x);
  if (all.length === 0) return false;
  const seen = new Set<number>([all[0]!]);
  const todo = [all[0]!];
  const dx = [0, 1, 0, -1];
  const dy = [-1, 0, 1, 0];
  while (todo.length) {
    const c = todo.pop()!;
    const x = c % w;
    const y = (c - x) / w;
    for (let d = 0; d < 4; d++) {
      const nx = x + dx[d]!;
      const ny = y + dy[d]!;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || !occupied(nx, ny) || seen.has(ny * w + nx)) continue;
      const here = ts.data.open[cells[c]!]![d]!;
      const there = ts.data.open[cells[ny * w + nx]!]![(d + 2) % 4]!;
      if (here || there) {
        seen.add(ny * w + nx);
        todo.push(ny * w + nx);
      }
    }
  }
  return seen.size === all.length;
}

/** Every engine port must have a clear firing line to open space: no deck
 *  cell anywhere ahead of the nozzle. Stops engines firing into the hull or
 *  at one another across a gap. */
export function exhaustClear(ts: Tileset, ship: Pick<Ship, "width" | "height" | "cells">): boolean {
  const { width: w, height: h, cells } = ship;
  const dx = [0, 1, 0, -1];
  const dy = [-1, 0, 1, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = cells[y * w + x]!;
      if (ts.data.chunks[k]![0] < 0) continue;
      const ports = ts.data.ports?.[k] ?? 0;
      for (let d = 0; d < 4; d++) {
        if (!((ports >> d) & 1)) continue;
        let nx = x + dx[d]!;
        let ny = y + dy[d]!;
        while (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          if (ts.data.chunks[cells[ny * w + nx]!]![0] >= 0) return false;
          nx += dx[d]!;
          ny += dy[d]!;
        }
      }
    }
  }
  return true;
}

/** "####/.##." style silhouette: any character other than '.' or space is hull. */
export function parseShape(text: string): { width: number; height: number; mask: boolean[] } {
  const rows = text.split("\n").filter((r) => r.trim().length > 0);
  const width = Math.max(...rows.map((r) => r.length));
  const mask = rows.flatMap((r) => Array.from(r.padEnd(width), (ch) => ch !== "." && ch !== " "));
  return { width, height: rows.length, mask };
}

function openCells(w: number, h: number, mask?: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!mask || mask[y * w + x]) out.push([x, y]);
  return out;
}

function shuffled<T>(a: T[], rng: () => number): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
