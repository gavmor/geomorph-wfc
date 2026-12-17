import { describe, expect, it } from 'vitest';
import { capability, crewFor, floorsFor, meetsFloors, ROLES, summarize } from '../src/highguard';
import type { TileHg, TilesetData } from '../src/tileset';

function manifest(hg: TileHg) {
  const data = { tiles: [{ name: 'test', img: 0, rot: 0, cw: 1, ch: 1, hg }] } as TilesetData;
  return summarize(data, { placements: [{ tile: 0, x: 0, y: 0 }] }, ROLES[0]!);
}
const tile = (fuel: number, berths = 10): TileHg => ({ tons: 200, fuel, eng: 30, cargo: 60, berths, rooms: berths, uses: {}, exact: 1 });

describe('High Guard estimates', () => {
  it('prices and supports mixed room classes using shipyard rates', () => {
    const m = manifest({ ...tile(30, 15), rooms: 13, room_single: 1, room_double: 2, room_high: 9, room_luxury: 1 });
    expect(m.costs.find(c => c.item === 'Staterooms')?.mcr).toBeCloseTo(10.2);
    expect(m.monthly.find(c => c.item === 'Life support')?.kcr).toBe(32);
    expect(m.crew.find(c => c.kind === 'Steward')?.amount).toBe(1);
    expect(m.assumptions.join(' ')).not.toMatch(/classes are missing/i);
  });
  it('applies high/luxury steward and standard passenger thresholds', () => {
    const stewards = (berths: number, high: number) => crewFor(200, 1, 1, berths, high).crew.find(c => c.kind === 'Steward')?.amount ?? 0;
    expect(stewards(103, 0)).toBe(0);
    expect(stewards(104, 0)).toBe(1);
    expect(stewards(20, 10)).toBe(1);
    expect(stewards(21, 11)).toBe(2);
    // Upstream floors negative standard passenger capacity, reducing high stewards.
    expect(stewards(1, 1)).toBe(0);
  });
  it('keeps the class-agnostic berth floor conservative for high rooms', () => {
    const role = ROLES[0]!;
    const make = (n: number): TileHg => ({ ...tile(40, n), rooms: n, room_single: 0, room_double: 0, room_high: n, room_luxury: 0 });
    const floor = floorsFor(role).find(f => f.kind === 'berths')!;
    const threshold = Math.ceil((floor.c + floor.b * 200) / floor.a);
    expect(meetsFloors(role, [make(threshold - 1)])).toBe(false);
    expect(meetsFloors(role, [make(threshold)])).toBe(true);
    expect(manifest(make(threshold)).checks.find(c => c.label.includes('Berths'))?.ok).toBe(true);
  });
  it('reserves four weeks of fusion fuel in floors, checks and capability', () => {
    const m = manifest(tile(20));
    expect(m.checks.find(c => c.label.includes('fuel'))!.ok).toBe(false);
    expect(capability(200, 20, 30)?.jump).toBe(0);
    const floor = floorsFor(ROLES[0]!).find(f => f.kind === 'fuel')!;
    expect(floor.a * 20 - floor.b * 200).toBeLessThan(floor.c);
  });
  it('includes steward salaries and occupancy for large standard accommodation', () => {
    const c = crewFor(200, 1, 1, 110);
    expect(c.crew.find(x => x.kind === 'Steward')?.amount).toBe(1);
    expect(c.crewCount).toBe(c.crew.reduce((s, x) => s + x.amount, 0));
  });
  it('does not report invented revenue and identifies missing room classes', () => {
    const m = manifest(tile(30));
    expect(m.revenue).toBeNull();
    expect(m.net).toBeNull();
    expect(m.assumptions.join(' ')).toMatch(/class.*(unknown|not|missing)/i);
    expect(m.monthly.some(x => /fusion.*fuel/i.test(x.item))).toBe(true);
  });
  it('includes passenger life support when assuming full standard occupancy', () => {
    const m = manifest(tile(30));
    expect(m.monthly.find(x => x.item === 'Life support')?.kcr).toBe(20);
  });
});
