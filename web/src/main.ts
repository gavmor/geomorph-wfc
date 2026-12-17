import { FACILITIES, displayName, facilityCounts } from "./facilities";
import { drawBoard, drawShip } from "./render";
import { type Frame, type Ship } from "./ship";
import type { TilesetData } from "./tileset";
import type { Request, Response } from "./worker";

const base = import.meta.env.BASE_URL;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("controls");
const go = $<HTMLButtonElement>("go");
const stop = $<HTMLButtonElement>("stop");
const download = $<HTMLButtonElement>("download");
const status = $("status");
const announceBox = $("announce");
const errorBox = $("error");
const canvas = $<HTMLCanvasElement>("ship");
const parts = $("parts");
const result = $("result");
const fieldsets = Array.from(form.querySelectorAll("fieldset"));

// A collapsed disclosure must not prevent native validation from focusing a field.
form.addEventListener("invalid", () => {
  $<HTMLDetailsElement>("settings-options").open = true;
}, true);

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let data: TilesetData;
let worker: Worker;
let nextId = 1;
let handler: ((r: Response) => void) | undefined;

/** Screen readers hear milestones; the visible status line changes far too often to announce. */
function announce(message: string): void {
  announceBox.textContent = "";
  requestAnimationFrame(() => (announceBox.textContent = message));
}

function showError(message: string | null): void {
  errorBox.hidden = message === null;
  errorBox.textContent = message ?? "";
}

function startWorker(): Promise<void> {
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<Response>) => handler?.(e.data);
  worker.postMessage({ load: new URL(`${base}tileset.json`, document.baseURI).href });
  return new Promise<void>((resolve) => {
    handler = (r) => r.kind === "ready" && resolve();
  });
}

const num = (id: string): number => Number($<HTMLInputElement>(id).value);
const hullMode = (): "auto" | "rect" | "custom" =>
  (form.querySelector<HTMLInputElement>('input[name="hull"]:checked')!.value as "auto" | "rect" | "custom");

/* ---------- hull outline editor ---------- */

let mask: boolean[] = [];
let maskW = 0;
let maskH = 0;

const ovalMask = (w: number, h: number): boolean[] =>
  Array.from({ length: w * h }, (_, i) => {
    const x = i % w;
    const y = Math.floor(i / w);
    return (((x + 0.5) / w) * 2 - 1) ** 2 + (((y + 0.5) / h) * 2 - 1) ** 2 <= 1.05;
  });

function sizeInputs(): { w: number; h: number } {
  const clamp = (id: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(num(id)) || lo));
  return { w: clamp("width", 1, 12), h: clamp("height", 1, 8) };
}

function rebuildOutline(reset?: "oval" | "all" | "none"): void {
  const { w, h } = sizeInputs();
  const next: boolean[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) next.push(maskW === 0 ? true : x < maskW && y < maskH ? mask[y * maskW + x]! : true);
  mask = reset === "oval" || maskW === 0 ? ovalMask(w, h) : reset === "all" ? next.map(() => true) : reset === "none" ? next.map(() => false) : next;
  maskW = w;
  maskH = h;
  const box = $("outline");
  box.style.gridTemplateColumns = `repeat(${w}, minmax(1.75rem, 2.75rem))`;
  box.replaceChildren(
    ...mask.map((on, i) => {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = on;
      input.dataset.x = String(i % w);
      input.dataset.y = String(Math.floor(i / w));
      input.setAttribute("aria-label", `Row ${Math.floor(i / w) + 1}, column ${(i % w) + 1}`);
      input.addEventListener("change", () => (mask[i] = input.checked));
      return input;
    }),
  );
}

// Arrow keys move between outline cells, so a keyboard user need not tab through every one.
$("outline").addEventListener("keydown", (ev) => {
  const t = ev.target as HTMLInputElement;
  const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const d = step[ev.key];
  if (!d || t.dataset.x === undefined) return;
  const next = $("outline").querySelector<HTMLInputElement>(`[data-x="${Number(t.dataset.x) + d[0]}"][data-y="${Number(t.dataset.y) + d[1]}"]`);
  if (next) {
    ev.preventDefault();
    next.focus();
  }
});

function syncHullControls(): void {
  const mode = hullMode();
  $("outline-editor").hidden = mode !== "custom";
  $<HTMLInputElement>("minCells").disabled = mode !== "auto";
  if (mode === "custom") rebuildOutline();
}

/* ---------- "Must include" dropdown ---------- */

