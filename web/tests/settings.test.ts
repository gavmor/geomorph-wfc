// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { getByRole, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "../src/worker";

// Canvas and the worker boundary are replaced; the actual form and event handlers run.
vi.mock("../src/render", () => ({ drawBoard: vi.fn(), drawShip: vi.fn() }));
const requests: Request[] = [];
const tiles = { tiles: [
  { img: 0, name: "Bridge", cw: 1, ch: 1, rot: 0 },
  { img: 1, name: "Engineering", cw: 1, ch: 1, rot: 0 },
  { img: 2, name: "Cargo bay", cw: 1, ch: 1, rot: 0 },
] };

class FixtureWorker {
  onmessage?: (event: { data: unknown }) => void;
  postMessage(message: Request | { load: string }) {
    if ("load" in message) {
      queueMicrotask(() => this.onmessage?.({ data: { kind: "ready" } }));
      return;
    }
    requests.push(message);
    // Return a deterministic fixture whose displayed dimensions come from the request.
    queueMicrotask(() => this.onmessage?.({ data: {
      kind: "done", id: message.id, ms: 1,
      ship: { width: message.options.width, height: message.options.height, attempt: 0, backtracks: 0,
        placements: [{ tile: 0, x: 0, y: 0 }] },
    } }));
  }
  terminate() {}
}

beforeEach(async () => {
  vi.resetModules();
  requests.length = 0;
  document.documentElement.innerHTML = readFileSync("index.html", "utf8")
    .replace(/^<!doctype html>/i, "").replace(/<html[^>]*>|<\/html>/gi, "");
  vi.stubGlobal("Worker", FixtureWorker);
  vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => tiles })));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  await import("../src/main");
  await waitFor(() => expect(getByRole(document.body, "button", { name: "Generate" })).toHaveProperty("disabled", false));
  // Expose controls whether they are inline or in native disclosure panels.
  const user = userEvent.setup();
  for (const details of document.querySelectorAll("details")) {
    if (!details.open) await user.click(details.querySelector("summary")!);
  }
});

const control = (role: Parameters<typeof getByRole>[1], name: RegExp | string) => getByRole(document.body, role, { name });

describe("settings and generation", () => {
  it("preserves the default settings when generating", async () => {
    const user = userEvent.setup();
    expect((control("spinbutton", /width/i) as HTMLInputElement).value).toBe("7");
    expect((control("spinbutton", /height/i) as HTMLInputElement).value).toBe("4");
    expect((control("radio", /let the solver choose/i) as HTMLInputElement).checked).toBe(true);
    expect((control("checkbox", /show the solver working/i) as HTMLInputElement).checked).toBe(true);
    await user.click(control("button", "Generate"));
    await waitFor(() => expect(control("img", /generated deck plan/i)).toBeTruthy());
    expect(requests[0]).toMatchObject({ live: true, options: {
      width: 7, height: 4, free: true, seed: 21, minCells: 8, attempts: 20,
      require: [{ label: "Bridge" }, { label: "Engineering" }],
    } });
    expect(control("img", /7 by 4 grid/i)).toBeTruthy();
  });

  it("sends changed settings and updates the displayed result on regeneration", async () => {
    const user = userEvent.setup();
    await user.click(control("button", "Generate"));
    await waitFor(() => expect(control("img", /7 by 4 grid/i)).toBeTruthy());
    const width = control("spinbutton", /width/i);
    await user.clear(width);
    await user.type(width, "5");
    const seed = control("spinbutton", /^seed$/i);
    await user.clear(seed);
    await user.type(seed, "42");
    await user.click(control("checkbox", /show the solver working/i));
    await user.click(control("radio", /fill the whole rectangle/i));
    await user.click(control("button", "Generate"));
    await waitFor(() => expect(control("img", /5 by 4 grid/i)).toBeTruthy());
    expect(requests[1]).toMatchObject({ live: false, options: { width: 5, height: 4, seed: 42, free: false } });
    expect(control("heading", "Decks used")).toBeTruthy();
  });

  it("supports named outline cells and arrow-key navigation", async () => {
    const user = userEvent.setup();
    await user.click(control("radio", /draw an outline/i));
    const group = control("group", /hull outline/i);
    const first = within(group).getByRole("checkbox", { name: "Row 1, column 1" });
    const second = within(group).getByRole("checkbox", { name: "Row 1, column 2" });
    first.focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(second);
    const wasChecked = (second as HTMLInputElement).checked;
    await user.keyboard(" ");
    expect((second as HTMLInputElement).checked).toBe(!wasChecked);
    await user.click(control("button", "Generate"));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.options.mask?.[1]).toBe(!wasChecked);
    expect(requests[0]!.options.free).toBe(false);
  });
});
