import { drawShip } from "./render";
import { parseShape, type Ship } from "./ship";
import type { TilesetData } from "./tileset";
import type { Request, Response } from "./worker";

const base = import.meta.env.BASE_URL;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const go = $<HTMLButtonElement>("go");
const download = $<HTMLButtonElement>("download");
const status = $("status");
const canvas = $<HTMLCanvasElement>("ship");
const parts = $("parts");

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
let data: TilesetData;
let nextId = 1;
let pending: ((r: Response) => void) | undefined;

worker.onmessage = (e: MessageEvent<Response>) => pending?.(e.data);
worker.postMessage({ load: new URL(`${base}tileset.json`, document.baseURI).href });

async function init(): Promise<void> {
  const [loaded] = await Promise.all([
    fetch(`${base}tileset.json`).then((r) => r.json() as Promise<TilesetData>),
    new Promise<void>((resolve) => {
      pending = (r) => r.kind === "ready" && resolve();
    }),
  ]);
  data = loaded;
  go.disabled = false;
  go.textContent = "Generate";
  status.textContent = `${data.tiles.length} tile orientations, ${data.chunks.length} chunks loaded.`;
}

function num(id: string): number {
  return Number($<HTMLInputElement>(id).value);
}

$("controls").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const shapeText = $<HTMLTextAreaElement>("shape").value;
  const shape = shapeText.trim() ? parseShape(shapeText) : undefined;
  const id = nextId++;
  const request: Request = {
    id,
    options: {
      width: shape?.width ?? num("width"),
      height: shape?.height ?? num("height"),
      mask: shape?.mask,
      free: $<HTMLInputElement>("free").checked,
      seed: num("seed"),
      minCells: num("minCells"),
      attempts: num("attempts"),
      require: $<HTMLInputElement>("require")
        .value.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    },
  };
  go.disabled = true;
  download.disabled = true;
  const attempts = request.options.attempts ?? 20;
  const done = new Promise<Extract<Response, { kind: "done" }>>((resolve) => {
    pending = (r) => {
      if (r.id !== id) return;
      if (r.kind === "attempt") status.textContent = `Solving… attempt ${r.attempt + 1} of ${attempts}`;
      if (r.kind === "done") resolve(r);
    };
  });
  status.textContent = "Solving…";
  worker.postMessage(request);
  const result = await done;
  go.disabled = false;
  if (!result.ship) {
    status.textContent = shape
      ? "No ship: this silhouette cannot be filled with these tiles (or no attempt met the constraints). Try another seed or let the solver choose the silhouette."
      : "No ship met the constraints in the allowed attempts. Try another seed, lower the minimum cells, or add attempts.";
    return;
  }
  await show(result.ship, $<HTMLInputElement>("debug").checked);
  status.textContent = `Solved in ${(result.ms / 1000).toFixed(1)} s on attempt ${result.ship.attempt + 1}, ${result.ship.backtracks} backtracks.`;
});

async function show(ship: Ship, debug: boolean): Promise<void> {
  await drawShip(canvas, data, ship, base, debug);
  download.disabled = false;
  parts.replaceChildren(
    ...ship.placements.map((p) => {
      const t = data.tiles[p.tile]!;
      const li = document.createElement("li");
      li.textContent = `(${p.x},${p.y}) ${t.cw}×${t.ch} rot ${t.rot * 90}° ${t.name}`;
      return li;
    }),
  );
}

download.addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `ship-seed${num("seed")}.png`;
  a.click();
});

void init();
