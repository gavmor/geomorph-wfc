from pathlib import Path

from geomorph_wfc.lp import tileset_to_lp
from geomorph_wfc.shipyard import Econ
from geomorph_wfc.tileset import Chunk, Piece, TileSet

WALL = "#" * 40
OUT = "~" * 40


def one_tile(econ):
    piece = Piece(0, Path("a.png"), "1 Cargo", 0, 1, 1, 0, econ)
    chunk = Chunk(0, 0, 0, (WALL, WALL, WALL, WALL))
    return TileSet([piece], [chunk, Chunk(-1, 0, 0, (OUT, OUT, OUT, OUT))])


def test_tonnage_facts_are_emitted_and_zero_attributes_are_left_out():
    lp = tileset_to_lp(one_tile(Econ(tons=50, fuel=0, eng=12, cargo=30, berths=0, rooms=0)))
    facts = {line for line in lp.splitlines() if line and not line.startswith("%")}
    assert "tons(0,50)." in facts
    assert "attr(eng,0,12)." in facts and "attr(cargo,0,30)." in facts
    assert not any(f.startswith("attr(fuel") or f.startswith("attr(berths") for f in facts)


def test_a_tile_without_shipyard_data_has_no_tonnage_so_presets_can_exclude_it():
    lp = tileset_to_lp(one_tile(None))
    assert "tons(" not in lp and "attr(" not in lp
