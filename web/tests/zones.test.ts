import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ZONE_LOUD, ZONE_PERSONNEL, ZONE_UTILITY, type TilesetData } from "../src/tileset";
import { buildAdjacency } from "./oracle";

const path = new URL("../public/tileset.json", import.meta.url);

describe.skipIf(!existsSync(path))("acoustic zoning", () => {
  const data: TilesetData = JSON.parse(readFileSync(path, "utf8"));
  const adjacency = buildAdjacency(data);
  const zones = new Int8Array(data.chunks.length);
  data.chunks.forEach(([tile], k) => (zones[k] = tile >= 0 ? data.tiles[tile]!.zone ?? 0 : 0));
  const zoneOf = (name: string) => {
    const tile = data.tiles.find((t) =>
      t.name.replace(/^[\d,]+\s+\[[^\]]*\]\s+/, "").replace(/^\(\d+\)\s+/, "").startsWith(name),
    );
    expect(tile, name).toBeTruthy();
    return tile!.zone ?? 0;
  };

  it("tags rooms by title, not by secondary features", () => {
    expect(zoneOf("Bridge ")).toBe(ZONE_PERSONNEL);
    expect(zoneOf("Engineering ")).toBe(ZONE_LOUD);
    expect(zoneOf("Cargo Bay ")).toBe(ZONE_UTILITY);
    expect(zoneOf("Fuel Refinery ")).toBe(ZONE_LOUD | ZONE_UTILITY);
    expect(zoneOf("Cargo Bay & Launch ")).toBe(ZONE_LOUD | ZONE_UTILITY);
    expect(zoneOf("Bridge & Cargo Bay ")).toBe(ZONE_PERSONNEL | ZONE_UTILITY);
    expect(zoneOf("Engineering & Crew Quarters ")).toBe(ZONE_LOUD | ZONE_PERSONNEL);
    expect(zoneOf("Multipurpose (")).toBe(0);
  });

  it("never offers a loud tile against personnel or vice versa", () => {
    for (let k = 0; k < data.chunks.length; k++) {
      if (data.chunks[k]![0] < 0) continue;
      for (let d = 0; d < 4; d++) {
        if (data.sockets[k]![d]! < 0) continue;
        const za = zones[k]!;
        const bad = adjacency.allowed(d, k).some((m) => {
          const zb = zones[m]!;
          return (
            data.chunks[m]![0] >= 0 &&
            ((za & ZONE_LOUD && zb & ZONE_PERSONNEL) || (za & ZONE_PERSONNEL && zb & ZONE_LOUD))
          );
        });
        expect(bad).toBe(false);
      }
    }
  });
});
