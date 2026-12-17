"""Export the tileset for the web app.

The browser does no image analysis. This writes

  tileset.json   every chunk's socket ids and sibling links, plus which
                 sockets may face which (for rendering and the test oracle)
  tileset.lp     whole-tile facts for the Clingo rules in web/src/ship.lp
  tiles/N.webp   one downscaled image per source PNG (the browser rotates it)

    python -m geomorph_wfc.export_site <unzipped Geomorphs dir> <web public dir>
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

from .lp import tileset_to_lp
from .shipyard import load_shipyard
from .sockets import MARGIN_PX, SQUARE_PX
from .tileset import CELL_SQUARES, TileSet, load_tileset

SHIPYARD_DIR = Path(__file__).resolve().parent.parent / "data" / "geomorph-shipyard"


def tileset_to_json(ts: TileSet, root: Path, scale: int) -> tuple[dict, dict[str, int]]:
    """JSON-ready dict for `ts`, and the {png path relative to root: image number} map."""
    images: dict[str, int] = {}
    tiles = []
    for p in ts.pieces:
        n = images.setdefault(str(p.path.relative_to(root)), len(images))
        tile = {"name": p.name, "img": n, "rot": p.rot, "cw": p.cw, "ch": p.ch, "zone": p.zone}
        if p.econ:  # dTons and what they are used for, from geomorph-shipyard; absent when the tile is not in its data
            e = p.econ
            tile["hg"] = {"tons": e.tons, "fuel": e.fuel, "eng": e.eng, "cargo": e.cargo,
                          "berths": e.berths, "rooms": e.rooms, "uses": dict(e.uses), "exact": int(e.exact),
                          "room_single": e.room_single, "room_double": e.room_double,
                          "room_high": e.room_high, "room_luxury": e.room_luxury}
        tiles.append(tile)
    data = {
        "cellPx": CELL_SQUARES * SQUARE_PX // scale,
        "marginPx": MARGIN_PX // scale,
        "tiles": tiles,
        # chunk k: [tile index, column in tile, row in tile]; the last chunk is "empty"
        "chunks": [[c.piece, c.i, c.j] for c in ts.chunks],
        # chunk k, direction d (N E S W): socket id on that side, -1 where it borders a sibling chunk
        "sockets": ts.ext_id.T.tolist(),
        # chunk k, direction d: the sibling chunk that must sit there, or -1
        "partner": ts.partner.T.tolist(),
        # chunk k: bitmask N=1 E=2 S=4 W=8 of sides an engine exhaust fires through
        "ports": [int(c.ports) for c in ts.chunks],
        # chunk k, direction d: can you walk through that side (door or open floor, or a sibling chunk)?
        "open": [[int(c.is_open(d)) for d in range(4)] for c in ts.chunks],
        # socket id -> socket ids it may face across an edge
        "match": [[int(t) for t in row.nonzero()[0]] for row in ts.match],
        "weights": [float(w) for w in ts.weight],
        "empty": ts.empty,
    }
    return data, images


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("tiles", type=Path)
    ap.add_argument("public", type=Path)
    ap.add_argument("--scale", type=int, default=4, help="image downscale divisor (60 px/square / scale)")
    a = ap.parse_args(argv)

    ts = load_tileset(a.tiles, shipyard=load_shipyard(SHIPYARD_DIR))
    data, images = tileset_to_json(ts, a.tiles, a.scale)
    out = a.public / "tiles"
    out.mkdir(parents=True, exist_ok=True)
    for file, n in images.items():
        img = Image.open(a.tiles / file).convert("RGBA")
        small = img.resize((img.width // a.scale, img.height // a.scale), Image.Resampling.LANCZOS)
        small.save(out / f"{n}.webp", quality=85, alpha_quality=90, method=6)
    (a.public / "tileset.json").write_text(json.dumps(data, separators=(",", ":")))
    (a.public / "tileset.lp").write_text(tileset_to_lp(ts))
    size = sum(p.stat().st_size for p in out.glob("*.webp"))
    with_data = sum(1 for p in ts.pieces if p.econ)
    print(f"{len(ts.pieces)} orientations ({with_data} with strict shipyard tonnage), {ts.n} chunks, {len(images)} images, {size / 1e6:.1f} MB of WebP")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