const defaultFacilities = new Set(["bridge", "engineering"]);

function buildFacilities(): void {
  const counts = facilityCounts(data);
  const list = $("facility-list");
  list.replaceChildren(
    ...FACILITIES.filter((f) => counts.has(f.id)).map((f) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = f.id;
      input.checked = defaultFacilities.has(f.id);
      const text = document.createElement("span");
      text.textContent = f.label;
      const count = document.createElement("span");
      count.className = "count";
      count.textContent = `${counts.get(f.id)} decks`;
      label.append(input, text, count);
      return label;
    }),
  );
  updateFacilitySummary();
}

const chosenFacilities = () =>
  FACILITIES.filter((f) => $("facility-list").querySelector<HTMLInputElement>(`input[value="${f.id}"]`)?.checked);

function updateFacilitySummary(): void {
  const chosen = chosenFacilities();
  $("facilities-summary").textContent = chosen.length ? `Must include: ${chosen.map((f) => f.label).join(", ")}` : "Must include: nothing chosen";
}

$("facility-list").addEventListener("change", updateFacilitySummary);
$("facilities-clear").addEventListener("click", () => {
  $("facility-list").querySelectorAll<HTMLInputElement>("input").forEach((i) => (i.checked = false));
  updateFacilitySummary();
});
const facilities = $<HTMLDetailsElement>("facilities");
document.addEventListener("click", (ev) => {
  if (facilities.open && !facilities.contains(ev.target as Node)) facilities.open = false;
});
facilities.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && facilities.open) {
    facilities.open = false;
    $("facilities-summary").focus();
  }
});

/* ---------- live view ---------- */

/**
 * Shows solver frames as they arrive. Frames pile up when drawing is slower than
 * solving, so plain steps are skipped to catch up; a frame that ends an attempt
 * (it carries a reason) is always shown and held for a moment so it can be read.
 */
class LiveView {
  private queue: Frame[] = [];
  private running: Promise<void> = Promise.resolve();
  private busy = false;
  private cancelled = false;
  constructor(private attempts: number, private debug: boolean) {}

  push(frame: Frame): void {
    if (this.cancelled) return;
    this.queue.push(frame);
    if (this.busy) return;
    this.busy = true;
    this.running = this.pump().finally(() => (this.busy = false));
  }

  cancel(): void {
    this.cancelled = true;
    this.queue = [];
  }

  /** Resolves when every queued frame has been shown. */
  drained(): Promise<void> {
    return this.running;
  }

  private async pump(): Promise<void> {
    while (this.queue.length && !this.cancelled) {
      let frame = this.queue.shift()!;
      while (this.queue.length > 25 && !frame.note) frame = this.queue.shift()!;
      await drawBoard(canvas, data, frame, base, this.debug);
      canvas.hidden = false;
      const decided = frame.cells.reduce((n, k) => n + (k >= 0 ? 1 : 0), 0);
      const prefix = `Attempt ${frame.attempt + 1} of ${this.attempts}`;
      status.textContent = frame.note
        ? `${prefix}: ${frame.note}`
        : frame.phase
          ? `${prefix}: ${frame.phase}`
          : `${prefix}, step ${frame.step}: ${decided} of ${frame.cells.length} cells decided`;
      if (frame.note && frame.note !== "accepted") announce(`${prefix} rejected: ${frame.note.replace(/^rejected: /, "")}`);
      const hold = frame.note ? (frame.note === "accepted" ? 500 : 1100) : 90;
      if (!reduceMotion) await new Promise((r) => setTimeout(r, hold));
    }
  }
}

/* ---------- generate ---------- */

function setBusy(busy: boolean): void {
  fieldsets.forEach((f) => (f.disabled = busy));
  go.disabled = busy;
  stop.hidden = !busy;
  result.setAttribute("aria-busy", String(busy));
  if (busy) stop.focus();
  else if (document.activeElement === document.body || document.activeElement === stop) go.focus();
}

