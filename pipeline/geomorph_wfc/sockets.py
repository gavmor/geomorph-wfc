"""Read edge "sockets" off a geomorph PNG.

A geomorph tile is a rectangle of 5-ft map squares drawn at 60 px per square
with a 120 px transparent margin on every side (Eric B. Smith's conversion of
Robert Pearce's Starship Geomorphs). Tiles carry no explicit connection data:
what has to line up across a tile boundary is the drawing itself -- bulkheads
and hull lines that end at the boundary, doors straddling it, open floor
running through it, empty space outside the hull.

So a side's socket is a 1-D picture of the boundary: the boundary line is cut
into SEG_PX segments (a quarter square) and each segment gets one letter

    #  ink   the band around the boundary is mostly black (wall, door frame)
    .  floor opaque, not ink (open floor, door opening)
    _  void  transparent (outside the hull)

read left-to-right for N/S sides and top-to-bottom for E/W sides. Two tiles
may touch iff the facing sockets are equal.
"""

from __future__ import annotations

import numpy as np
from PIL import Image

SQUARE_PX = 60
MARGIN_PX = 120
SEG_PX = 15
BAND_PX = 4  # half-width of the sampling band around the boundary line
INK_MAX = 90  # RGB max below which an opaque pixel counts as black ink
OPAQUE_MIN = 128
INK_FRACTION = 0.30
VOID_FRACTION = 0.80

SIDES = ("N", "E", "S", "W")


def load_rgba(path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGBA"))


def tile_squares(img: np.ndarray) -> tuple[int, int] | None:
    """(width, height) in map squares, or None if the image is not tile-sized."""
    h, w = img.shape[:2]
    iw, ih = w - 2 * MARGIN_PX, h - 2 * MARGIN_PX
    if iw <= 0 or ih <= 0 or iw % SQUARE_PX or ih % SQUARE_PX:
        return None
    return iw // SQUARE_PX, ih // SQUARE_PX


def _letter(seg: np.ndarray) -> str:
    """seg: (rows, cols, 4) pixels for one segment of one edge band."""
    alpha = seg[..., 3]
    opaque = alpha >= OPAQUE_MIN
    if (~opaque).mean() >= VOID_FRACTION:
        return "_"
    ink = opaque & (seg[..., :3].max(axis=-1) <= INK_MAX)
    return "#" if ink.mean() >= INK_FRACTION else "."


def edge_sockets(img: np.ndarray) -> dict[str, str]:
    """Return {"N","E","S","W": socket string} for a whole tile image."""
    size = tile_squares(img)
    if size is None:
        raise ValueError(f"not tile-sized: {img.shape}")
    w, h = size
    x0, y0 = MARGIN_PX, MARGIN_PX
    x1, y1 = x0 + w * SQUARE_PX, y0 + h * SQUARE_PX
    b = BAND_PX
    xs = range(x0, x1, SEG_PX)
    ys = range(y0, y1, SEG_PX)
    return {
        "N": "".join(_letter(img[y0 - b : y0 + b, x : x + SEG_PX]) for x in xs),
        "S": "".join(_letter(img[y1 - b : y1 + b, x : x + SEG_PX]) for x in xs),
        "W": "".join(_letter(img[y : y + SEG_PX, x0 - b : x0 + b]) for y in ys),
        "E": "".join(_letter(img[y : y + SEG_PX, x1 - b : x1 + b]) for y in ys),
    }
