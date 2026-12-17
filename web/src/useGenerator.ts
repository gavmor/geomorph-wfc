import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import { drawBoard } from "./render";
import type { Frame, Ship, ShipOptions } from "./ship";
import type { TilesetData } from "./tileset";
import type { Request, Response } from "./worker";

const base = import.meta.env.BASE_URL;
type Options = Omit<ShipOptions, "onAttempt" | "onFrame">;
type Run = { worker: Worker; cancelled: boolean; timer?: ReturnType<typeof setTimeout>; wake?: () => void };

/** Owns the worker and its frame queue for exactly the lifetime of the component. */
export function useGenerator(canvas: RefObject<HTMLCanvasElement | null>) {
  const [data, setData] = useState<TilesetData | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Loading tiles…");
  const [error, setError] = useState<string | null>(null);
  const [ship, setShip] = useState<Ship | null>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const active = useRef<Run | null>(null);
  const mounted = useRef(false);

  const cancel = useCallback(() => {
    const run = active.current;
    if (!run) return;
    active.current = null;
    run.cancelled = true;
    run.worker.terminate();
    if (run.timer !== undefined) clearTimeout(run.timer);
    run.wake?.();
  }, []);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    fetch(`${base}tileset.json`, { signal: controller.signal }).then((r) => {
      if (!r.ok) throw new Error(`Tile data: ${r.status}`);
      return r.json() as Promise<TilesetData>;
    }).then((loaded) => {
      if (!mounted.current) return;
      setData(loaded); setReady(true); setStatus("Ready. Choose options and press Generate.");
    }).catch((e: unknown) => {
      if (!mounted.current || controller.signal.aborted) return;
      setError("The tile data could not be loaded. Check your connection and reload the page.");
      setStatus("Tile data could not be loaded.");
      console.error(e);
    });
    return () => { mounted.current = false; controller.abort(); cancel(); };
  }, [cancel]);

  const stop = useCallback(() => {
    cancel();
    if (mounted.current) { setBusy(false); setStatus("Stopped."); }
  }, [cancel]);

  const start = useCallback((options: Options, live: boolean, debug: boolean) => {
    if (!data) return;
    cancel();
    setBusy(true); setError(null); setShip(null); setHasFrame(false); setStatus("Solving…");
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const run: Run = { worker, cancelled: false };
    active.current = run;
    const current = () => mounted.current && active.current === run && !run.cancelled;
    const frames: Frame[] = [];
    let pumping: Promise<void> | null = null;
    const wait = (ms: number) => new Promise<void>((resolve) => {
      run.wake = resolve;
      run.timer = setTimeout(() => { run.timer = undefined; run.wake = undefined; resolve(); }, ms);
    });
    const pump = async () => {
      while (frames.length && current()) {
        let frame = frames.shift()!;
        while (frames.length > 25 && !frame.note) frame = frames.shift()!;
        if (canvas.current) await drawBoard(canvas.current, data, frame, base, debug, current);
        if (!current()) return;
        setHasFrame(true);
        const prefix = `Attempt ${frame.attempt + 1} of ${options.attempts ?? 20}`;
        const decided = frame.cells.reduce((n, k) => n + (k >= 0 ? 1 : 0), 0);
        setStatus(frame.note ? `${prefix}: ${frame.note}` : frame.phase ? `${prefix}: ${frame.phase}` : `${prefix}, step ${frame.step}: ${decided} of ${frame.cells.length} cells decided`);
        await wait(frame.note ? (frame.note === "accepted" ? 500 : 1100) : 90);
      }
    };
    const schedule = () => {
      if (pumping) return;
      pumping = pump().catch((e: unknown) => {
        if (!current()) return;
        cancel(); setBusy(false); setError("Could not draw the ship. Check your connection and try again."); setStatus("Rendering failed."); console.error(e);
      }).finally(() => { pumping = null; if (frames.length && current()) schedule(); });
    };
    worker.onerror = () => {
      if (!current()) return;
      cancel(); setBusy(false); setError("Generation failed. Reload the page and try again."); setStatus("Generation failed.");
    };
    worker.onmessage = async (event: MessageEvent<Response>) => {
      if (!current()) return;
      const r = event.data;
      if (r.kind === "ready") {
        worker.postMessage({ id: 1, live, options } satisfies Request);
      } else if (r.id === 1 && r.kind === "frame") {
        frames.push(r.frame); schedule();
      } else if (r.id === 1 && r.kind === "done") {
        try {
          while (pumping && current()) await pumping;
          if (!current()) return;
          if (r.ship && canvas.current) await drawBoard(canvas.current, data, r.ship, base, debug, current);
          if (!current()) return;
          setShip(r.ship);
          if (r.ship) setStatus(`Solved in ${(r.ms / 1000).toFixed(1)} s on attempt ${r.ship.attempt + 1}, ${r.ship.backtracks} backtracks.`);
          else { const message = "No ship met the requirements. Try another seed, remove a required feature, lower the minimum size or allow more attempts."; setError(message); setStatus(message); }
          cancel(); setBusy(false);
        } catch (e) {
          if (!current()) return;
          cancel(); setBusy(false); setError("Could not draw the ship. Check your connection and try again."); setStatus("Rendering failed."); console.error(e);
        }
      }
    };
    worker.postMessage({ load: new URL(`${base}tileset.json`, document.baseURI).href });
  }, [canvas, cancel, data]);

  return { data, ready, busy, status, error, ship, hasFrame, start, stop };
}
