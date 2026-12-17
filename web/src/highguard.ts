/**
 * Mongoose Traveller 2e High Guard (2022) numbers for a placed ship.
 *
 * `floorsFor(role)` generates conservative integer floors for `ship.lp`;
 * `summarize()` computes the manifest card. Their agreement requires independent tests.
 *
 * Definitions follow geomorph-shipyard (GPLv3, https://gitlab.com/IvanSanchez/geomorph-shipyard),
 * src/lib/calculator/rulesets, where the formulas are cited below:
 *
 *  hull tonnage  sum over placed tiles of the tile's dTons (its usage breakdown), the same total
 *                the shipyard's geomorph builder shows (`totalDTons`)
 *  jump fuel     10 % of hull per parsec: jumpFuelPotential = fuel * 10 / hull           (ruleset.js)
 *  jump drive    max(0.025 * J * hull + 5, 10) dTons, cost 1.5 MCr/dTon, power 0.1*J*hull (highguard2016/drives.js)
 *  M-drive       max(0.5, G) * hull * 0.01 dTons, cost 2 MCr/dTon, power 0.1*G*hull       (highguard2022/drives.js)
 *  basic systems 0.2 power per hull dTon                                                  (highguard2016/hulls.js)
 *  power plant   TL12 fusion: 15 power and 1 MCr per dTon                                 (highguard2016/power.js)
 *  hull cost     0.05 MCr per dTon (gravity hull, standard configuration)                 (core/hulls.js)
 *  bridge cost   ceil(hull / 100) * 0.5 MCr, standard bridge                              (highguard2022/bridge.js)
 *  stateroom     4 dTons, 0.5 MCr, 1 KCr/month life support                              (core/accommodations.js)
 *  crew          crewCalculation.js, civilian
 *  maintenance   ship cost / 12 KCr per month (0.1 % of price a year)                     (MonthlyCostsTable.svelte)
 *
 * Engineering tonnage on a tile is one lump covering drives and power plant, so the engineering
 * check compares it with the drives plus the plant needed for the target Jump and thrust.
 *
 * Not modelled: computer, sensors, weapons, their power and cost,
 * and anything the tile data does not state.
 */
import type { Ship } from "./ship";
import type { TileHg, TilesetData } from "./tileset";

export type RoleId = "free-trader" | "far-trader" | "liner" | "scout";

export interface Role {
  id: RoleId;
  label: string;
  /** target Jump rating and thrust (G) */
  jump: number;
  thrust: number;
  /** minimum cargo as a percentage of hull tonnage */
  cargoPct: number;
  /** passengers the berths must hold on top of the crew */
  passengers: number;
}

/** Hull tonnage below which the linear drive formulas under-count (the jump drive has a 10 dTon minimum). */
export const MIN_HULL = 200;

/** Role parameters are design choices of this project, not Traveller rules. */
export const ROLES: Role[] = [
  { id: "free-trader", label: "Free Trader (J-1, M-1)", jump: 1, thrust: 1, cargoPct: 25, passengers: 4 },
  { id: "far-trader", label: "Far Trader (J-2, M-1)", jump: 2, thrust: 1, cargoPct: 15, passengers: 4 },
  { id: "liner", label: "Liner (J-2, M-1)", jump: 2, thrust: 1, cargoPct: 0, passengers: 20 },
  { id: "scout", label: "Scout (J-2, M-2)", jump: 2, thrust: 2, cargoPct: 0, passengers: 0 },
];

const up = (x: number) => Math.ceil(x - 1e-9);

/** Weights stay small on purpose: clasp sums them across every candidate placement in 32 bits. */
export type FloorKind = "fuel" | "eng" | "cargo" | "berths" | "zero";

/** sum over placed tiles of (a * attr - b * tons) must be at least c; all integers. */
export interface Floor {
  kind: FloorKind;
  a: number;
  b: number;
  c: number;
}

/**
 * Integer floors for `ship.lp`. Every ratio of the form "need >= f(hull)" is rearranged so each
 * placed tile adds one signed integer (a*attr - b*tons) to a single sum, which keeps the solver linear.
 */
