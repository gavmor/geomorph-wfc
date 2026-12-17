"""geomorph-wfc: fill a ship silhouette with Traveller starship geomorphs."""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import numpy as np

from .render import exhaust_clear, is_connected, placed_pieces, render, tile_names
from .tileset import load_tileset
from .wfc import Solver


def parse_shape(text: str) -> np.ndarray:
    rows = [r for r in text.splitlines() if r.strip()]
    return np.array([[ch not in ". " for ch in r.ljust(max(map(len, rows)))] for r in rows], dtype=bool)


def ellipse(w: int, h: int) -> np.ndarray:
    ys, xs = np.mgrid[0:h, 0:w]
    return (((xs + 0.5) / w * 2 - 1) ** 2 + ((ys + 0.5) / h * 2 - 1) ** 2) <= 1.05


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("tiles", type=Path, help="unzipped Geomorphs.zip (contains '50x50 Corner', ...)")
    ap.add_argument("-o", "--out", type=Path, default=Path("ship.png"))
    ap.add_argument("--size", default="4x3", help="grid in 50-ft cells, WxH (ellipse silhouette)")
    ap.add_argument("--shape", type=Path, help="text file: any non-'.'/space char is hull, one char per cell")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--attempts", type=int, default=20)
    ap.add_argument("--backtracks", type=int, default=300)
    ap.add_argument("--no-rotate", action="store_true")
    ap.add_argument("--keep-disconnected", action="store_true", help="emit solutions whose doors do not link all tiles")
    ap.add_argument("--free", action="store_true", help="let the solver choose the silhouette inside the grid")
    ap.add_argument("--debug", action="store_true", help="draw the cell grid and tile numbers on the output")
    ap.add_argument("--min-cells", type=int, default=0, help="reject ships occupying fewer 50-ft cells")
    ap.add_argument("--require", action="append", default=[], help="tile-name keyword that must appear (repeatable)")
    ap.add_argument("--limit", type=int, help="load only the first N tile files per folder (debug)")
    a = ap.parse_args(argv)

    t0 = time.time()
    ts = load_tileset(a.tiles, rotations=(0,) if a.no_rotate else (0, 1, 2, 3), limit=a.limit)
    print(f"{len(ts.pieces)} tile orientations, {ts.n} chunks, loaded in {time.time() - t0:.1f}s", file=sys.stderr)

    if a.shape:
        mask = parse_shape(a.shape.read_text())
    else:
        w, h = map(int, a.size.lower().split("x"))
        mask = ellipse(w, h)
    h, w = mask.shape

    for attempt in range(a.attempts):
        seed = None if a.seed is None else a.seed + attempt
        solver = Solver(ts, w, h, mask, seed, free=a.free)
        if not all(solver.require_somewhere(ts.matching(kw)) for kw in a.require):
            print(f"attempt {attempt}: cannot place {a.require}", file=sys.stderr)
            continue
        t1 = time.time()
        grid = solver.solve(a.backtracks)
        if grid is None:
            print(f"attempt {attempt}: no solution ({solver.backtracks} backtracks)", file=sys.stderr)
            continue
        names = tile_names(ts, grid)
        if (grid != ts.empty).sum() < a.min_cells:
            print(f"attempt {attempt}: only {(grid != ts.empty).sum()} cells, rejected", file=sys.stderr)
            continue
        if not a.keep_disconnected and not is_connected(ts, grid):
            print(f"attempt {attempt}: disconnected, rejected", file=sys.stderr)
            continue
        if not exhaust_clear(ts, grid):
            print(f"attempt {attempt}: engine exhaust obstructed, rejected", file=sys.stderr)
            continue
        missing = [k for k in a.require if not any(k.lower() in n.lower() for n in names)]
        if missing:
            print(f"attempt {attempt}: missing {missing}, rejected", file=sys.stderr)
            continue
        render(ts, grid, debug=a.debug).save(a.out)
        print("\n".join("".join("." if k == ts.empty else "#" for k in row) for row in grid), file=sys.stderr)
        print(f"attempt {attempt}: solved in {time.time() - t1:.1f}s, {solver.backtracks} backtracks -> {a.out}",
              file=sys.stderr)
        for pid, x, y in placed_pieces(ts, grid):
            p = ts.pieces[pid]
            print(f"({x},{y}) {p.cw}x{p.ch} r{p.rot} {p.name}")
        return 0
    print("no ship produced", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
