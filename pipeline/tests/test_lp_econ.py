from pathlib import Path

from geomorph_wfc.export_site import tileset_to_json
from geomorph_wfc.lp import tileset_to_lp
from geomorph_wfc.shipyard import Econ, econ_for, load_shipyard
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


def test_real_room_classes_survive_json_and_asp_export():
    data = Path(__file__).resolve().parent.parent / "data" / "geomorph-shipyard"
    shipyard = load_shipyard(data)
    source = shipyard["187"][0]
    name = Path(source["url"]).stem
    econ = econ_for(name, shipyard, 4)
    assert econ is not None
    ts = one_tile(econ)
    tile = tileset_to_json(ts, Path("."), 4)[0]["tiles"][0]["hg"]
    expected = {"room_single": 2, "room_double": 2, "room_high": 2, "room_luxury": 6}
    assert {key: tile[key] for key in expected} == expected
    assert tile["rooms"] == 12 and tile["berths"] == 14
    facts = set(tileset_to_lp(ts).splitlines())
    assert {f"attr({key},0,{value})." for key, value in expected.items()} <= facts


def test_missing_room_classes_export_as_zero_in_json_and_no_asp_fact():
    data = Path(__file__).resolve().parent.parent / "data" / "geomorph-shipyard"
    econ = econ_for("501 [50x50] Fuel Deck (Intake Scoop)", load_shipyard(data), 1)
    assert econ is not None
    ts = one_tile(econ)
    hg = tileset_to_json(ts, Path("."), 4)[0]["tiles"][0]["hg"]
    assert all(hg[key] == 0 for key in ("room_single", "room_double", "room_high", "room_luxury"))
    assert "attr(room_" not in tileset_to_lp(ts)
