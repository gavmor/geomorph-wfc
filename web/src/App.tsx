import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Button, Checkbox, MantineProvider, MultiSelect, NativeSelect, TextInput, Radio } from '@mantine/core';
import { ROLES, summarize, type Role } from './highguard';
import { FACILITIES, displayName, facilityCounts } from './facilities';
import { drawShip } from './render';
import type { Ship, ShipOptions } from './ship';
import { loadSolver, solveShip, stopSolver } from './solver';
import type { TilesetData } from './tileset';
import { zoneNames } from './tileset';

const base = import.meta.env.BASE_URL;
type Numeric = number | string;
type Hull = 'auto' | 'rect' | 'custom';
const clamp = (v: Numeric, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v)) || min));
const oval = (w: number, h: number) => Array.from({ length: w * h }, (_, i) =>
  (((i % w + .5) / w) * 2 - 1) ** 2 + (((Math.floor(i / w) + .5) / h) * 2 - 1) ** 2 <= 1.05);

interface Outline { w: number; h: number; cells: boolean[] }
function resizeOutline(old: Outline, w: number, h: number): Outline {
  return { w, h, cells: Array.from({ length: w * h }, (_, i) => {
    const x = i % w, y = Math.floor(i / w);
    return x < old.w && y < old.h ? old.cells[y * old.w + x]! : true;
  }) };
}

const fmt = (n: number) => Number(n.toFixed(2)).toLocaleString();

function ManifestCard({ data, ship, role }: { data: TilesetData; ship: Ship; role: Role | null }) {
  const m = summarize(data, ship, role);
  return <section className="manifest" aria-labelledby="manifest-heading">
    <h3 id="manifest-heading">Ship manifest — estimates</h3>
    <p>Role: {role?.label ?? 'Free'}</p>
    {(m.unknownDecks > 0 || m.approximateDecks > 0) && <p>Incomplete or approximate data: {m.unknownDecks} decks uncounted; {m.approximateDecks} matched approximately. Estimates may be incomplete.</p>}
    <p>Hull {fmt(m.hull)} dTons · {m.decks} decks · Fuel {fmt(m.fuel)} dTons · Engineering {fmt(m.engineering)} dTons · Cargo {fmt(m.cargo)} dTons · {m.berths} berths</p>
    <p>Estimated capability: {m.capability ? `J-${m.capability.jump} / M-${m.capability.thrust}` : 'unavailable'} · Design used for estimates: J-{m.design.jump} / M-{m.design.thrust} · Estimated crew {m.crewCount} · Passenger berths {m.passengers}</p>
    <p>Estimated total ship cost {fmt(m.shipCost)} MCr · Estimated monthly expenses {fmt(m.expenses)} KCr/month</p>
    {m.checks.length > 0 && <details><summary>Role requirements</summary><ul>{m.checks.map((c) => <li key={c.label}>{c.label}: {fmt(c.have)} / {fmt(c.need)} {c.unit} — {c.ok ? 'met' : 'not met'}</li>)}</ul></details>}
    <details><summary>Estimate assumptions and breakdown</summary>
      <ul>{m.assumptions.filter((a) => !/\brevenue\b|\bnet\b/i.test(a)).map((a) => <li key={a}>{a}</li>)}</ul>
      <p>Uses: {m.uses.map(([name, value]) => `${name} ${fmt(value)} dTons`).join(', ') || 'none recorded'}</p>
      <p>Crew: {m.crew.map((c) => `${c.kind} ${c.amount}`).join(', ') || 'none'}</p>
      <p>Cost: {m.costs.map((c) => `${c.item} ${fmt(c.mcr)} MCr`).join(', ') || 'none recorded'}</p>
      <p>Monthly: {m.monthly.map((c) => `${c.item} ${fmt(c.kcr)} KCr`).join(', ')}</p>
    </details>
  </section>;
}

