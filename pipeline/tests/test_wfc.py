import os
from pathlib import Path

import numpy as np
import pytest

from geomorph_wfc.render import exhaust_clear, is_connected, placed_pieces
from geomorph_wfc.tileset import DIRS, OPPOSITE, VOID, Chunk, Piece, TileSet, _piece_chunks
from geomorph_wfc.wfc import Solver

DOOR = "#" * 18 + "." * 4 + "#" * 18
OUT = "~" * 40
WALL = "#" * 40


def toy_tileset():
    """1x1 room and 2x1 'long' room (doors east+west, hull north+south), plus
    a west cap and an east cap (hull on three sides, one door), and the empty chunk."""
    names = ["room", "long", "capL", "capR"]
    pieces = [Piece(i, Path(n), n, 0, 2 if n == "long" else 1, 1) for i, n in enumerate(names)]
    chunks = _piece_chunks(0, {"N": VOID, "S": VOID, "E": DOOR, "W": DOOR}, 1, 1)
    chunks += _piece_chunks(1, {"N": VOID * 2, "S": VOID * 2, "E": DOOR, "W": DOOR}, 2, 1)
    chunks += _piece_chunks(2, {"N": VOID, "S": VOID, "E": DOOR, "W": VOID}, 1, 1)
    chunks += _piece_chunks(3, {"N": VOID, "S": VOID, "E": VOID, "W": DOOR}, 1, 1)
    chunks.append(Chunk(-1, 0, 0, (OUT, OUT, OUT, OUT)))
    return TileSet(pieces, chunks)


def test_corridor_is_filled_with_whole_tiles():
    ts = toy_tileset()
    mask = np.array([[True] * 6])
    grid = Solver(ts, 6, 1, mask, seed=3).solve()
    assert grid is not None
    # every cell holds a real chunk, and a 2x1 tile never loses its other half
    placed = placed_pieces(ts, grid)
    assert sum(ts.pieces[p].cw for p, _, _ in placed) == 6
    for p, x, y in placed:
        for i in range(ts.pieces[p].cw):
            c = ts.chunks[grid[y, x + i]]
            assert (c.piece, c.i) == (p, i)
    assert is_connected(ts, grid)


def test_solution_respects_pairwise_adjacency():
    ts = toy_tileset()
    for seed in range(10):
        grid = Solver(ts, 6, 1, np.ones((1, 6), bool), seed=seed).solve()
        assert grid is not None
        for x in range(5):
            a, b = ts.chunks[grid[0, x]], ts.chunks[grid[0, x + 1]]
            assert a.socks[1] == b.socks[3]  # toy sockets are exact: east side equals neighbour's west side


def test_impossible_shape_returns_none():
    ts = toy_tileset()
    # a 2x2 block needs doors north/south; the toy tiles only have hull there
    assert Solver(ts, 2, 2, np.ones((2, 2), bool), seed=1).solve() is None


def test_mask_forces_empty_cells_and_hull_borders():
    ts = toy_tileset()
    mask = np.array([[False, True, True, False]])
    grid = Solver(ts, 4, 1, mask, seed=1).solve()
    assert grid is not None
    assert grid[0, 0] == ts.empty and grid[0, 3] == ts.empty
    # the room next to the void must show a hull-or-door side it can legitimately meet
    assert ts.chunks[grid[0, 1]].piece >= 0


def test_require_somewhere():
    ts = toy_tileset()
    s = Solver(ts, 6, 1, np.ones((1, 6), bool), seed=5)
    assert s.require_somewhere(ts.matching("long"))
    grid = s.solve()
    assert any(ts.pieces[p].name == "long" for p, _, _ in placed_pieces(ts, grid))


REAL = os.environ.get("GEOMORPH_TILES")


@pytest.mark.skipif(not REAL, reason="set GEOMORPH_TILES to the unzipped Geomorphs.zip")
def test_real_tiles_adjacent_sockets_are_compatible():
    from geomorph_wfc.tileset import load_tileset

    ts = load_tileset(str(REAL))
    grid = None
    for seed in range(30):
        grid = Solver(ts, 5, 2, np.ones((2, 5), bool), seed=seed).solve()
        if grid is not None:
            break
    assert grid is not None
    h, w = grid.shape
    for y in range(h):
        for x in range(w):
            for d, (dx, dy) in enumerate(DIRS):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h:
                    a, b = ts.chunks[grid[y, x]], ts.chunks[grid[ny, nx]]
                    sa, sb = a.socks[d], b.socks[OPPOSITE[d]]
                    if sa.startswith("@") or sb.startswith("@"):
                        assert sa == sb  # sibling chunks of one tile
                    elif "~" in sa or "~" in sb:
                        assert sa.count("_") >= 36 or sb.count("_") >= 36  # outside meets hull
                    else:
                        assert sum(p != q for p, q in zip(sa, sb)) <= 3
                        assert sa.count("_") < 36 and sb.count("_") < 36  # no hull-to-hull between tiles


@pytest.mark.skipif(not REAL, reason="set GEOMORPH_TILES to the unzipped Geomorphs.zip")
def test_engine_ports_only_face_empty_and_fire_clear():
    from geomorph_wfc.tileset import load_tileset

    ts = load_tileset(str(REAL))
    port_chunks = [k for k, c in enumerate(ts.chunks) if c.ports]
    assert port_chunks, "expected engine exhaust ports in the tile set"
    solver = Solver(ts, 2, 1, np.ones((1, 2), bool), seed=0)
    for k in port_chunks:
        for d in range(4):
            if not (ts.chunks[k].ports >> d & 1):
                continue
            row = np.zeros(ts.n, bool)
            row[k] = True
            allowed = solver._allowed(row, d)
            assert allowed.sum() == 1 and allowed[ts.empty]
            empty_row = np.zeros(ts.n, bool)
            empty_row[ts.empty] = True
            assert solver._allowed(empty_row, OPPOSITE[d])[k]
    # Two 361 tiles firing at one another across an empty cell are rejected.
    a = [k for k, c in enumerate(ts.chunks) if c.piece >= 0 and ts.pieces[c.piece].name.startswith("361 ")
         and ts.pieces[c.piece].rot == 0]
    b = [k for k, c in enumerate(ts.chunks) if c.piece >= 0 and ts.pieces[c.piece].name.startswith("361 ")
         and ts.pieces[c.piece].rot == 2]
    assert len(a) == len(b) == 2

    def grid(rows):
        g = np.empty((len(rows), len(rows[0])), dtype=object)
        for y, row in enumerate(rows):
            for x, k in enumerate(row):
                g[y, x] = k
        return g

    w = 2
    assert exhaust_clear(ts, grid([a]))
    assert exhaust_clear(ts, grid([[ts.empty] * w, [ts.empty] * w, a]))
    assert not exhaust_clear(ts, grid([b, [ts.empty] * w, a]))
    assert not exhaust_clear(ts, grid([[0] * w, a]))
