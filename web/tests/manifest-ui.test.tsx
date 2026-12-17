// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { ROLES } from '../src/highguard';
import { drawShip } from '../src/render';
import { solveShip } from '../src/solver';

vi.mock('../src/render', () => ({ drawShip: vi.fn(async () => {}) }));
beforeEach(() => {
  vi.mocked(solveShip).mockReset().mockResolvedValue({ width: 1, height: 1, cells: Int32Array.of(0), placements: [{ x: 0, y: 0, tile: 0 }] });
  vi.mocked(drawShip).mockReset().mockResolvedValue();
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ tiles: [{ img: 1, name: 'Bridge', cw: 1, ch: 1, rot: 0, hg: { tons: 200, fuel: 40, eng: 30, cargo: 50, berths: 12, rooms: 6, exact: true, uses: { Cargo: 50 } } }] }) }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('defaults to free and keeps the solved role and estimates when controls change', async () => {
  const app = render(<App />);
  const generate = await app.findByText('Generate');
  const role = app.getByLabelText('Ship role') as HTMLSelectElement;
  expect(role.value).toBe('free');
  expect(Array.from(role.options).map((o) => o.value)).toEqual(['free', ...ROLES.map((r) => r.id)]);
  fireEvent.change(role, { target: { value: 'far-trader' } });
  fireEvent.click(generate);
  await waitFor(() => expect(vi.mocked(solveShip).mock.calls[0]?.[2].role).toEqual(ROLES[1]));
  const manifest = await app.findByRole('region', { name: /manifest/i });
  expect(manifest.textContent).toMatch(/Role: Far Trader/);
  expect(manifest.textContent).toMatch(/200.*dTons/i);
  expect(manifest.textContent).toMatch(/estimate/i);
  expect(manifest.textContent).not.toMatch(/\brevenue\b|\bnet\b/i);
  expect(manifest.textContent).toMatch(/estimated total ship cost/i);
  expect(manifest.textContent).toMatch(/estimated monthly expenses/i);
  for (const item of ['Mortgage', 'Maintenance', 'Crew salaries', 'Life support']) {
    expect(manifest.textContent).toContain(item);
  }
  fireEvent.change(role, { target: { value: 'scout' } });
  expect(manifest.textContent).toMatch(/Far Trader/);
  expect(manifest.textContent).not.toMatch(/Role Scout/);
});
