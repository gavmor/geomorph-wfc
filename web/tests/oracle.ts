/**
 * Independent checks for finished ships. They share no code with the Clingo
 * rules (src/ship.lp), so a mistake in either the rules or the tile data shows
 * up as a disagreement here. Used by the tests only.
 */
import { expect } from "vitest";
import type { Ship } from "../src/ship";
import {
  ZONE_LOUD,
  ZONE_PERSONNEL,
  isPort,
  opposite,
  type TilesetData,
} from "../src/tileset";

export interface Adjacency {
  readonly patternCount: number;
  allowed(direction: number, pattern: number): readonly number[];
}

/**
 * Chunk b may sit in direction d of chunk a iff a's socket on side d may face b's
 * socket on the opposite side, no loud/personnel pair touches, and an engine port
 * only faces empty space. A side between two chunks of one tile accepts only its sibling.
 */
export function buildAdjacency(data: TilesetData): Adjacency {
  const n = data.chunks.length;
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
  const chunkZone = new Int8Array(n);
  for (let k = 0; k < n; k++) {
    const tile = data.chunks[k]![0];
    chunkZone[k] = tile >= 0 ? data.tiles[tile]!.zone ?? 0 : 0;
  }
  const cache: Map<number, number[]>[][] = [0, 1, 2, 3].map(() => [0, 1, 2, 3].map(() => new Map()));
  const lookup = (d: number, s: number, profile: number): number[] => {
    const memo = cache[d]![profile]!;
    let out = memo.get(s);
    if (!out) {
      out = [];
      const facing = bySocket[opposite(d)]!;
      for (const t of data.match[s]!) {
        for (const k of facing.get(t) ?? []) {
          const z = chunkZone[k]!;
          if (profile & 1 && z & ZONE_LOUD) continue;
          if (profile & 2 && z & ZONE_PERSONNEL) continue;
          out.push(k);
        }
      }
      memo.set(s, out);
    }
    return out;
  };
  return {
    patternCount: n,
    allowed(d, k) {
      if (isPort(data, k, d)) return [data.empty];
      const s = data.sockets[k]![d]!;
      if (s < 0) return [data.partner[k]![d]!];
      const z = chunkZone[k]!;
      const profile = (z & ZONE_PERSONNEL ? 1 : 0) | (z & ZONE_LOUD ? 2 : 0);
      const normal = lookup(d, s, profile);
      // Empty space may also face an engine exhaust.
      return k === data.empty ? [...normal, ...portsBySide[opposite(d)]!] : normal;
    },
  };
}

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

/** Do doors and open floor link every occupied cell to every other? */
export function isConnected(data: TilesetData, ship: Pick<Ship, "width" | "height" | "cells">): boolean {
  const { width: w, height: h, cells } = ship;
  const occupied = (x: number, y: number) => data.chunks[cells[y * w + x]!]![0] >= 0;
  const all: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (occupied(x, y)) all.push(y * w + x);
  if (all.length === 0) return false;
  const seen = new Set<number>([all[0]!]);
  const todo = [all[0]!];
  while (todo.length) {
    const c = todo.pop()!;
    const x = c % w;
    const y = (c - x) / w;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || !occupied(nx, ny) || seen.has(ny * w + nx)) continue;
      const here = data.open[cells[c]!]![d]!;
      const there = data.open[cells[ny * w + nx]!]![opposite(d)]!;
      if (here || there) {
        seen.add(ny * w + nx);
        todo.push(ny * w + nx);
      }
    }
  }
  return seen.size === all.length;
}

/** Every engine port must have a clear firing line to open space: no deck cell anywhere ahead of the nozzle. */
export function exhaustClear(data: TilesetData, ship: Pick<Ship, "width" | "height" | "cells">): boolean {
  const { width: w, height: h, cells } = ship;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = cells[y * w + x]!;
      if (data.chunks[k]![0] < 0) continue;
      for (let d = 0; d < 4; d++) {
        if (!isPort(data, k, d)) continue;
        let nx = x + DX[d]!;
        let ny = y + DY[d]!;
        while (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          if (data.chunks[cells[ny * w + nx]!]![0] >= 0) return false;
          nx += DX[d]!;
          ny += DY[d]!;
        }
      }
    }
  }
  return true;
}

/** Every neighbouring pair, and the hull against open space, obeys the socket, zoning and port rules. */
export function expectConsistent(data: TilesetData, ship: Pick<Ship, "width" | "height" | "cells">): void {
  const adjacency = buildAdjacency(data);
  const { width: w, height: h, cells } = ship;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = cells[y * w + x]!;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d]!;
        const ny = y + DY[d]!;
        const n = nx < 0 || ny < 0 || nx >= w || ny >= h ? data.empty : cells[ny * w + nx]!;
        expect(adjacency.allowed(d, k), `cell ${x},${y} side ${d}`).toContain(n);
      }
    }
  }
}

/** No loud deck shares an edge with a personnel deck (two different decks; one deck may be both). */
export function expectZoned(data: TilesetData, ship: Pick<Ship, "width" | "height" | "cells">): void {
  const { width: w, height: h, cells } = ship;
  const deck = (x: number, y: number) => {
    const [tile, i, j] = data.chunks[cells[y * w + x]!]!;
    return tile < 0 ? null : { id: `${tile}@${x - i},${y - j}`, zone: data.tiles[tile]!.zone ?? 0 };
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = deck(x, y);
      if (!a) continue;
      for (const [nx, ny] of [[x + 1, y], [x, y + 1]] as const) {
        if (nx >= w || ny >= h) continue;
        const b = deck(nx, ny);
        if (!b || a.id === b.id) continue;
        const clash = (a.zone & ZONE_LOUD && b.zone & ZONE_PERSONNEL) || (a.zone & ZONE_PERSONNEL && b.zone & ZONE_LOUD);
        expect(Boolean(clash), `loud beside personnel at ${x},${y}`).toBe(false);
      }
    }
  }
}

/** A finished ship passes every check: consistent, connected, exhaust-clear, whole tiles, within the mask. */
export function expectValidShip(
  data: TilesetData,
  ship: Ship,
  opts: { mask?: boolean[]; minCells?: number; required?: string[][] } = {},
): void {
  const { width: w, height: h } = ship;
  expectConsistent(data, ship);
  expect(isConnected(data, ship), "connected").toBe(true);
  expect(exhaustClear(data, ship), "exhaust clear").toBe(true);
  for (const p of ship.placements) {
    const t = data.tiles[p.tile]!;
    for (let j = 0; j < t.ch; j++) {
      for (let i = 0; i < t.cw; i++) {
        expect(data.chunks[ship.cells[(p.y + j) * w + p.x + i]!]).toEqual([p.tile, i, j]);
      }
    }
  }
  const occupied = ship.cells.reduce((n, k) => n + (data.chunks[k]![0] >= 0 ? 1 : 0), 0);
  expect(occupied).toBeGreaterThanOrEqual(opts.minCells ?? 0);
  expectZoned(data, ship);
  if (opts.mask) {
    for (let i = 0; i < w * h; i++) {
      if (!opts.mask[i]) expect(data.chunks[ship.cells[i]!]![0], `cell ${i} is outside the hull`).toBeLessThan(0);
    }
  }
  for (const terms of opts.required ?? []) {
    const names = ship.placements.map((p) => data.tiles[p.tile]!.name.toLowerCase());
    expect(names.some((n) => terms.some((t) => n.includes(t.toLowerCase()))), `requires ${terms}`).toBe(true);
  }
}
