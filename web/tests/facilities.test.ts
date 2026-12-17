import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FACILITIES, displayName, facilityCounts, matches } from "../src/facilities";
import type { TilesetData } from "../src/tileset";

describe("displayName", () => {
  it("drops catalogue numbers, size tags and variant markers", () => {
    expect(displayName("708 [100x100] (2) Bridge & Cargo Bay (8 Stations, Empty Cargo Holds, Briefing)")).toBe(
      "Bridge & Cargo Bay (8 Stations, Empty Cargo Holds, Briefing)",
    );
    expect(displayName("502 [50x50] [Mirror] Fuel Deck (Intake Scoop)")).toBe("Fuel Deck (Intake Scoop)");
    expect(displayName("153,739 [100x100] Starship Hangar Hunter")).toBe("Starship Hangar Hunter");
    expect(displayName("(1) [100x100] Fighter Hangar (6x Rampart Fighters)")).toBe("Fighter Hangar (6x Rampart Fighters)");
  });
});

describe("matches", () => {
  it("is case-insensitive and any-of", () => {
    expect(matches("Cargo Hold - Empty", ["cargo bay", "cargo hold"])).toBe(true);
    expect(matches("Lounge", ["engineering"])).toBe(false);
  });
});

const path = new URL("../public/tileset.json", import.meta.url);
describe.skipIf(!existsSync(path))("facility counts on the real tileset", () => {
  const data: TilesetData = JSON.parse(readFileSync(path, "utf8"));
  const counts = facilityCounts(data);
  it("offers only facilities that exist, with sane counts", () => {
    for (const [id, n] of counts) {
      expect(FACILITIES.some((f) => f.id === id)).toBe(true);
      expect(n).toBeGreaterThan(0);
    }
    expect(counts.get("bridge")).toBeGreaterThanOrEqual(10);
    expect(counts.get("engineering")).toBeGreaterThanOrEqual(10);
  });
  it("lists every facility we ask the user about", () => {
    const missing = FACILITIES.filter((f) => !counts.has(f.id)).map((f) => f.id);
    expect(missing).toEqual([]);
  });
});