export function floorsFor(role: Role): Floor[] {
  const { jump: J, thrust: G } = role;
  const floors: Floor[] = [
    // hull at least MIN_HULL: sum(tons) >= MIN_HULL  (a = 0, b = -1)
    { kind: "zero", a: 0, b: -1, c: MIN_HULL },
    // Round the required fuel fraction upward at 1% resolution to keep solver weights small.
    { kind: "fuel", a: 100, b: up(10 * J + (2 + G + J) / 15), c: 0 },
    // engineering >= jump drive + M-drive + power plant, scaled by 200:
    //   E >= 5 + H (0.025 J + 0.01 G + (0.2 + 0.1 G + 0.1 J) / 15)
    // The tonnage coefficient is rounded up, so the floor is never looser than the formula.
    { kind: "eng", a: 200, b: up(200 * (0.025 * J + 0.01 * G + (0.2 + 0.1 * G + 0.1 * J) / 15)), c: J > 0 ? 1000 : 0 },
    // berths >= passengers + crew. Reserve 10% of all berths plus one for high/luxury
    // stewards, in addition to 1% for standard stewards (a conservative class-agnostic bound).
    // Crew is bounded above (ceilings rounded up, six spare):
    //   6 + D/35 + 2 H/1000 with D = (5 + 0.025 J H) + 0.01 G H (the shipyard counts only drive tonnage for engineers);
    // scaled by 1000, tonnage coefficient rounded up.
    { kind: "berths", a: 890, b: up(1000 * ((0.025 * J + 0.01 * G) / 35 + 0.002)), c: 1000 * (role.passengers + 8) + (J > 0 ? up(5000 / 35) : 0) },
  ];
  if (role.cargoPct > 0) floors.push({ kind: "cargo", a: 100, b: role.cargoPct, c: 0 });
  return floors;
}

const attrOf = (kind: FloorKind, hg: TileHg): number => (kind === "zero" ? 0 : hg[kind]);

/** Do these tiles satisfy every floor? Same arithmetic as ship.lp. */
export function meetsFloors(role: Role, tiles: TileHg[]): boolean {
  return floorsFor(role).every((f) => tiles.reduce((s, t) => s + f.a * attrOf(f.kind, t) - f.b * t.tons, 0) >= f.c);
}

// ---------------------------------------------------------------------------------------------
// The manifest card

export interface Crew {
  kind: string;
  amount: number;
  /** KCr per month, salary excluded life support */
  salary: number;
}

export interface Check {
  label: string;
  have: number;
  need: number;
  unit: string;
  ok: boolean;
}

export interface Manifest {
  hull: number;
  decks: number;
  /** decks whose tonnage is not in the shipyard data, and are therefore not counted */
  unknownDecks: number;
  /** decks whose data matched by catalogue number only */
  approximateDecks: number;
  fuel: number;
  engineering: number;
  cargo: number;
  berths: number;
  rooms: number;
  /** dTons by use, largest first */
  uses: [string, number][];
  /** jump fuel potential: how many parsecs the fuel alone supports */
  fuelPotential: number;
  /** the highest Jump the fuel and engineering support together with at least M-1, and the most thrust there */
  capability: { jump: number; thrust: number } | null;
  /** J and G the costs and crew below assume: the role's, else the capability found */
  design: { jump: number; thrust: number };
  checks: Check[];
  crew: Crew[];
  crewCount: number;
  passengers: number;
  /** MCr */
  costs: { item: string; mcr: number }[];
  shipCost: number;
  /** KCr per month */
  monthly: { item: string; kcr: number }[];
  expenses: number;
  revenue: number | null;
  net: number | null;
  assumptions: string[];
}

const power = (H: number, J: number, G: number) => 0.2 * H + 0.1 * G * H + 0.1 * J * H;
export const jumpDriveTons = (H: number, J: number) => (J > 0 ? Math.max(0.025 * J * H + 5, 10) : 0);
export const mDriveTons = (H: number, G: number) => (G > 0 ? Math.max(0.5, G) * H * 0.01 : 0);
export const plantTons = (H: number, J: number, G: number) => power(H, J, G) / 15;
/** Four reactor-weeks, as in the shipyard's fusion fuel calculation. */
export const plantFuel = (H: number, J: number, G: number) => plantTons(H, J, G) * 0.1;
/** Engineering dTons needed for a Jump J / thrust G ship of hull H: drives plus power plant. */
export const engineeringRequired = (H: number, J: number, G: number) =>
  jumpDriveTons(H, J) + mDriveTons(H, G) + plantTons(H, J, G);