function ShipApp() {
  const [data, setData] = useState<TilesetData | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Loading tiles…');
  const [announcement, setAnnouncement] = useState('');
  const [error, setError] = useState('');
  const [width, setWidth] = useState<Numeric>(7);
  const [height, setHeight] = useState<Numeric>(4);
  const [hull, setHull] = useState<Hull>('auto');
  const [outline, setOutline] = useState<Outline>(() => ({ w: 7, h: 4, cells: oval(7, 4) }));
  const [minimum, setMinimum] = useState<Numeric>(8);
  const [seed, setSeed] = useState<Numeric>(21);
  const [selected, setSelected] = useState<string[]>([]);
  const [debug, setDebug] = useState(false);
  const [canvasVisible, setCanvasVisible] = useState(false);
  const [ship, setShip] = useState<Ship | null>(null);
  const [roleId, setRoleId] = useState('free');
  const [solvedRole, setSolvedRole] = useState<Role | null>(null);
  const [downloadSeed, setDownloadSeed] = useState(21);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tileFacts = useRef('');
  const mounted = useRef(false);
  const solving = useRef(false);
  const stopped = useRef(false);
  const stopping = useRef<Promise<boolean>>(Promise.resolve(true));
  const cells = useRef<Array<HTMLInputElement | null>>([]);
  const stopButton = useRef<HTMLButtonElement>(null);
  const goButton = useRef<HTMLButtonElement>(null);
  const counts = useMemo(() => data ? facilityCounts(data) : new Map<string, number>(), [data]);
  const facilities = FACILITIES.filter((f) => counts.has(f.id));
  const chosen = facilities.filter((f) => selected.includes(f.id));
  const summary = chosen.length ? chosen.map((f) => f.label).join(', ') : 'None';

  function announce(message: string) {
    setAnnouncement('');
    requestAnimationFrame(() => { if (mounted.current) setAnnouncement(message); });
  }
  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController();
    const load = async () => {
      try {
        const [loaded, facts] = await Promise.all([
          fetch(`${base}tileset.json`, { signal: abort.signal }).then((response) => {
            if (!response.ok) throw new Error('Tile data request failed');
            return response.json() as Promise<TilesetData>;
          }),
          loadSolver(base),
        ]);
        if (!mounted.current) return;
        tileFacts.current = facts;
        setData(loaded);
        const available = facilityCounts(loaded);
        setSelected(['bridge', 'engineering'].filter((id) => available.has(id)));
        setReady(true);
        setStatus('Ready. Choose options and press Generate.');
      } catch {
        if (!mounted.current) return;
        const message = 'The tile data or solver could not be loaded. Check your connection and reload the page.';
        setStatus(message); setError(message);
      }
    };
    void load();
    return () => { mounted.current = false; abort.abort(); if (solving.current) void stopSolver().catch(() => {}); };
  }, []);

  function updateDimensions(w: Numeric, h: Numeric) {
    setWidth(w); setHeight(h);
    setOutline((old) => resizeOutline(old, clamp(w, 1, 12), clamp(h, 1, 8)));
  }
  function keyCell(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const x = index % outline.w, y = Math.floor(index / outline.w);
    const delta: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = delta[event.key];
    if (!d) return;
    const nx = x + d[0], ny = y + d[1];
    if (nx >= 0 && nx < outline.w && ny >= 0 && ny < outline.h) {
      event.preventDefault(); cells.current[ny * outline.w + nx]?.focus();
    }
  }
  /** Ends the solve in progress; the pending generate() then reports "Stopped.". */
  function stop() {
    stopped.current = true;
    setReady(false);
    stopping.current = stopSolver().then(() => true, () => false);
  }
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !ready || busy || !canvas.current) return;
    setError('');
    const w = clamp(width, 1, 12), h = clamp(height, 1, 8);
    setWidth(w); setHeight(h);
    const mask = resizeOutline(outline, w, h).cells;
    if (hull === 'custom' && !mask.some(Boolean)) {
      setError('The outline is empty. Tick at least one cell, or choose another hull shape.'); return;
    }
    const options: ShipOptions = {
      width: w, height: h, mask: hull === 'custom' ? mask : undefined, free: hull === 'auto',
      seed: Math.round(Number(seed)) || 0, minCells: Math.max(1, Math.round(Number(minimum)) || 1),
      require: chosen.map(({ label, terms }) => ({ label, terms })),
      role: ROLES.find((role) => role.id === roleId) ?? null,
    };
    const target = canvas.current;
    const started = performance.now();
    stopped.current = false; solving.current = true;
    setBusy(true); setShip(null); setCanvasVisible(false);
    setStatus('Solving… large ships can take about ten seconds.');
    announce('Solving started. Large ships can take about ten seconds.');
    requestAnimationFrame(() => stopButton.current?.focus());
    try {
      const result = await solveShip(tileFacts.current, data, options);
      if (!mounted.current) return;
      if (!result) {
        const why = hull === 'custom'
          ? 'No ship: this outline cannot be filled with these tiles and requirements. Try removing a required feature or letting the solver choose the shape.'
          : 'No ship meets the requirements. Try removing a required feature, lowering the minimum size, or letting the solver choose the shape.';
        setStatus(why); setError(why);
      } else {
        await drawShip(target, data, result, base, debug);
        if (!mounted.current) return;
        setCanvasVisible(true); setShip(result); setSolvedRole(options.role ?? null); setDownloadSeed(options.seed);
        const message = `Solved in ${((performance.now() - started) / 1000).toFixed(1)} s.`;
        setStatus(message); announce(`${message} ${result.placements.length} decks placed; the list follows the picture.`);
      }
    } catch {
      if (!mounted.current) return;
      if (stopped.current) {
        setStatus('Stopped.'); announce('Stopped.');
        const restarted = await stopping.current;
        if (!mounted.current) return;
        setReady(restarted);
        if (!restarted) { const message = 'The solver could not be restarted. Reload the page and try again.'; setStatus(message); setError(message); }
      } else {
        setReady(false);
        const message = 'The solver or image renderer failed. Reload the page and try again.';
        setStatus(message); setError(message);
      }
    } finally {
      solving.current = false;
      if (mounted.current) { setBusy(false); requestAnimationFrame(() => goButton.current?.focus()); }
    }
  }
  function download() {
    if (!canvas.current || !ship) return;
    const a = document.createElement('a'); a.href = canvas.current.toDataURL('image/png'); a.download = `ship-seed${downloadSeed}.png`; a.click();
  }
  return <>
    <header><h1>Geomorph WFC</h1><p id="intro">Builds a Traveller starship deck plan from Robert Pearce's geomorph tiles. A solver places whole tiles so that walls, doors and the hull line up; every deck can be reached through the doors; engine exhausts may only fire into clear open space, never into the ship or at another engine; and loud machinery may not share a wall with personnel rooms unless a utility space sits between them.</p></header>
    <main className="workspace">
      <section id="result" aria-labelledby="result-heading" aria-busy={busy}>
        <h2 id="result-heading">Deck plan</h2><p id="status" aria-live="off">{status}</p>
        <p id="announce" className="sr-only" role="status" aria-live="polite">{announcement}</p>
        <canvas id="ship" ref={canvas} role="img" aria-label={ship ? `Generated deck plan: ${ship.placements.length} decks on a ${ship.width} by ${ship.height} grid of 50-foot cells. The list of decks follows.` : 'No deck plan generated yet'} aria-describedby="parts-heading" hidden={!canvasVisible} />
        {ship && data && <ManifestCard data={data} ship={ship} role={solvedRole} />}
        <div id="parts-box" hidden={!ship}><h3 id="parts-heading">Decks used</h3><ol id="parts">{ship?.placements.map((p, i) => { const t = data!.tiles[p.tile]!; return <li key={i}>Row {p.y + 1}, column {p.x + 1}: {displayName(t.name)} ({t.cw} by {t.ch} cells{t.rot ? `, turned ${t.rot * 90}°` : ''}{zoneNames(t.zone).length ? `; ${zoneNames(t.zone).join(', ')}` : ''})</li>; })}</ol></div>
      </section>
      <form id="controls" aria-describedby="intro" onSubmit={(e) => { void generate(e); }}>
        <h2 className="settings-title">Ship settings</h2>
        <NativeSelect label="Ship role" description="Free adds no role requirements. Presets impose minimum fuel, engineering, berths and cargo." value={roleId} onChange={(e) => setRoleId(e.currentTarget.value)} disabled={busy} data={[{ value: 'free', label: 'Free' }, ...ROLES.map((role) => ({ value: role.id, label: role.label }))]} />
        <fieldset disabled={busy}><legend>Size</legend><div className="row size-row">
          <TextInput type="number" id="width" label="Width (cells)" min={1} max={12} value={width} onChange={(e) => updateDimensions(e.currentTarget.value, height)} required description="Each cell is 50 ft square." />
          <TextInput type="number" id="height" label="Height (cells)" min={1} max={8} value={height} onChange={(e) => updateDimensions(width, e.currentTarget.value)} required />
        </div><p className="hint">A 7 × 4 ship is up to 350 ft long. Larger grids take longer.</p></fieldset>
        <details id="hull-settings" className="settings-section"><summary>Hull shape</summary><fieldset disabled={busy}><legend className="sr-only">Hull shape</legend>
          <Radio.Group label="Hull shape" name="hull" value={hull} onChange={(v) => setHull(v as Hull)}><div className="choices">
            <Radio value="auto" label="Let the solver choose" description="Recommended. It shapes the hull itself, using at least the minimum size below." />
            <Radio value="rect" label="Fill the whole rectangle" description="Often impossible with this tile set; if so it says so rather than looping." />
            <Radio value="custom" label="Draw an outline" description="Tick the cells the ship should occupy." />
          </div></Radio.Group>
          {hull === 'custom' && <div id="outline-editor"><div className="row">
            <Button type="button" variant="light" onClick={() => setOutline({ ...outline, cells: oval(outline.w, outline.h) })}>Oval</Button>
            <Button type="button" variant="light" onClick={() => setOutline({ ...outline, cells: outline.cells.map(() => true) })}>All cells</Button>
            <Button type="button" variant="light" onClick={() => setOutline({ ...outline, cells: outline.cells.map(() => false) })}>Clear</Button>
          </div><div id="outline" role="group" aria-label="Hull outline. Tick each cell the ship occupies." style={{ gridTemplateColumns: `repeat(${outline.w}, minmax(1.75rem, 2.75rem))` }}>
            {outline.cells.map((on, i) => <Checkbox key={i} ref={(el) => { cells.current[i] = el; }} aria-label={`Row ${Math.floor(i / outline.w) + 1}, column ${i % outline.w + 1}`} checked={on} onChange={(e) => { const checked = e.currentTarget.checked; setOutline((old) => ({ ...old, cells: old.cells.map((value, j) => i === j ? checked : value) })); }} onKeyDown={(e) => keyCell(e, i)} />)}
          </div></div>}
          <TextInput type="number" id="minCells" label="Minimum size (cells)" description="Only used when the solver chooses the shape." min={1} value={minimum} onChange={(e) => setMinimum(e.currentTarget.value)} disabled={busy || hull !== 'auto'} />
        </fieldset></details>
        <details id="feature-settings" className="settings-section"><summary>Required features <span id="feature-summary" className="summary-value">{summary}</span></summary><fieldset disabled={busy}><legend className="sr-only">Required features</legend>
          <MultiSelect label="Must include" description="At least one deck with each selected feature. Counts show available decks; more features may make solving slower." data={facilities.map((f) => ({ value: f.id, label: `${f.label} (${counts.get(f.id)} decks)` }))} value={selected} onChange={setSelected} searchable clearable hidePickedOptions disabled={busy || !ready} comboboxProps={{ withinPortal: false }} />
        </fieldset></details>
        <details id="search-settings" className="settings-section"><summary>Search options</summary><fieldset disabled={busy}><legend className="sr-only">Search</legend>
          <TextInput type="number" id="seed" label="Seed" description="The same seed and settings always give the same ship." value={seed} onChange={(e) => setSeed(e.currentTarget.value)} />
          <Button id="randomize" type="button" variant="light" onClick={() => setSeed(Math.floor(Math.random() * 1_000_000))}>New random seed</Button>
        </fieldset></details>
        <details id="display-settings" className="settings-section"><summary>Display options</summary><fieldset disabled={busy}><legend className="sr-only">Display</legend><div className="choices">
          <Checkbox id="debug" label="Draw the cell grid" checked={debug} onChange={(e) => setDebug(e.currentTarget.checked)} />
        </div></fieldset></details>
        <div className="buttons"><Button id="go" ref={goButton} type="submit" disabled={!ready || busy}>{ready || busy ? 'Generate' : 'Loading tiles…'}</Button><Button id="stop" ref={stopButton} type="button" hidden={!busy} onClick={stop}>Stop</Button><Button id="download" type="button" disabled={!ship || busy} onClick={download}>Download PNG</Button></div>
        {error && <p id="error" className="error" role="alert">{error}</p>}
      </form>
    </main>
    <footer><p>Source: <a href="https://github.com/gavmor/geomorph-wfc">gavmor/geomorph-wfc</a> (code under <a href="https://www.gnu.org/licenses/gpl-3.0.html">GPLv3</a>). Solver: <a href="https://potassco.org/clingo/">Clingo</a> through <a href="https://github.com/domoritz/clingo-wasm">clingo-wasm</a>.</p><p>Starship Geomorphs v2.0 © 2020 Pearce Design Studio, LLC; PNG conversion © 2020 Eric B. Smith (<a href="https://ericbsmith.no-ip.org/geomorphs/">source</a>). Both licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>; tile images here are downscaled and for non-commercial use only.</p><p>The Traveller game in all forms is owned by Far Future Enterprises. Copyright 1977–2020 Far Future Enterprises. Traveller is a registered trademark of Far Future Enterprises. Far Future permits web sites and fanzines for this game, provided it contains this notice, that Far Future is notified, and subject to a withdrawal of permission on a 90 days notice. This site is for personal, non-commercial use only.</p></footer>
  </>;
}

export function App() { return <MantineProvider defaultColorScheme="auto"><ShipApp /></MantineProvider>; }
