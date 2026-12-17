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