/** The highest Jump (with thrust at least 1) that fuel and engineering both support, and the most thrust there. */
export function capability(H: number, fuel: number, engineering: number): { jump: number; thrust: number } | null {
  if (H <= 0) return null;
  const fuelJump = Math.floor((10 * fuel) / H + 1e-9);
  for (let J = Math.min(fuelJump, 6); J >= 0; J--) {
    let best = -1;
    for (let G = 0; G <= 6; G++) if (engineeringRequired(H, J, G) <= engineering + 1e-9 && 0.1 * J * H + plantFuel(H, J, G) <= fuel + 1e-9) best = G;
    if (best >= 1 || (J === 0 && best >= 0)) return { jump: J, thrust: best };
  }
  return null;
}

/**
 * Crew as geomorph-shipyard's crewCalculation.js (civilian) computes it. Its engineer count uses only
 * drive tonnage, because its category test spells "Power plant" differently from the system's own
 * category; this reproduces that on purpose so the two tools agree.
 */
export function crewFor(H: number, J: number, G: number, berths: number, highLuxury = 0): { crew: Crew[]; crewCount: number } {
  const crew: Crew[] = [{ kind: "Pilot", amount: 1, salary: 6 }];
  if (J > 0) crew.push({ kind: "Astrogator", amount: 1, salary: 5 });
  const driveTons = jumpDriveTons(H, J) + mDriveTons(H, G);
  crew.push({ kind: "Engineer", amount: Math.ceil(driveTons / 35), salary: 5 });
  crew.push({ kind: "Maintenance", amount: Math.ceil(H / 1000), salary: 1 });
  if (berths > 120) crew.push({ kind: "Medic", amount: Math.floor(berths / 120), salary: 4 });
  if (H >= 2000) crew.push({ kind: "Administrator", amount: Math.floor(H / 2000), salary: 1.5 });
  let crewCount = crew.reduce((s, c) => s + c.amount, 0);
  const officers = Math.floor(crewCount / 20);
  if (officers) crew.push({ kind: "Officer", amount: officers, salary: 1.5 });
  crewCount += officers;
  // Upstream allocates crew to standard rooms and takes the floor even when paxRoom is negative.
  const highStewards = Math.ceil(highLuxury / 10);
  const stewards = Math.max(0, highStewards + Math.floor((berths - highLuxury - crewCount - highStewards) / 100));
  if (stewards) crew.push({ kind: "Steward", amount: stewards, salary: 2 });
  crewCount += stewards;
  return { crew: crew.filter((c) => c.amount > 0), crewCount };
}

