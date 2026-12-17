import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Button, Checkbox, MantineProvider, MultiSelect, TextInput, Radio } from '@mantine/core';
import { FACILITIES, displayName, facilityCounts } from './facilities';
import { drawBoard, drawShip } from './render';
import type { Frame, Ship } from './ship';
import type { TilesetData } from './tileset';
import { zoneNames } from './tileset';
import type { Request, Response } from './worker';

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

/** Coalesce ordinary frames while preserving and pausing on attempt-ending frames. */
class LiveView {
  private queue: Frame[] = [];
  private running: Promise<void> = Promise.resolve();
  private busy = false;
  private cancelled = false;
  private failed = false;
  constructor(private show: (f: Frame) => Promise<void>, private reduced: boolean, private onError: () => void) {}
  push(frame: Frame) {
    if (this.cancelled) return;
    this.queue.push(frame);
    if (!this.busy) {
      this.busy = true;
      this.running = this.pump().catch(() => { this.failed = true; this.cancel(); this.onError(); }).finally(() => { this.busy = false; });
    }
  }
  cancel() { this.cancelled = true; this.queue = []; }
  async drained() { await this.running; if (this.failed) throw new Error('Frame rendering failed'); }
  private async pump() {
    while (this.queue.length && !this.cancelled) {
      let frame = this.queue.shift()!;
      while (this.queue.length > 25 && !frame.note) frame = this.queue.shift()!;
      await this.show(frame);
      if (!this.cancelled && !this.reduced) await new Promise((r) => setTimeout(r, frame.note ? (frame.note === 'accepted' ? 500 : 1100) : 90));
    }
  }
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
  const [attempts, setAttempts] = useState<Numeric>(20);
  const [selected, setSelected] = useState<string[]>([]);
  const [reduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [live, setLive] = useState(() => !(typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches));
  const [debug, setDebug] = useState(false);
  const [canvasVisible, setCanvasVisible] = useState(false);
  const [ship, setShip] = useState<Ship | null>(null);
  const [downloadSeed, setDownloadSeed] = useState(21);
  const canvas = useRef<HTMLCanvasElement>(null);
  const worker = useRef<Worker | null>(null);
  const handler = useRef<((r: Response) => void) | null>(null);
  const stopRun = useRef<(() => void) | null>(null);
  const workerError = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  const nextId = useRef(1);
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
  function startWorker(): Promise<void> {
    if (!mounted.current) return Promise.reject(new Error('Application unmounted'));
    const instance = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = instance;
    return new Promise((resolve, reject) => {
      let loaded = false;
      instance.onmessage = (event: MessageEvent<Response>) => {
        if (event.data.kind === 'ready') { loaded = true; resolve(); return; }
        handler.current?.(event.data);
      };
      instance.onerror = () => {
        if (!loaded) { reject(new Error('Worker could not load tiles')); return; }
        if (workerError.current) workerError.current();
        else if (mounted.current) {
          const message = 'The solver stopped unexpectedly. Reload the page and try again.';
          setReady(false); setStatus(message); setError(message);
        }
      };
      instance.postMessage({ load: new URL(`${base}tileset.json`, document.baseURI).href });
    });
  }
  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController();
    const load = async () => {
      try {
        const [loaded] = await Promise.all([
          fetch(`${base}tileset.json`, { signal: abort.signal }).then((response) => {
            if (!response.ok) throw new Error('Tile data request failed');
            return response.json() as Promise<TilesetData>;
          }), Promise.resolve().then(startWorker),
        ]);
        if (!mounted.current) return;
        setData(loaded);
        const available = facilityCounts(loaded);
        setSelected(['bridge', 'engineering'].filter((id) => available.has(id)));
        setReady(true);
        setStatus('Ready. Choose options and press Generate.');
      } catch {
        if (!mounted.current) return;
        worker.current?.terminate();
        const message = 'The tile data could not be loaded. Check your connection and reload the page.';
        setStatus(message); setError(message);
      }
    };
    void load();
    return () => { mounted.current = false; abort.abort(); stopRun.current?.(); worker.current?.terminate(); };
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
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !ready || busy || !worker.current || !canvas.current) return;
    setError('');
    const w = clamp(width, 1, 12), h = clamp(height, 1, 8);
    setWidth(w); setHeight(h);
    const mask = resizeOutline(outline, w, h).cells;
    if (hull === 'custom' && !mask.some(Boolean)) {
      setError('The outline is empty. Tick at least one cell, or choose another hull shape.'); return;
    }
    const options: Request['options'] = {
      width: w, height: h, mask: hull === 'custom' ? mask : undefined, free: hull === 'auto',
      seed: Math.round(Number(seed)) || 0, minCells: Math.max(1, Math.round(Number(minimum)) || 1),
      attempts: clamp(attempts, 1, 200), require: chosen.map(({ label, terms }) => ({ label, terms })),
    };
    const request: Request = { id: nextId.current++, live, options };
    const target = canvas.current;
    let cancelled = false;
    let finalDraw: Promise<void> = Promise.resolve();
    setBusy(true); setShip(null); setStatus('Solving…'); announce('Solving started. This can take up to a minute.');
    requestAnimationFrame(() => stopButton.current?.focus());
    const view = new LiveView(async (frame) => {
      await drawBoard(target, data, frame, base, debug);
      if (cancelled || !mounted.current) return;
      setCanvasVisible(true);
      const prefix = `Attempt ${frame.attempt + 1} of ${options.attempts}`;
      const decided = frame.cells.reduce((n, k) => n + (k >= 0 ? 1 : 0), 0);
      setStatus(frame.note ? `${prefix}: ${frame.note}` : frame.phase ? `${prefix}: ${frame.phase}` : `${prefix}, step ${frame.step}: ${decided} of ${frame.cells.length} cells decided`);
      if (frame.note && frame.note !== 'accepted') announce(`${prefix} rejected: ${frame.note.replace(/^rejected: /, '')}`);
    }, reduced, () => workerError.current?.());
    const stopped = new Promise<null>((resolve) => { stopRun.current = () => resolve(null); });
    const done = new Promise<Extract<Response, { kind: 'done' }>>((resolve, reject) => {
      workerError.current = () => reject(new Error('Worker failed'));
      handler.current = (response) => {
        if (response.id !== request.id) return;
        if (response.kind === 'frame') view.push(response.frame);
        if (response.kind === 'done') resolve(response);
      };
    });
    worker.current.postMessage(request);
    try {
      const outcome = await Promise.race([done.then(async (result) => {
        await view.drained();
        if (result.ship && !cancelled) { finalDraw = drawShip(target, data, result.ship, base, debug); await finalDraw; }
        return result;
      }), stopped]);
      stopRun.current = null; handler.current = null; workerError.current = null;
      if (!outcome) {
        cancelled = true; view.cancel(); worker.current?.terminate();
        await view.drained(); await finalDraw;
        if (!mounted.current) return;
        setStatus('Stopped.'); announce('Stopped.'); setReady(false);
        await startWorker();
        if (!mounted.current) return;
        setReady(true); setBusy(false); requestAnimationFrame(() => goButton.current?.focus()); return;
      }
      if (!mounted.current) return;
      if (!outcome.ship) {
        const why = hull === 'custom' ? 'No ship: this outline cannot be filled with these tiles, or no attempt met your requirements. Try another seed, remove a required feature, or let the solver choose the shape.' : 'No ship met the requirements in the allowed attempts. Try another seed, remove a required feature, lower the minimum size or allow more attempts.';
        setStatus(why); setError(why);
      } else {
        setCanvasVisible(true); setShip(outcome.ship); setDownloadSeed(options.seed);
        const message = `Solved in ${(outcome.ms / 1000).toFixed(1)} s on attempt ${outcome.ship.attempt + 1}, ${outcome.ship.backtracks} backtracks.`;
        setStatus(message); announce(`${message} ${outcome.ship.placements.length} decks placed; the list follows the picture.`);
      }
      setBusy(false); requestAnimationFrame(() => goButton.current?.focus());
    } catch {
      cancelled = true; view.cancel(); worker.current?.terminate();
      handler.current = null; workerError.current = null; stopRun.current = null;
      if (!mounted.current) return;
      setBusy(false); setReady(false);
      const message = 'The solver or image renderer failed. Reload the page and try again.';
      setStatus(message); setError(message);
    }
  }
  function download() {
    if (!canvas.current || !ship) return;
    const a = document.createElement('a'); a.href = canvas.current.toDataURL('image/png'); a.download = `ship-seed${downloadSeed}.png`; a.click();
  }
  return <>
    <header><h1>Geomorph WFC</h1><p id="intro">Builds a Traveller starship deck plan from Robert Pearce's geomorph tiles. A solver places whole tiles so that walls, doors and the hull line up; engine exhausts may only fire into clear open space, never into the ship or at another engine; and loud machinery may not share a wall with personnel rooms unless a utility space sits between them.</p></header>
    <main className="workspace">
      <section id="result" aria-labelledby="result-heading" aria-busy={busy}>
        <h2 id="result-heading">Deck plan</h2><p id="status" aria-live="off">{status}</p>
        <p id="announce" className="sr-only" role="status" aria-live="polite">{announcement}</p>
        <canvas id="ship" ref={canvas} role="img" aria-label={ship ? `Generated deck plan: ${ship.placements.length} decks on a ${ship.width} by ${ship.height} grid of 50-foot cells. The list of decks follows.` : 'No deck plan generated yet'} aria-describedby="parts-heading" hidden={!canvasVisible} />
        <div id="parts-box" hidden={!ship}><h3 id="parts-heading">Decks used</h3><ol id="parts">{ship?.placements.map((p, i) => { const t = data!.tiles[p.tile]!; return <li key={i}>Row {p.y + 1}, column {p.x + 1}: {displayName(t.name)} ({t.cw} by {t.ch} cells{t.rot ? `, turned ${t.rot * 90}°` : ''}{zoneNames(t.zone).length ? `; ${zoneNames(t.zone).join(', ')}` : ''})</li>; })}</ol></div>
      </section>
      <form id="controls" aria-describedby="intro" onSubmit={(e) => { void generate(e); }}>
        <h2 className="settings-title">Ship settings</h2>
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
          <TextInput type="number" id="attempts" label="Give up after (attempts)" description="Each attempt starts over; a failed one is shown with the reason." min={1} max={200} value={attempts} onChange={(e) => setAttempts(e.currentTarget.value)} />
        </fieldset></details>
        <details id="display-settings" className="settings-section"><summary>Display options</summary><fieldset disabled={busy}><legend className="sr-only">Display</legend><div className="choices">
          <Checkbox id="live" label="Show the solver working" description="Blue cells are undecided; the number is how many tile pieces could still go there." checked={live} onChange={(e) => setLive(e.currentTarget.checked)} />
          <Checkbox id="debug" label="Draw the cell grid" checked={debug} onChange={(e) => setDebug(e.currentTarget.checked)} />
        </div></fieldset></details>
        <div className="buttons"><Button id="go" ref={goButton} type="submit" disabled={!ready || busy}>{ready ? 'Generate' : 'Loading tiles…'}</Button><Button id="stop" ref={stopButton} type="button" hidden={!busy} onClick={() => stopRun.current?.()}>Stop</Button><Button id="download" type="button" disabled={!ship || busy} onClick={download}>Download PNG</Button></div>
        {error && <p id="error" className="error" role="alert">{error}</p>}
      </form>
    </main>
    <footer><p>Source: <a href="https://github.com/gavmor/geomorph-wfc">gavmor/geomorph-wfc</a>. Solver: <a href="https://github.com/Nodlume/wfc">@quokkaquery/wfc</a>.</p><p>Starship Geomorphs v2.0 © 2020 Pearce Design Studio, LLC; PNG conversion © 2020 Eric B. Smith (<a href="https://ericbsmith.no-ip.org/geomorphs/">source</a>). Both licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>; tile images here are downscaled and for non-commercial use only.</p><p>The Traveller game in all forms is owned by Far Future Enterprises. Copyright 1977–2020 Far Future Enterprises. Traveller is a registered trademark of Far Future Enterprises. Far Future permits web sites and fanzines for this game, provided it contains this notice, that Far Future is notified, and subject to a withdrawal of permission on a 90 days notice. This site is for personal, non-commercial use only.</p></footer>
  </>;
}

export function App() { return <MantineProvider defaultColorScheme="auto"><ShipApp /></MantineProvider>; }
