"""Compose a solved grid into one deck-plan image, and run sanity checks on it."""

from __future__ import annotations

import numpy as np
from PIL import Image

from .sockets import MARGIN_PX, SQUARE_PX
from .tileset import CELL_SQUARES, DIRS, OPPOSITE, TileSet

CELL_PX = CELL_SQUARES * SQUARE_PX


def placed_pieces(ts: TileSet, grid: np.ndarray) -> list[tuple[int, int, int]]:
    """[(piece index, cell x, cell y)] for each whole tile in the solution."""
    out = []
    h, w = grid.shape
    for y in range(h):
        for x in range(w):
            c = ts.chunks[grid[y, x]]
            if c.piece >= 0 and c.i == 0 and c.j == 0:
                out.append((c.piece, x, y))
    return out


def render(ts: TileSet, grid: np.ndarray, background=(255, 255, 255, 255), debug: bool = False) -> Image.Image:
    h, w = grid.shape
    canvas = Image.new("RGBA", (w * CELL_PX + 2 * MARGIN_PX, h * CELL_PX + 2 * MARGIN_PX), background)
    for pid, x, y in placed_pieces(ts, grid):
        p = ts.pieces[pid]
        arr = np.rot90(np.asarray(Image.open(p.path).convert("RGBA")), p.rot)
        tile = Image.fromarray(np.ascontiguousarray(arr))
        canvas.alpha_composite(tile, (x * CELL_PX, y * CELL_PX))
    if debug:  # cell grid and tile numbers, to see where the solver put what
        from PIL import ImageDraw

        dr = ImageDraw.Draw(canvas)
        for y in range(h + 1):
            dr.line([(MARGIN_PX, MARGIN_PX + y * CELL_PX), (MARGIN_PX + w * CELL_PX, MARGIN_PX + y * CELL_PX)], fill=(255, 0, 0, 255), width=3)
        for x in range(w + 1):
            dr.line([(MARGIN_PX + x * CELL_PX, MARGIN_PX), (MARGIN_PX + x * CELL_PX, MARGIN_PX + h * CELL_PX)], fill=(255, 0, 0, 255), width=3)
        for pid, x, y in placed_pieces(ts, grid):
            dr.text((MARGIN_PX + x * CELL_PX + 10, MARGIN_PX + y * CELL_PX + 10), ts.pieces[pid].name[:4], fill=(255, 0, 0, 255))
    return canvas.convert("RGB")


def is_connected(ts: TileSet, grid: np.ndarray) -> bool:
    """Do the doors/open floor in the sockets link every occupied cell?

    Two neighbouring cells are linked when the shared edge has an opening ('.')
    on either side, or when both cells belong to the same tile.
    """
    h, w = grid.shape
    occupied = [(x, y) for y in range(h) for x in range(w) if ts.chunks[grid[y, x]].piece >= 0]
    if not occupied:
        return False
    seen = {occupied[0]}
    todo = [occupied[0]]
    while todo:
        x, y = todo.pop()
        c = ts.chunks[grid[y, x]]
        for d, (dx, dy) in enumerate(DIRS):
            nx, ny = x + dx, y + dy
            if not (0 <= nx < w and 0 <= ny < h) or (nx, ny) in seen:
                continue
            n = ts.chunks[grid[ny, nx]]
            if n.piece < 0:
                continue
            a, b = c.socks[d], n.socks[OPPOSITE[d]]
            port_here = bool(c.ports >> d & 1)
            port_there = bool(n.ports >> OPPOSITE[d] & 1)
            if (not port_here and not port_there) and (a.startswith("@") or "." in a or "." in b):
                seen.add((nx, ny))
                todo.append((nx, ny))
    return len(seen) == len(occupied)


def exhaust_clear(ts: TileSet, grid: np.ndarray) -> bool:
    """Every engine port must have an unobstructed line to open space: no
    deck cell anywhere along its firing line. This forbids both engines
    firing into the hull and engines firing at one another."""
    h, w = grid.shape
    for y in range(h):
        for x in range(w):
            c = ts.chunks[grid[y, x]]
            if c.piece < 0 or not c.ports:
                continue
            for d, (dx, dy) in enumerate(DIRS):
                if not (c.ports >> d & 1):
                    continue
                nx, ny = x + dx, y + dy
                while 0 <= nx < w and 0 <= ny < h:
                    if ts.chunks[grid[ny, nx]].piece >= 0:
                        return False
                    nx += dx
                    ny += dy
    return True


def tile_names(ts: TileSet, grid: np.ndarray) -> list[str]:
    return [ts.pieces[pid].name for pid, _, _ in placed_pieces(ts, grid)]
