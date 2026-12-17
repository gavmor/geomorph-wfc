# geomorph-wfc

Wave function collapse over Robert Pearce's Traveller starship geomorphs (Eric B. Smith's PNG conversion). It fills a grid, or a silhouette you draw, with whole geomorph tiles whose walls, doors and hull line up, and draws the deck plan.

Live: https://gavmor.github.io/geomorph-wfc/

![example](docs/example.png)

## Layout

- `web/` (TypeScript, Vite, pnpm): the app. Solving runs in a Web Worker on [@quokkaquery/wfc](https://github.com/Nodlume/wfc) (MIT). The code here builds the adjacency from the exported sockets and adds the ship-specific constraints: hull silhouette, free mode, required tiles, connectivity, minimum size.
- `pipeline/` (Python, build time): reads the tile PNGs, works out each tile's edge sockets, and exports `tileset.json` plus downscaled WebP images for the site. It also holds the first implementation, a standalone Python solver and CLI (`geomorph-wfc`), kept as a reference and for tests.

## Build

Tiles are not in this repo (CC BY-NC 4.0, about 45 MB). Download <https://ericbsmith.no-ip.org/zip/Geomorphs/Geomorphs.zip> and unzip it.

```
cd pipeline && uv venv && uv pip install -e '.[dev]'
.venv/bin/python -m geomorph_wfc.export_site /path/to/Geomorphs ../web/public   # writes 12.6 MB of WebP
cd ../web && pnpm install && pnpm dev          # or: pnpm build, pnpm test
```

`pnpm test` runs the solver against the exported tileset (skipped if `web/public/tileset.json` is missing). `GEOMORPH_TILES=/path/to/Geomorphs .venv/bin/python -m pytest` runs the Python tests, including one on the real tiles.

### Preact and Mantine compatibility

The existing app remains vanilla TypeScript while migration proceeds. `web/compat-smoke.html` is a separate Vite entry that mounts a Mantine button inside `MantineProvider` and imports Mantine's CSS without changing the existing app's styles. Run `pnpm dev` and open `/compat-smoke.html`, or build and serve `dist/compat-smoke.html`, to exercise it. The button increments on click; `tests/mantine-compat.test.ts` also exercises it in jsdom.

The lockfile currently resolves Preact 11.3.0 and Mantine core/hooks 8.3.18. React and React DOM imports, including JSX runtime and client entry points, are aliased to Preact compat by Vite. TypeScript uses React JSX types because Mantine components declare React types; React packages installed as peer dependencies are not intended as the browser renderer. Vitest inlines dependencies so aliases also apply inside Mantine; without that, the test hits an invalid hook call from a second React runtime. Vite 8 emits `use client` directive warnings for Mantine during the client-only build. The button smoke test does not establish compatibility of every Mantine component; browser, accessibility, and generator integration checks remain necessary during migration.

Deploy: `pnpm build`, then publish `web/dist` to the `gh-pages` branch.

## How it works

- **Cells**: 10x10 map squares (50 ft). Corners are 1x1, edges 2x1, cores and ends 2x2. Each tile is cut into 1x1 chunks; sides between sibling chunks accept only that sibling, so whole tiles are always placed.
- **Sockets**: tiles carry no connection data, so each side is read off the picture. The boundary is cut into quarter-square segments and each is `#` (ink: wall or door frame), `.` (opaque non-ink: door opening) or `_` (transparent). Facing sockets may differ by up to 3 segments, because the two halves of a door glyph are drawn about a segment apart.
- **Hull**: a side that is at least 90% `_` is open space. It may only face the map edge or an empty cell, never another tile. The web solver gets this by solving on the grid plus a one-cell ring of empty space.
- **Rotations**: all four, plus the mirrored tiles already in the set. Tokens, vehicles and hull add-ons (no door on any side) are skipped.

## Limits

- Edge matching is pictorial: wall, door and hull continuity is checked, not whether a corridor continues into a corridor.
- Some fixed silhouettes have no solution with this tile set (a plain 6x3 rectangle, for example). The solver reports that. "Let the solver choose the silhouette" avoids it.
- "Must include" guarantees a keyword appears at least once, not exactly once.
- Solving a 7x4 ship takes roughly 5 to 15 s in the browser. AC-4 propagation over about 5,700 chunk patterns is dense, because the common door socket is shared by a large share of tile sides.
- Only the first-generation "Geomorphs" set is used. Starship Geomorphs 2.0 and Adventure Class are other zips on the same page.

## Licence and attribution

Code: MIT (`LICENSE`). Tile art: Starship Geomorphs v2.0 © 2020 Pearce Design Studio, LLC; conversion © 2020 Eric B. Smith; both CC BY-NC 4.0. The Traveller game in all forms is owned by Far Future Enterprises; the site is for personal, non-commercial use under their web-site and fanzine permission.

## Prior art

- Gumin, [WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) (2016).
- Karth & Smith, *WaveFunctionCollapse: Content Generation via Constraint Solving and Machine Learning*, IEEE ToG 2021.
- Merrell, model synthesis (2007), the ancestor.
- Bucklew, Caves of Qud ruins (GDC / Roguelike Celebration 2019): WFC as one pass in a pipeline; WFC alone has no large-scale structure or connectivity.
- "Blather, Rinse, Repeat" (2019): constraint propagation over dungeon tiles explicitly inspired by 1E DMG geomorphs.
- Probst Minini & Assuncao, SBGames 2020: WFC combined with BSP/CA dungeons.
- For these Traveller geomorphs: Geomorph Shipyard (Ivan Sanchez Ortega) assembles by hand with a head/centre/tail/wings random roller; the Role Generator ship tool is template-based. Neither uses a constraint solver. No published WFC solver over Traveller geomorphs was found.
