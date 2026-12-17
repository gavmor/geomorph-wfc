import { generate, type Frame, type Ship, type ShipOptions } from "./ship";
import { Tileset, type TilesetData } from "./tileset";

export type Request = { id: number; live: boolean; options: Omit<ShipOptions, "onAttempt" | "onFrame"> };
export type Response =
  | { id: number; kind: "ready" }
  | { id: number; kind: "frame"; frame: Frame }
  | { id: number; kind: "done"; ship: Ship | null; ms: number };

let tileset: Tileset | undefined;

self.onmessage = async (e: MessageEvent<{ load: string } | Request>) => {
  if ("load" in e.data) {
    const data: TilesetData = await (await fetch(e.data.load)).json();
    tileset = new Tileset(data);
    self.postMessage({ id: 0, kind: "ready" } satisfies Response);
    return;
  }
  const { id, live, options } = e.data;
  const t0 = performance.now();
  const ship = generate(tileset!, {
    ...options,
    onFrame: live ? (frame) => self.postMessage({ id, kind: "frame", frame } satisfies Response) : undefined,
  });
  self.postMessage({ id, kind: "done", ship, ms: performance.now() - t0 } satisfies Response);
};
