from pathlib import Path

from geomorph_wfc.shipyard import catalogue_keys, econ_for, load_shipyard, match_entry, normalize_title

DATA = Path(__file__).resolve().parent.parent / "data" / "geomorph-shipyard"


def entry(url, cells=1, uses=None, **facilities):
    size = {1: (10, 10), 2: (20, 10), 4: (20, 20)}[cells]
    return {"url": url, "sizeX": size[0], "sizeY": size[1], "uses": uses or {}, "facilities": facilities}


def test_keys_carry_the_variant_tag_before_the_plain_number():
    assert catalogue_keys("548 [50x50] (2) Arboretum - Lower (Fresher)") == ["548-2", "548"]
    assert catalogue_keys("720 (1) [100x100] Fighter Hangar") == ["720-1", "720"]
    assert catalogue_keys("IS01 [100x100] Interstitial Space") == ["IS01"]
    assert catalogue_keys("101 [100x100] Multipurpose (Offices, Fuel)") == ["101"]


def test_titles_ignore_folder_extension_mirror_and_variant_tags():
    a = "corner/502 [50x50] [Mirror] Fuel Deck (Intake Scoop).png"
    b = "502 [50x50] Fuel Deck (Intake Scoop)"
    assert normalize_title(a) == normalize_title(b) == "502 [50x50] fuel deck (intake scoop)"


def test_exact_title_beats_a_looser_key_match():
    sy = {"359": [entry("edge/359 [100x50] Engineering.png", 2, {"Engineering": 50})],
          "127": [entry("core/127 [100x100] (2) Bays - Door.png", 4, {"Cargo": 10}),
                  entry("core/127 [100x100] (3) Bays - Upper.png", 4, {"Cargo": 20})]}
    sy["127-1"] = [entry("core/127 [100x100] (1) Bays.png", 4, {"Cargo": 30})]
    found = match_entry("127 [100x100] (1) Bays", sy, 4)
    assert found is not None and found[1] and found[0]["uses"] == {"Cargo": 30}
    found = match_entry("359 [100x50] (2) Engineering - Lower", sy, 2)
    assert found is None
    assert econ_for("359 [100x50] (2) Engineering - Lower", sy, 2) is None


def test_title_match_searches_all_suffix_keys_not_just_the_tile_variant():
    sy = {"548-1": [entry("corner/548 [50x50] (2) Arboretum - Lower (Fresher).png", 1, {"Cargo": 10})],
          "548-2": [entry("corner/548 [50x50] (2) Arboretum - Upper (Lounge).png", 1, {"Cargo": 20})]}
    found = match_entry("548 [50x50] (2) Arboretum - Lower (Fresher)", sy, 1)
    assert found is not None and found[0]["uses"] == {"Cargo": 10}


def test_duplicate_exact_titles_across_keys_are_ambiguous():
    sy = {"1-1": [entry("a/1 [50x50] (1) X.png", 1, {"Cargo": 5})],
          "1-2": [entry("b/1 [50x50] (2) X.png", 1, {"Cargo": 6})]}
    assert match_entry("1 [50x50] (1) X", sy, 1) is None


def test_ambiguous_and_wrongly_sized_entries_are_refused():
    sy = {"1": [entry("a/1 [50x50] X.png", 1, {"Cargo": 5}), entry("b/1 [50x50] Y.png", 1, {"Cargo": 6})]}
    assert match_entry("1 [50x50] Z", sy, 1) is None  # two candidates, no exact title
    assert match_entry("1 [50x50] X", sy, 4) is None  # footprint disagrees
    assert match_entry("2 [50x50] X", sy, 1) is None  # unknown number


def test_econ_follows_the_shipyard_definitions():
    sy = {"101": [entry("core/101 [100x100] Multipurpose.png", 4,
                        {"Fuel": 40, "Engineering": 48, "Medical": 8, "Staterooms": 20, "Lounge": 78, "Docking": 6},
                        RoomSingle=4, RoomDouble=1, RoomHigh=2, RoomLuxury=1)]}
    e = econ_for("101 [100x100] Multipurpose", sy, 4)
    assert e is not None and e.exact
    assert e.tons == 200  # sum of the usage breakdown, as the shipyard builder totals a ship
    assert (e.fuel, e.eng, e.cargo) == (40, 48, 0)
    assert e.berths == 4 + 2 * 1 + 2 + 1
    assert e.rooms == 4 + 1 + 2 + 1


def test_an_empty_usage_breakdown_is_no_data():
    sy = {"578": [entry("corner/578 [50x50] Engineering.png", 1, {})]}
    assert econ_for("578 [50x50] Engineering", sy, 1) is None


def test_the_vendored_data_loads_and_a_known_deck_is_real_fuel():
    sy = load_shipyard(DATA)
    e = econ_for("501 [50x50] Fuel Deck (Intake Scoop)", sy, 1)
    assert e is not None and e.fuel == 34 and e.tons == 34
