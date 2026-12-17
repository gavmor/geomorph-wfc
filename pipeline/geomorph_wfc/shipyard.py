"""Join the geomorph catalogue to Iván Sánchez Ortega's geomorph-shipyard tile data.

geomorph-shipyard (GPLv3, https://gitlab.com/IvanSanchez/geomorph-shipyard) keeps, per
first-generation geomorph, its tonnage and a breakdown of what that tonnage is used for
(Fuel, Engineering, Cargo, Staterooms, ...) plus room counts. A copy of the four relevant
files is vendored under data/geomorph-shipyard (see NOTICE.md).

Definitions follow the shipyard so the numbers never disagree with it:

  tons    sum of the tile's `uses` values. This is how the shipyard's geomorph builder
          totals a ship (`totalDTons`). The entry's own `tons` field is only a label and
          differs from that sum on a few dozen tiles.
  berths  people who can sleep aboard: RoomSingle + 2*RoomDouble + RoomHigh + RoomLuxury.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

FILES = ("core", "corner", "edge", "end")


@dataclass(frozen=True)
class Econ:
    tons: int
    fuel: int
    eng: int
    cargo: int
    berths: int
    rooms: int  # staterooms of any class
    uses: tuple[tuple[str, int], ...] = field(default=())
    exact: bool = True  # retained in the export schema; accepted joins are always exact
    room_single: int = 0
    room_double: int = 0
    room_high: int = 0
    room_luxury: int = 0


def load_shipyard(directory: Path) -> dict[str, list[dict]]:
    """Catalogue key ("101", "548-1", "IS01") -> shipyard entries."""
    out: dict[str, list[dict]] = {}
    for name in FILES:
        for key, entry in json.loads((directory / f"{name}.json").read_text()).items():
            out.setdefault(key, []).append(entry)
    return out


def normalize_title(text: str) -> str:
    """Folder, extension, [Mirror] and (n) tags removed; lower case, single spaces."""
    text = re.sub(r"\.png$", "", text.split("/")[-1], flags=re.I)
    text = re.sub(r"\[mirror\]\s*|\(\d+\)\s*", "", text, flags=re.I)
    return re.sub(r"\s+", " ", text).strip().lower()


def catalogue_keys(name: str) -> list[str]:
    """Candidate shipyard keys for a tile name, most specific first.

    "548 [50x50] (2) Arboretum - Lower"  -> ["548-2", "548"]
    "720 (1) [100x100] Fighter Hangar"   -> ["720-1", "720"]
    "IS01 [100x100] Interstitial Space"  -> ["IS01"]
    """
    m = re.match(r"^(\S+)", name)
    if not m:
        return []
    base = m.group(1)
    tag = re.match(r"^\S+(?:\s+\[[^\]]*\])?\s*\((\d+)\)", name)
    return ([f"{base}-{tag.group(1)}"] if tag else []) + [base]


def match_entry(name: str, shipyard: dict[str, list[dict]], cells: int | None = None) -> tuple[dict, bool] | None:
    """Return a unique normalized-title match under the catalogue number, or None.

    Upstream suffixes identify entries, not necessarily the variant tag in the PNG
    (for example 548-1 points to a title tagged (2)). Search every suffix and
    refuse ambiguous titles. Footprints must also agree when `cells` is given.
    """
    keys = catalogue_keys(name)
    if not keys:
        return None
    base = keys[-1]
    title = normalize_title(name)
    exact = [
        c for key, entries in shipyard.items()
        if key == base or re.fullmatch(re.escape(base) + r"-\d+", key)
        for c in entries
        if (cells is None or (c["sizeX"] // 10) * (c["sizeY"] // 10) == cells)
        and normalize_title(c["url"]) == title
    ]
    return (exact[0], True) if len(exact) == 1 else None


def econ_for(name: str, shipyard: dict[str, list[dict]], cells: int) -> Econ | None:
    """Tonnage and usage for a tile, or None when the shipyard has no usable data for it.
    An entry with an empty usage breakdown (three Engineering decks upstream) counts as no data."""
    found = match_entry(name, shipyard, cells)
    if not found:
        return None
    econ = econ_of(*found)
    return econ if econ.tons > 0 else None


def econ_of(entry: dict, exact: bool = True) -> Econ:
    uses = entry.get("uses", {})
    rooms = entry.get("facilities", {})
    single, double = rooms.get("RoomSingle", 0), rooms.get("RoomDouble", 0)
    high, luxury = rooms.get("RoomHigh", 0), rooms.get("RoomLuxury", 0)
    return Econ(
        tons=int(sum(uses.values())),
        fuel=int(uses.get("Fuel", 0)),
        eng=int(uses.get("Engineering", 0)),
        cargo=int(uses.get("Cargo", 0)),
        berths=int(single + 2 * double + high + luxury),
        rooms=int(single + double + high + luxury),
        room_single=int(single),
        room_double=int(double),
        room_high=int(high),
        room_luxury=int(luxury),
        uses=tuple(sorted((k, int(v)) for k, v in uses.items() if v)),
        exact=exact,
    )
