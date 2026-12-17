"""Turn a directory of geomorph PNGs into WFC chunks.

Geomorphs come in three footprints on a 10x10-square (50 ft) base cell:
corner 1x1, edge 2x1, core and end 2x2. WFC wants uniform cells, so every
tile is cut into 1x1-cell *chunks*. Sides on a tile's outside carry the
socket read off the picture; sides between two chunks of the same tile carry
an internal id that only the matching sibling chunk accepts. That way a
solver that only knows "which chunk may sit next to which" still always
places whole tiles.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .sockets import SEG_PX, SIDES, SQUARE_PX, edge_sockets, load_rgba, tile_squares
from .zones import ZONE_LOUD, ZONE_PERSONNEL, classify_zone

CELL_SQUARES = 10
SEGS_PER_CELL = CELL_SQUARES * SQUARE_PX // SEG_PX  # 40
FOLDERS = ("50x50 Corner", "100x50 Edge", "100x100 Core", "100x100 End")
VOID = "_" * SEGS_PER_CELL
OUTSIDE = "~"  # socket of the virtual empty chunk: open space beyond the hull
# Tile catalogue numbers whose art puts a manoeuvre-drive nozzle on a tile
# boundary, and the side(s) it fires through in the unrotated image. These
# sides may only face open space, never another deck tile.
ENGINE_PORTS: dict[str, tuple[str, ...]] = {
    "361": ("N",),          # twin manoeuvre drives, nozzles on the north edge
    "584": ("N", "W"),      # drive in the chamfered north-west hull corner
    "713": ("N",),          # twin MAN nozzles on the north edge
    "716": ("N",),          # M thrusters vent north through the upper hull
}
# direction vectors in (dx, dy); index matches SIDES = N, E, S, W
DIRS = ((0, -1), (1, 0), (0, 1), (-1, 0))
OPPOSITE = (2, 3, 0, 1)


@dataclass(frozen=True)
class Piece:
    pid: int
    path: Path
    name: str
    rot: int  # quarter turns applied to the image (np.rot90 k)
    cw: int  # width in cells after rotation
    ch: int
    zone: int = 0  # acoustic zone bits from zones.py

@dataclass(frozen=True)
class Chunk:
    piece: int  # index into TileSet.pieces, -1 for the empty chunk
    i: int  # cell offset inside the piece
    j: int
    socks: tuple[str, str, str, str]  # N E S W; "@..." = internal id
    ports: int = 0  # bitmask N=1 E=2 S=4 W=8: sides an engine exhaust fires through


class TileSet:
    def __init__(self, pieces: list[Piece], chunks: list[Chunk]):
        self.pieces = pieces
        self.chunks = chunks
        n = len(chunks)
        self.n = n
        self.empty = n - 1  # the virtual all-void chunk is always last
        self.weight = np.ones(n)
        for k, c in enumerate(chunks):
            if c.piece >= 0:
                p = pieces[c.piece]
                self.weight[k] = 1.0 / (p.cw * p.ch)
        self.port = np.zeros((4, n), dtype=bool)
        for k, c in enumerate(chunks):
            for d in range(4):
                self.port[d, k] = bool(c.ports & (1 << d))
        # Acoustic zoning: loud tiles may not share a wall with personnel tiles.
        self.zone = np.array([pieces[c.piece].zone if c.piece >= 0 else 0 for c in chunks], dtype=np.uint8)
        self.loud = (self.zone & ZONE_LOUD) != 0
        self.personnel = (self.zone & ZONE_PERSONNEL) != 0
        # profile bits used by the solver's socket cache: 1 = origin is personnel, 2 = origin is loud
        self.profile = self.personnel.astype(np.uint8) | (self.loud.astype(np.uint8) << 1)
        self._build_compat()

    # -- compatibility tables -------------------------------------------------
    def _build_compat(self) -> None:
        n = self.n
        ext_index: dict[str, int] = {}
        ext_strs: list[str] = []
        self.ext_id = np.full((4, n), -1, dtype=np.int32)
        internal: dict[str, list[tuple[int, int]]] = {}
        for k, c in enumerate(self.chunks):
            for d in range(4):
                s = c.socks[d]
                if s.startswith("@"):
                    internal.setdefault(s, []).append((k, d))
                else:
                    if s not in ext_index:
                        ext_index[s] = len(ext_strs)
                        ext_strs.append(s)
                    self.ext_id[d, k] = ext_index[s]
        # partner[d][k]: the sibling chunk that must sit in direction d, or -1
        self.partner = np.full((4, n), -1, dtype=np.int32)
        for s, ends in internal.items():
            assert len(ends) == 2, s
            (k1, d1), (k2, d2) = ends
            assert d2 == OPPOSITE[d1]
            self.partner[d1, k1] = k2
            self.partner[d2, k2] = k1
        arr = np.array([[ord(ch) for ch in s] for s in ext_strs], dtype=np.uint8)
        self.ext_arr = arr
        self.n_ext = len(ext_strs)
        # sock_ok[d]: (n_ext, n) -- may a chunk whose side d is this socket
        # have chunk k as its neighbour in direction d?
        self.sock_ok = []
        mism = self._mismatch_matrix(arr)
        match = mism <= TOLERANCE
        # Open space outside the hull ("hull" sockets) may only face the outside:
        # the virtual empty chunk, or the edge of the map. Two real tiles may
        # never meet hull-to-hull, and a hull side never mates with a bulkhead.
        is_out = (arr == ord(OUTSIDE)).all(axis=1)
        hull = (arr == ord("_")).sum(axis=1) >= HULL_FRACTION * arr.shape[1]
        either = hull[:, None] | hull[None, :] | is_out[:, None] | is_out[None, :]
        outside = (hull[:, None] & is_out[None, :]) | (is_out[:, None] & hull[None, :]) | (is_out[:, None] & is_out[None, :])
        match = np.where(either, outside, match)
        self.match = match  # (n_ext, n_ext): may socket a face socket b across a shared edge?
        for d in range(4):
            ids = self.ext_id[OPPOSITE[d]]  # neighbour's facing socket
            ok = np.zeros((self.n_ext, n), dtype=bool)
            has = ids >= 0
            ok[:, has] = match[:, ids[has]]
            self.sock_ok.append(ok)
        # An engine exhaust port may only face EMPTY (open space), and no
        # ordinary deck side may mate with a port.
        out_id = ext_index.get(OUTSIDE * SEGS_PER_CELL)
        for d in range(4):
            port_neighbors = self.port[OPPOSITE[d]]
            self.sock_ok[d][:, port_neighbors] = False
            if out_id is not None:
                self.sock_ok[d][out_id, port_neighbors] = True
        # border_ok[d][k]: chunk k may face the outside of the map in direction d
        self.border_ok = np.zeros((4, n), dtype=bool)
        for d in range(4):
            ids = self.ext_id[d]
            has = ids >= 0
            self.border_ok[d, has] = (hull | is_out)[ids[has]]
        self.border_ok |= self.port

    @staticmethod
    def _mismatch_matrix(arr: np.ndarray) -> np.ndarray:
        m = len(arr)
        out = np.empty((m, m), dtype=np.uint8)
        for a in range(0, m, 256):
            out[a : a + 256] = (arr[a : a + 256, None, :] != arr[None, :, :]).sum(axis=2)
        return out

    def matching(self, keyword: str) -> np.ndarray:
        """Boolean mask over chunks: those belonging to a tile whose name contains `keyword`."""
        kw = keyword.lower()
        return np.array([c.piece >= 0 and kw in self.pieces[c.piece].name.lower() for c in self.chunks])

    def describe(self, k: int) -> str:
        c = self.chunks[k]
        if c.piece < 0:
            return "(empty)"
        p = self.pieces[c.piece]
        return f"{p.name} r{p.rot} [{c.i},{c.j}]"


TOLERANCE = 3  # segments (quarter squares) two facing sockets may disagree by
HULL_FRACTION = 0.9  # a side that is at least this void is open space outside the hull


def _piece_chunks(pid: int, sides: dict[str, str], cw: int, ch: int, ports: int = 0) -> list[Chunk]:
    out = []
    for j in range(ch):
        for i in range(cw):
            lo, hi = i * SEGS_PER_CELL, (i + 1) * SEGS_PER_CELL
            vlo, vhi = j * SEGS_PER_CELL, (j + 1) * SEGS_PER_CELL
            n = sides["N"][lo:hi] if j == 0 else f"@{pid}:H{i},{j}"
            s = sides["S"][lo:hi] if j == ch - 1 else f"@{pid}:H{i},{j + 1}"
            w = sides["W"][vlo:vhi] if i == 0 else f"@{pid}:V{i},{j}"
            e = sides["E"][vlo:vhi] if i == cw - 1 else f"@{pid}:V{i + 1},{j}"
            mask = 0
            if ports & 1 and j == 0:
                mask |= 1
            if ports & 2 and i == cw - 1:
                mask |= 2
            if ports & 4 and j == ch - 1:
                mask |= 4
            if ports & 8 and i == 0:
                mask |= 8
            out.append(Chunk(pid, i, j, (n, e, s, w), mask))
    return out


def load_tileset(root: str | Path, rotations: tuple[int, ...] = (0, 1, 2, 3), limit: int | None = None,
                 include: str | None = None) -> TileSet:
    root = Path(root)
    pieces: list[Piece] = []
    chunks: list[Chunk] = []
    for folder in FOLDERS:
        files = sorted((root / folder).glob("*.png"))
        for path in files:
            if "Overlay" in path.name:
                continue
            if include and include.lower() not in path.name.lower():
                continue
            img = load_rgba(path)
            sq = tile_squares(img)
            if sq is None or sq[0] % CELL_SQUARES or sq[1] % CELL_SQUARES:
                continue
            for rot in rotations:
                rimg = np.rot90(img, rot)
                rsq = tile_squares(rimg)
                assert rsq is not None
                cw, ch = rsq[0] // CELL_SQUARES, rsq[1] // CELL_SQUARES
                sides = edge_sockets(rimg)
                if not any("." in s for s in sides.values()):
                    break  # no door on any side: a token, vehicle or hull add-on, not a connectable deck
                ports = 0
                for side in ENGINE_PORTS.get(path.stem.split()[0], ()):
                    ports |= 1 << ((SIDES.index(side) - rot) % 4)
                pid = len(pieces)
                pieces.append(Piece(pid, path, path.stem, rot, cw, ch, classify_zone(path.stem)))
                chunks.extend(_piece_chunks(pid, sides, cw, ch, ports))
            if limit and len(pieces) >= limit:
                break
    out = OUTSIDE * SEGS_PER_CELL
    chunks.append(Chunk(-1, 0, 0, (out, out, out, out)))
    return TileSet(pieces, chunks)

