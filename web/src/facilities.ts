import type { TilesetData } from "./tileset";

/**
 * Things a player would want on their ship. Tile names list what each deck
 * contains ("Bridge & Crew Area (4 Station Bridge, Avionics, ...)"), so a
 * facility is a set of words to find in a name. Anything not listed here is
 * still on the tiles; this is the set worth asking for.
 */
export interface Facility {
  id: string;
  label: string;
  /** a tile matches when its name contains any of these (case-insensitive) */
  terms: string[];
}

export const FACILITIES: Facility[] = [
  { id: "bridge", label: "Bridge", terms: ["bridge"] },
  { id: "engineering", label: "Engineering", terms: ["engineering"] },
  { id: "cargo", label: "Cargo bay or hold", terms: ["cargo bay", "cargo hold"] },
  { id: "fuel", label: "Fuel deck or scoops", terms: ["fuel"] },
  { id: "staterooms", label: "Staterooms", terms: ["stateroom"] },
  { id: "medical", label: "Medical bay", terms: ["medical"] },
  { id: "lab", label: "Laboratory", terms: ["lab"] },
  { id: "gunnery", label: "Gunnery and weapons", terms: ["gunnery", "weapon"] },
  { id: "hangar", label: "Hangar or launch bay", terms: ["hangar", "launch"] },
  { id: "airraft", label: "Air/raft bay", terms: ["air-raft"] },
  { id: "airlock", label: "Airlock", terms: ["airlock"] },
  { id: "lounge", label: "Lounge", terms: ["lounge"] },
  { id: "galley", label: "Galley or mess", terms: ["galley", "mess"] },
  { id: "security", label: "Security, brig or armory", terms: ["security", "brig", "armory"] },
  { id: "repair", label: "Repair shop", terms: ["repair shop"] },
  { id: "office", label: "Office", terms: ["office"] },
  { id: "briefing", label: "Briefing room", terms: ["briefing"] },
  { id: "escape", label: "Escape pods", terms: ["escape pod"] },
  { id: "sensors", label: "Sensors", terms: ["sensor"] },
  { id: "arboretum", label: "Arboretum", terms: ["arboretum"] },
  { id: "berths", label: "Low berths", terms: ["low berth"] },
  { id: "observation", label: "Observation deck", terms: ["observation"] },
];

export function matches(name: string, terms: string[]): boolean {
  const n = name.toLowerCase();
  return terms.some((t) => n.includes(t));
}

/** "708 [100x100] (2) Bridge & Cargo Bay (8 Stations)" -> "Bridge & Cargo Bay (8 Stations)" */
export function displayName(name: string): string {
  return name
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\(\d\)/g, " ")
    .replace(/^\s*\(?\d[\d,]*\)?\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** How many distinct deck drawings (not rotations) offer each facility. Zero-count facilities are left out. */
export function facilityCounts(data: TilesetData): Map<string, number> {
  const images = new Map<number, string>();
  for (const t of data.tiles) images.set(t.img, t.name);
  const out = new Map<string, number>();
  for (const f of FACILITIES) {
    let n = 0;
    for (const name of images.values()) if (matches(name, f.terms)) n++;
    if (n > 0) out.set(f.id, n);
  }
  return out;
}
