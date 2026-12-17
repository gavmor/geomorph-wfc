import re
from pathlib import Path

from geomorph_wfc.lp import tileset_to_lp
from geomorph_wfc.tileset import Chunk, Piece, TileSet
from geomorph_wfc.zones import ZONE_LOUD, ZONE_PERSONNEL

WALL = "#" * 40
DOOR = "." * 40
VOID = "_" * 40
OUT = "~" * 40


def tiny() -> TileSet:
    """One 1x1 personnel tile with a door on its east side and an exhaust on its north side."""
    piece = Piece(0, Path("a.png"), "1 Bridge", 0, 1, 1, ZONE_PERSONNEL | ZONE_LOUD)
    chunk = Chunk(0, 0, 0, (VOID, DOOR, WALL, WALL), ports=1)
    return TileSet([piece], [chunk, Chunk(-1, 0, 0, (OUT, OUT, OUT, OUT))])


def facts(lp: str) -> set[str]:
    return {line for line in lp.splitlines() if line and not line.startswith("%")}


def test_tile_facts():
    f = facts(tileset_to_lp(tiny()))
    assert "size(0,1,1)." in f
    assert "loud(0)." in f and "personnel(0)." in f
    assert "port(0,0,0,0)." in f  # exhaust on the north side
    assert "opn(0,0,0,1)." in f  # door on the east side is walkable
    assert "opn(0,0,0,0)." not in f  # an engine port is never walkable
    assert "opn(0,0,0,2)." not in f  # wall


def test_every_side_is_declared_and_empty_space_has_one_socket():
    lp = tileset_to_lp(tiny())
    assert len(re.findall(r"^empty_socket\(\d+\)\.$", lp, re.M)) == 1
    assert len(re.findall(r"^side\(0,0,0,\d,\d+\)\.$", lp, re.M)) == 4


def test_output_is_deterministic():
    assert tileset_to_lp(tiny()) == tileset_to_lp(tiny())
