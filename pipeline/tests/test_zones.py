import os

import numpy as np
import pytest

from geomorph_wfc.tileset import load_tileset
from geomorph_wfc.wfc import Solver
from geomorph_wfc.zones import (
    ZONE_LOUD,
    ZONE_PERSONNEL,
    ZONE_UTILITY,
    classify_zone,
    primary_name,
)


def test_classification_uses_primary_title():
    assert classify_zone("101 [100x100] Bridge (3 Station Bridge, 2x Gunnery, Office)") == ZONE_PERSONNEL
    assert classify_zone("361 [100x50] Engineering (Maneuver Drive, Power Plant)") == ZONE_LOUD
    assert classify_zone("Cargo Bay [100x100] Cargo Bay & Launch (20-dTon Launch)") == ZONE_LOUD | ZONE_UTILITY
    assert classify_zone("Fuel Refinery (Intake Scoop)") == ZONE_LOUD | ZONE_UTILITY
    assert classify_zone("Bridge & Cargo Bay (Briefing)") == ZONE_PERSONNEL | ZONE_UTILITY
    assert classify_zone("Engineering & Crew Quarters") == ZONE_LOUD | ZONE_PERSONNEL
    assert classify_zone("589 [50x50] Multipurpose (Cargo Hold, Engineering, Stateroom)") == 0


def test_primary_name_strips_catalogue_and_size_tags():
    assert primary_name("708 [100x100] (2) Bridge & Cargo Bay (8 Stations)") == "Bridge & Cargo Bay"


REAL = os.environ.get("GEOMORPH_TILES")


@pytest.mark.skipif(not REAL, reason="set GEOMORPH_TILES to the unzipped Geomorphs.zip")
def test_loud_and_personnel_are_never_adjacent():
    ts = load_tileset(str(REAL))
    solver = Solver(ts, 1, 1, np.ones((1, 1), bool), seed=0)
    for k in range(ts.n):
        if ts.chunks[k].piece < 0:
            continue
        z = ts.zone[k]
        if not (z & (ZONE_LOUD | ZONE_PERSONNEL)):
            continue
        row = np.zeros(ts.n, bool)
        row[k] = True
        for d in range(4):
            if ts.ext_id[d, k] < 0:
                continue
            allowed = solver._allowed(row, d)
            if z & ZONE_LOUD:
                assert not np.any(allowed & ts.personnel)
            if z & ZONE_PERSONNEL:
                assert not np.any(allowed & ts.loud)
