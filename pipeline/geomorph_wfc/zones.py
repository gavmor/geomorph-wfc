"""Acoustic zoning tags read from a geomorph's primary room name.

Architectural programming classifies spaces into noise sources, noise-sensitive
occupants, and service/buffer zones (corridors, storage, plant access, lifts).
Tiles here get three non-exclusive bits from the title before the first '(',
so secondary facilities listed in parentheses do not turn every tile into a
mixed-use one. "Multipurpose" tiles stay neutral: they contain their own mix
and are not usable as a clean acoustic buffer.
"""

from __future__ import annotations

import re

ZONE_LOUD = 1       # machinery, weapons, hangars: noise sources
ZONE_UTILITY = 2    # cargo, fuel, airlocks, cores, service spaces: buffers
ZONE_PERSONNEL = 4  # living, working, medical, command: noise-sensitive rooms

_LOUD = re.compile(
    r"\b(?:engineering(?:-[a-z]+)?|hangars?|hangers?|fighers?|fighters?|weapons?|gunnery|missiles?|"
    r"barbettes?|sandcasters?|launch(?:es)?|docks?|cradles?|repair|manufacturing|construction|mining|"
    r"refiner(?:y|ies)|scrap|recycling|processing|flight deck|drop capsules?|dropships?|gunships?|"
    r"shooting range|xboat|30-dton shuttle)\b",
    re.I,
)
_PERSONNEL = re.compile(
    r"\b(?:bridge|command center|mission control|control room|flight control|crew|crews?|passengers?|"
    r"staterooms?|steerage|quarters?|barracks|lounges?|offices?|office space|conferences?|briefings?|"
    r"librar(?:y|ies)|classrooms?|medical|med bay|med lab|labs?|research|science|observations?|"
    r"arboretums?|hydroponics|agri(?:cultural)?|galley|mess|bars?|restaurants?|casinos?|retail|promenade|"
    r"auditoriums?|holodecks?|holo suites?|gymnasiums?|pool deck|sports complex|dojos?|throne room|"
    r"lobb(?:y|ies)|passenger gate|food court|clinic|cloning|high passage|low berth(?:s)?|survey|scout|"
    r"stellar cartography|communications?|sensors?|robotics lab)\b",
    re.I,
)
_UTILITY = re.compile(
    r"\b(?:cargo|fuel|air ?lock|elevators?|vertical core|interstitial space|transporter|storage|water|"
    r"escape pods?|security checkpoint|brig|prison|vehicle (?:bay|hangar|garage)|air-?raft(?: bay)?|"
    r"atv bay|grav-(?:bike|tank|vehicle) (?:bay|garage)|tank bay|solar|battery|waste processing|"
    r"cradle|docks?|communication dish)\b",
    re.I,
)


def primary_name(name: str) -> str:
    """Room title before any parenthetical feature list, without id/size tags."""
    s = re.sub(r"^[\d,]+\s*", "", name)
    s = re.sub(r"\[[^\]]*\]", "", s).strip()
    s = re.sub(r"^\(\d+\)\s*", "", s)
    return re.split(r"\(", s)[0].strip()


def classify_zone(name: str) -> int:
    p = primary_name(name)
    if p.lower() == "multipurpose":
        return 0
    zone = 0
    if _LOUD.search(p):
        zone |= ZONE_LOUD
    if _PERSONNEL.search(p):
        zone |= ZONE_PERSONNEL
    if _UTILITY.search(p):
        zone |= ZONE_UTILITY
    return zone