export function summarize(data: TilesetData, ship: Pick<Ship, "placements">, role: Role | null): Manifest {
  let hull = 0, fuel = 0, engineering = 0, cargo = 0, berths = 0, rooms = 0, unknown = 0, approximate = 0;
  let highLuxury = 0, roomCost = 0, roomLifeSupport = 0, missingClasses = 0;
  const uses = new Map<string, number>();
  for (const p of ship.placements) {
    const hg = data.tiles[p.tile]?.hg;
    if (!hg) { unknown++; continue; }
    hull += hg.tons; fuel += hg.fuel; engineering += hg.eng; cargo += hg.cargo; berths += hg.berths; rooms += hg.rooms;
    const { room_single: single, room_double: double, room_high: high, room_luxury: luxury } = hg;
    if (single === undefined || double === undefined || high === undefined || luxury === undefined) {
      missingClasses++;
      roomCost += 0.5 * hg.rooms;
      roomLifeSupport += hg.rooms;
    } else {
      highLuxury += high + luxury;
      roomCost += 0.5 * (single + double) + 0.8 * high + 1.5 * luxury;
      roomLifeSupport += single + double + high + 5 * luxury;
    }
    if (!hg.exact) approximate++;
    for (const [k, v] of Object.entries(hg.uses)) uses.set(k, (uses.get(k) ?? 0) + v);
  }
  const cap = hull > 0 ? capability(hull, fuel, engineering) : null;
  const design = role ? { jump: role.jump, thrust: role.thrust } : cap ?? { jump: 0, thrust: 0 };
  const { jump: J, thrust: G } = design;
  const { crew, crewCount } = crewFor(hull, J, G, berths, highLuxury);
  const passengers = Math.max(0, berths - crewCount);

  const checks: Check[] = [];
  if (role) {
    checks.push({ label: "Hull tonnage", have: hull, need: MIN_HULL, unit: "dTons", ok: hull >= MIN_HULL });
    const fuelNeed = 0.1 * J * hull + plantFuel(hull, J, G);
    checks.push({ label: `Jump and four-week fusion fuel for J-${J}`, have: fuel, need: fuelNeed, unit: "dTons", ok: fuel + 1e-9 >= fuelNeed });
    const need = engineeringRequired(hull, J, G);
    checks.push({ label: `Engineering for J-${J} / M-${G}`, have: engineering, need, unit: "dTons", ok: engineering >= need });
    if (role.cargoPct > 0) checks.push({ label: `Cargo, ${role.cargoPct}% of hull`, have: cargo, need: (role.cargoPct * hull) / 100, unit: "dTons", ok: 100 * cargo >= role.cargoPct * hull });
    checks.push({ label: "Berths for crew and passengers", have: berths, need: crewCount + role.passengers, unit: "berths", ok: berths >= crewCount + role.passengers });
  }

  const jTons = jumpDriveTons(hull, J), mTons = mDriveTons(hull, G), pTons = plantTons(hull, J, G);
  const costs = [
    { item: "Hull (0.05 MCr/dTon)", mcr: 0.05 * hull },
    { item: "Jump drive", mcr: 1.5 * jTons },
    { item: "Manoeuvre drive", mcr: 2 * mTons },
    { item: "Fusion power plant (TL12)", mcr: 1 * pTons },
    { item: "Bridge", mcr: Math.ceil(hull / 100) * 0.5 },
    { item: "Staterooms", mcr: roomCost },
  ].filter((c) => c.mcr > 0);
  const shipCost = costs.reduce((s, c) => s + c.mcr, 0);

  const salaries = crew.reduce((s, c) => s + c.salary * c.amount, 0);
  const lifeSupport = Math.max(crewCount, berths) + roomLifeSupport; // full occupancy plus stateroom systems
  const monthly = [
    { item: "Mortgage (1/240 of price)", kcr: (shipCost * 1000) / 240 },
    { item: "Maintenance (0.1 % a year)", kcr: shipCost / 12 },
    { item: "Crew salaries", kcr: salaries },
    { item: "Life support", kcr: lifeSupport },
    { item: "Fusion plant fuel (four weeks)", kcr: plantFuel(hull, J, G) * 0.5 },
  ];
  const expenses = monthly.reduce((s, m) => s + m.kcr, 0);
  const revenue = null;

  return {
    hull, decks: ship.placements.length, unknownDecks: unknown, approximateDecks: approximate,
    fuel, engineering, cargo, berths, rooms,
    uses: [...uses].sort((a, b) => b[1] - a[1]),
    fuelPotential: hull > 0 ? (10 * Math.max(0, fuel - plantFuel(hull, J, G))) / hull : 0,
    capability: cap, design, checks, crew, crewCount, passengers,
    costs, shipCost, monthly, expenses, revenue, net: revenue === null ? null : revenue - expenses,
    assumptions: [
      `Hull tonnage is the sum of the decks' dTons, as in geomorph-shipyard.`,
      role ? `Role ${role.label}: cargo and passenger minimums are this project's choices, not rules.` : `No role: capability is the best Jump/thrust the fuel and engineering allow.`,
      missingClasses ? `Room classes are missing on ${missingClasses} deck(s): those rooms are treated as standard; their high/luxury stewards, costs and life support cannot be determined.` : `Room costs and system life support use exported room classes; berths are assumed occupied. Crew is allocated to standard berths first.`,
      `Crew estimates include pilot, astrogator, engineers, maintenance, administrators, officers, occupancy-based medics and accommodation-based stewards. Additional gunners, docking and other specialty staff are not estimated; their berths and salaries are not included.`,
      `Costs omit computer, sensors and weapons. Fusion fuel assumes four weeks at 0.5 KCr per dTon, as in the shipyard.`,
      `Revenue and net are unavailable: freight and passage rates, load and operating schedule are not provided; unverified placeholders are not used.`,
      `Jump fuel purchases, port fees and berthing costs are omitted.`,
    ],
  };
}