form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  showError(null);
  const mode = hullMode();
  const { w, h } = sizeInputs();
  $<HTMLInputElement>("width").value = String(w);
  $<HTMLInputElement>("height").value = String(h);
  if (mode === "custom") {
    rebuildOutline();
    if (!mask.some(Boolean)) {
      showError("The outline is empty. Tick at least one cell, or choose another hull shape.");
      return;
    }
  }
  const id = nextId++;
  const debug = $<HTMLInputElement>("debug").checked;
  const request: Request = {
    id,
    live: $<HTMLInputElement>("live").checked,
    options: {
      width: w,
      height: h,
      mask: mode === "custom" ? mask.slice() : undefined,
      free: mode === "auto",
      seed: Math.round(num("seed")) || 0,
      minCells: Math.max(1, Math.round(num("minCells")) || 1),
      attempts: Math.min(200, Math.max(1, Math.round(num("attempts")) || 1)),
      require: chosenFacilities().map((f) => ({ label: f.label, terms: f.terms })),
    },
  };
  setBusy(true);
  download.disabled = true;
  const view = new LiveView(request.options.attempts ?? 20, debug);
  let stopRequested: () => void = () => {};
  const stopped = new Promise<null>((resolve) => (stopRequested = () => resolve(null)));
  const done = new Promise<Extract<Response, { kind: "done" }>>((resolve) => {
    handler = (r) => {
      if (r.id !== id) return;
      if (r.kind === "frame") view.push(r.frame);
      if (r.kind === "done") resolve(r);
    };
  });
  stop.onclick = stopRequested;
  status.textContent = "Solving…";
  announce("Solving started. This can take up to a minute.");
  worker.postMessage(request);

  const outcome = await Promise.race([done, stopped]);
  if (outcome === null) {
    view.cancel();
    worker.terminate(); // the solver cannot be interrupted from inside, so start a fresh one
    status.textContent = "Stopped.";
    announce("Stopped.");
    go.textContent = "Reloading tiles…";
    await startWorker();
    go.textContent = "Generate";
    setBusy(false);
    return;
  }
  await view.drained();
  setBusy(false);
  if (!outcome.ship) {
    const why =
      mode === "custom"
        ? "No ship: this outline cannot be filled with these tiles, or no attempt met your requirements. Try another seed, remove a required feature, or let the solver choose the shape."
        : "No ship met the requirements in the allowed attempts. Try another seed, remove a required feature, lower the minimum size or allow more attempts.";
    status.textContent = why;
    showError(why);
    return;
  }
  await show(outcome.ship, debug);
  const msg = `Solved in ${(outcome.ms / 1000).toFixed(1)} s on attempt ${outcome.ship.attempt + 1}, ${outcome.ship.backtracks} backtracks.`;
  status.textContent = msg;
  announce(`${msg} ${outcome.ship.placements.length} decks placed; the list follows the picture.`);
});

async function show(ship: Ship, debug: boolean): Promise<void> {
  await drawShip(canvas, data, ship, base, debug);
  canvas.hidden = false;
  $("parts-box").hidden = false;
  download.disabled = false;
  canvas.setAttribute(
    "aria-label",
    `Generated deck plan: ${ship.placements.length} decks on a ${ship.width} by ${ship.height} grid of 50-foot cells. The list of decks follows.`,
  );
  parts.replaceChildren(
    ...ship.placements.map((p) => {
      const t = data.tiles[p.tile]!;
      const li = document.createElement("li");
      li.textContent = `Row ${p.y + 1}, column ${p.x + 1}: ${displayName(t.name)} (${t.cw} by ${t.ch} cells${t.rot ? `, turned ${t.rot * 90}°` : ""})`;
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

$("randomize").addEventListener("click", () => {
  $<HTMLInputElement>("seed").value = String(Math.floor(Math.random() * 1_000_000));
});
form.querySelectorAll('input[name="hull"]').forEach((r) => r.addEventListener("change", syncHullControls));
for (const id of ["width", "height"]) {
  $(id).addEventListener("change", () => {
    if (hullMode() === "custom") rebuildOutline();
  });
}
$("outline-ellipse").addEventListener("click", () => rebuildOutline("oval"));
$("outline-fill").addEventListener("click", () => rebuildOutline("all"));
$("outline-clear").addEventListener("click", () => rebuildOutline("none"));

async function init(): Promise<void> {
  if (reduceMotion) $<HTMLInputElement>("live").checked = false;
  syncHullControls();
  try {
    const [loaded] = await Promise.all([fetch(`${base}tileset.json`).then((r) => r.json() as Promise<TilesetData>), startWorker()]);
    data = loaded;
  } catch (e) {
    const msg = "The tile data could not be loaded. Check your connection and reload the page.";
    status.textContent = msg;
    showError(msg);
    console.error(e);
    return;
  }
  buildFacilities();
  go.disabled = false;
  go.textContent = "Generate";
  status.textContent = "Ready. Choose options and press Generate.";
}

void init();
