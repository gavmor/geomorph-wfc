// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { useRef } from "preact/hooks";
import { useGenerator } from "../src/useGenerator";
import type { Response } from "../src/worker";

vi.mock("../src/render", () => ({ drawBoard: vi.fn().mockResolvedValue(undefined) }));
import { drawBoard } from "../src/render";

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage?: (e: MessageEvent<Response>) => void;
  onerror?: () => void;
  sent: unknown[] = [];
  terminate = vi.fn();
  constructor() { FakeWorker.instances.push(this); }
  postMessage(value: unknown) { this.sent.push(value); }
  emit(data: Response) { this.onmessage?.({ data } as MessageEvent<Response>); }
}
let api: ReturnType<typeof useGenerator>;
let root: HTMLDivElement;
function Harness() {
  const canvas = useRef<HTMLCanvasElement>(null);
  api = useGenerator(canvas);
  return h("canvas", { ref: canvas });
}
const tick = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const options = { width: 2, height: 1, seed: 9, attempts: 1, free: true };
const frame = { attempt: 0, step: 1, width: 2, height: 1, cells: new Int32Array([-1, 0]), remaining: new Uint16Array([2, 1]) };

beforeEach(async () => {
  FakeWorker.instances = [];
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ tiles: [], chunks: [] }) }));
  root = document.createElement("div"); document.body.append(root);
  await act(async () => { render(h(Harness, {}), root); });
  await tick();
});
afterEach(() => { act(() => render(null, root)); root.remove(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("passes settings to the worker, renders live frames, and completes", async () => {
  expect(api.ready).toBe(true);
  act(() => api.start(options, true, false));
  const w = FakeWorker.instances[0]!;
  act(() => w.emit({ id: 0, kind: "ready" }));
  expect(w.sent[1]).toEqual({ id: 1, live: true, options });
  await act(async () => { w.emit({ id: 1, kind: "frame", frame }); await Promise.resolve(); });
  expect(drawBoard).toHaveBeenCalled();
  expect(api.hasFrame).toBe(true);
  expect(api.status).toContain("step 1");
  await act(async () => { w.emit({ id: 1, kind: "done", ship: null, ms: 50 }); await new Promise((r) => setTimeout(r, 110)); });
  expect(api.busy).toBe(false);
  expect(api.error).toContain("No ship");
  expect(w.terminate).toHaveBeenCalledOnce();
});

it("terminates and ignores stale work on rerun and unmount", async () => {
  act(() => api.start(options, true, false));
  const first = FakeWorker.instances[0]!;
  act(() => api.start({ ...options, seed: 10 }, true, false));
  expect(first.terminate).toHaveBeenCalledOnce();
  act(() => first.emit({ id: 1, kind: "frame", frame }));
  expect(drawBoard).not.toHaveBeenCalled();
  const second = FakeWorker.instances[1]!;
  act(() => render(null, root));
  expect(second.terminate).toHaveBeenCalledOnce();
});
