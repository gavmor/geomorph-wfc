# geomorph-wfc

Starship deck plans from Robert Pearce's Traveller geomorphs (Eric B. Smith's PNG conversion). It fills a grid, or a silhouette you draw, with whole geomorph tiles whose walls, doors and hull line up, and draws the deck plan. The tiles are placed by an answer-set-programming solver ([Clingo](https://potassco.org/clingo/), running in the browser as WebAssembly). It started as wave function collapse; the name stuck.

Live: https://www.gavmor.com/geomorph-wfc/

![example](docs/example.png)

## Layout

- `web/` (Preact, Mantine, Vite, pnpm): the app. [`src/ship.lp`](web/src/ship.lp) is the whole ship specification as Clingo rules: non-overlap, hull silhouette, wall and door matching, acoustic zoning, engine exhaust clearance, required decks, and connectivity. `src/solver.ts` runs it with [clingo-wasm](https://github.com/domoritz/clingo-wasm), which starts its own Web Worker, so the page stays responsive and Stop ends the solve. `src/ship.ts` builds the per-request facts (grid, hull cells, required sets) and turns the model back into a ship.
- `pipeline/` (Python, build time): reads the tile PNGs, derives edge sockets and tile metadata, joins the vendored geomorph-shipyard metadata by catalogue number and normalized title, and exports `tileset.json` (for drawing and the test oracle), `tileset.lp` (whole-tile facts for `ship.lp`) and downscaled WebP images. It contains no solver and no rules.

## Build

Tiles are not in this repo (CC BY-NC 4.0, about 45 MB). Download <https://ericbsmith.no-ip.org/zip/Geomorphs/Geomorphs.zip> and unzip it.

```
cd pipeline && uv venv && uv pip install -e '.[dev]'
.venv/bin/python -m geomorph_wfc.export_site /path/to/Geomorphs ../web/public   # writes 12.6 MB of WebP
cd ../web && pnpm install && pnpm dev          # or: pnpm build, pnpm test
```

`pnpm test` runs the real Clingo rules over the exported tileset and checks every ship with `tests/oracle.ts`, which shares no code with the rules: socket adjacency, zoning, engine ports, connectivity, exhaust clearance, whole tiles, hull mask and required decks (skipped if `web/public/tileset.*` is missing). `.venv/bin/python -m pytest` runs the Python extraction and export tests.

Deploy: pushing to `main` runs `.github/workflows/deploy.yml`, which downloads the tiles, exports them, runs the tests, builds `web/dist` and deploys it to GitHub Pages. A manual run is available from the Actions tab.

## How it works

- **Cells**: 10x10 map squares (50 ft). Corners are 1x1, edges 2x1, cores and ends 2x2. The solver places whole tiles: one choice per tile orientation and grid position. `tileset.json` also cuts each tile into 1x1 chunks, which is how ships are drawn and checked.
- **Sockets**: tiles carry no connection data, so each side is read off the picture. The boundary is cut into quarter-square segments and each is `#` (ink: wall or door frame), `.` (opaque non-ink: door opening) or `_` (transparent). Facing sockets may differ by up to 3 segments, because the two halves of a door glyph are drawn about a segment apart.
- **Hull**: a side that is at least 90% `_` is open space. It may only face the map edge or an empty cell, never another tile. The rules treat every unoccupied cell, and a one-cell ring around the grid, as empty space.
- **Engines**: the four tiles with manoeuvre drives (361, 584, 713, 716) carry exhaust-port sides in the catalogue data. A port may only face empty space, never another tile, and its firing line must stay clear all the way out of the grid, so engines cannot fire into the hull or at one another across a gap.
- **Acoustic zoning**: each tile carries loud / utility / personnel bits from its primary room title (parenthetical secondary features ignored; `Multipurpose` stays untagged). Loud machinery, weapons and hangars may not share an edge with personnel, medical, command or living spaces; utility tiles (cargo, fuel, airlocks, cores, circulation) can sit between them as buffers. This follows the architectural programming ideas of acoustic zoning and negative adjacency: group noise sources, keep them apart from noise-sensitive rooms, and put service/storage/circulation between them when separation is needed.
- **Rotations**: all four, plus the mirrored tiles already in the set. Tokens, vehicles and hull add-ons (no door on any side) are skipped.
- **Roles and manifest**: Free mode imposes no High Guard floors. The four optional roles apply conservative fuel, engineering, cargo and berth requirements; role-specific cargo and passenger minimums are design choices, not Traveller rules. Presets exclude decks without a unique matching usable shipyard record; Free mode retains them. Mirrored titles are normalized before matching. Hull dTons are the sum of a tile's usage breakdown, as in the upstream shipyard builder; the same total is used by the solver and manifest.
- **Estimates, not a complete ship design**: the manifest estimates capability and costs from aggregate deck space using assumed drives, a TL12 fusion plant and a standard gravity hull. Crew counts and berth floors include core operators and the shipyard's occupancy-based medics and accommodation-based stewards; they do not include gunners, docking crews or other specialty staff. Component details missing from the catalogue—including computers, sensors and weapons—are not included in the cost. Monthly expenses assume a typical 1/240 mortgage and include maintenance, salaries, life support and fusion fuel. Freight, passage and profit are not estimated.

## Limits

- Edge matching is pictorial: wall, door and hull continuity is checked, not whether a corridor continues into a corridor.
- Some fixed silhouettes have no solution with this tile set (a plain 6x3 rectangle, for example). The solver proves that in a couple of seconds and reports it. "Let the solver choose the silhouette" avoids it.
- "Must include" guarantees a keyword appears at least once, not exactly once. Matching is against the whole deck name, parenthesised features included.
- Solving takes about 3 s for 7x4, about 9 s for 10x6 and about 23 s for 12x8 (the largest the form allows) in a browser: single-threaded WebAssembly, and most of the time is grounding the rules. Measured in Node, whole-process memory peaks near 420 MB, 610 MB and 840 MB for those sizes (238 MB of that is the idle baseline), so the largest grids may be too heavy for phones. Untested on a phone.
- Tile frequency is uniform: every deck orientation is equally likely, so rare decks show up more often than a weighted generator would show them.
- Only the first-generation "Geomorphs" set is used. Starship Geomorphs 2.0 and Adventure Class are other zips on the same page.

## Licence and attribution

Code: GPL-3.0-only (`LICENSE`), from 2026-12-17; earlier commits were published under the MIT licence. The code and tile metadata may draw on [geomorph-shipyard](https://gitlab.com/IvanSanchez/geomorph-shipyard) by Iván Sánchez Ortega (GPLv3), which is why the licence changed. Tile art: Starship Geomorphs v2.0 © 2020 Pearce Design Studio, LLC; conversion © 2020 Eric B. Smith; both CC BY-NC 4.0, shipped as separate assets and not part of the GPL-licensed code (geomorph-shipyard pairs GPLv3 code with the same images the same way). The Traveller game in all forms is owned by Far Future Enterprises; the site is for personal, non-commercial use under their web-site and fanzine permission.

## Prior art

- Gumin, [WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) (2016).
- Smith & Mateas (and later Karth & Smith), answer set programming for procedural content generation, which this project's solver follows; Karth & Smith, *WaveFunctionCollapse: Content Generation via Constraint Solving and Machine Learning*, IEEE ToG 2021, frame WFC itself as constraint solving.
- Merrell, model synthesis (2007), the ancestor.
- Bucklew, Caves of Qud ruins (GDC / Roguelike Celebration 2019): WFC as one pass in a pipeline; WFC alone has no large-scale structure or connectivity.
- "Blather, Rinse, Repeat" (2019): constraint propagation over dungeon tiles explicitly inspired by 1E DMG geomorphs.
- Probst Minini & Assuncao, SBGames 2020: WFC combined with BSP/CA dungeons.
- For these Traveller geomorphs: Geomorph Shipyard (Ivan Sanchez Ortega) assembles by hand with a head/centre/tail/wings random roller; the Role Generator ship tool is template-based. Neither uses a constraint solver. No published WFC solver over Traveller geomorphs was found.
