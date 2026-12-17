# geomorph-wfc

Wave function collapse over Robert Pearce's Traveller starship geomorphs
(Eric B. Smith's PNG conversion). Give it a grid size or a silhouette; it
fills the grid with whole geomorph tiles whose edges line up, then writes one
deck-plan PNG.

```
geomorph-wfc /path/to/unzipped/Geomorphs --size 7x4 --free --min-cells 8 \
    --require Bridge --require Engineering --seed 21 -o ship.png
```

![example](docs/example.png)

(`--size 7x4 --free --min-cells 8 --require Bridge --require Engineering --seed 21`; `--require` guarantees presence, not uniqueness: this one drew four bridge tiles.)

## Tiles

Not bundled (CC BY-NC 4.0, ~45 MB). Download
<https://ericbsmith.no-ip.org/zip/Geomorphs/Geomorphs.zip>, unzip it, and pass
that directory. Only `50x50 Corner`, `100x50 Edge`, `100x100 Core`,
`100x100 End` are read; overlays and anything without a door on some side
(tokens, vehicles, hull add-ons) are skipped.

## How it works

- **Cells**: 10x10 map squares (50 ft). Corners are 1x1, edges 2x1, cores and
  ends 2x2. Each tile is cut into 1x1 *chunks*; sides between sibling chunks
  carry a private id only the sibling accepts, so whole tiles are always placed.
- **Sockets**: tiles carry no connection data, so each side is read off the
  picture: the boundary is cut into quarter-square segments and each is `#`
  (ink: wall/door frame), `.` (opaque non-ink: door opening) or `_`
  (transparent). Facing sockets may differ by up to 3 segments (the two
  halves of a door glyph are drawn about a segment apart).
- **Hull**: a side that is >=90% `_` is open space. It may only face the map
  edge or an empty cell, never another tile.
- **Rotations** (and the mirrored tiles already in the set) are all offered.
- **Solver** (`wfc.py`): lowest-entropy collapse, arc-consistency propagation,
  decision stack with bounded backtracking, per-tile weights.
- **Constraints**: `--shape file` (text silhouette, `#` = hull), `--free` (solver
  picks the silhouette), `--require KEYWORD` (pre-places a tile whose name matches),
  `--min-cells`. Results are rejected if doors/open floor don't link all tiles.

## Limits

- Edge matching is pictorial. Wall/door/hull continuity is checked; room
  semantics (a corridor continuing into a corridor) are not.
- Some silhouettes have no solution with this tile set (e.g. a plain 6x3
  rectangle). The solver reports that instead of looping.
- Tile PNGs are re-read at render time; loading all sockets takes ~13 s.

## Prior art

- Gumin, [WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) (2016).
- Karth & Smith, *WaveFunctionCollapse: Content Generation via Constraint
  Solving and Machine Learning*, IEEE ToG 2021 (WFC as constraint solving).
- Merrell, model synthesis (2007), the ancestor.
- Bucklew, Caves of Qud ruins (GDC / Roguelike Celebration 2019): WFC as one pass
  in a pipeline; WFC alone has no large-scale structure or connectivity.
- "Blather, Rinse, Repeat" (2019): constraint propagation over dungeon tiles
  explicitly inspired by 1E DMG geomorphs; found backtracking necessary and slow in Python.
- Probst Minini & Assuncao, SBGames 2020: WFC combined with BSP/CA dungeons.
- Eger et al. 2026, Growing Graph WFC for infinite dungeons.
- For these Traveller geomorphs specifically: Geomorph Shipyard (Ivan Sanchez
  Ortega, manual assembly plus a head/centre/tail/wings random roller) and the
  Role Generator random starship tool. Neither uses a constraint solver. I did
  not find a published WFC solver over Traveller geomorphs.
