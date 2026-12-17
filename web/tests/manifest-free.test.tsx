// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { drawShip } from '../src/render';
import { solveShip } from '../src/solver';

vi.mock('../src/render', () => ({ drawShip: vi.fn(async () => {}) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('sends no role for a Free solve and warns when tile data is missing', async () => {
  vi.mocked(drawShip).mockResolvedValue();
  vi.mocked(solveShip).mockReset().mockResolvedValue({ width: 1, height: 1, cells: Int32Array.of(0), placements: [{ x: 0, y: 0, tile: 0 }] });
  const app = render(<App />);
  fireEvent.click(await app.findByText('Generate'));
  await waitFor(() => expect(solveShip).toHaveBeenCalled());
  expect(vi.mocked(solveShip).mock.calls[0]![2].role).toBeFalsy();
  const card = await app.findByRole('region', { name: /manifest/i });
  expect(card.textContent).toMatch(/Role: Free/);
  expect(card.textContent).toMatch(/1 decks uncounted/);
  expect(card.textContent).toMatch(/capability: unavailable/i);
  expect(card.textContent).not.toMatch(/\brevenue\b|\bnet\b/i);
});
