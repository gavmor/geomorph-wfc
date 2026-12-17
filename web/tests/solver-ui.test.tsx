// @vitest-environment jsdom
import { fireEvent, render, waitFor, cleanup } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { drawShip } from '../src/render';
import { solveShip, stopSolver } from '../src/solver';

vi.mock('../src/render', () => ({ drawShip: vi.fn(async () => {}) }));

const ship = { width: 1, height: 1, cells: Int32Array.of(0), placements: [{ x: 0, y: 0, tile: 0 }] };

beforeEach(() => {
  vi.mocked(solveShip).mockReset();
  vi.mocked(stopSolver).mockReset().mockResolvedValue();
  vi.mocked(drawShip).mockReset().mockResolvedValue();
});
afterEach(cleanup);

/** Renders the app, waits for it to be ready and presses Generate. */
async function generate() {
  const view = render(<App />);
  await view.findByText('Generate');
  fireEvent.click(view.getByText('Generate'));
  const q = (selector: string) => view.container.querySelector<HTMLElement>(selector);
  return { ...view, q, alert: () => q('[role=alert]')?.textContent, busy: () => q('#result')?.getAttribute('aria-busy') };
}

it('shows a loading state, then the finished ship and its deck list', async () => {
  let finish!: (s: typeof ship) => void;
  vi.mocked(solveShip).mockReturnValue(new Promise((resolve) => { finish = resolve as never; }));
  const app = await generate();
  await waitFor(() => expect(app.q('#status')?.textContent).toMatch(/Solving/));
  expect(app.busy()).toBe('true');
  expect((app.q('#go') as HTMLButtonElement).disabled).toBe(true);
  expect(app.q('#ship')?.hidden).toBe(true);
  finish(ship);
  await waitFor(() => expect(app.q('#parts')?.textContent).toContain('Bridge'));
  expect(app.q('#status')?.textContent).toMatch(/^Solved in \d/);
  expect(app.busy()).toBe('false');
  expect(drawShip).toHaveBeenCalledTimes(1);
});

it('says so when no ship meets the settings', async () => {
  vi.mocked(solveShip).mockResolvedValue(null);
  const app = await generate();
  await waitFor(() => expect(app.alert()).toMatch(/No ship meets/));
  expect((app.q('#go') as HTMLButtonElement).disabled).toBe(false);
});

it('reports a solver failure instead of leaving the interface busy', async () => {
  vi.mocked(solveShip).mockRejectedValue(new Error('wasm failed'));
  const app = await generate();
  await waitFor(() => expect(app.alert()).toMatch(/solver or image renderer failed/i));
  expect(app.busy()).toBe('false');
});

it('reports a rendering failure', async () => {
  vi.mocked(solveShip).mockResolvedValue(ship);
  vi.mocked(drawShip).mockRejectedValue(new Error('image failed'));
  const app = await generate();
  await waitFor(() => expect(app.alert()).toMatch(/solver or image renderer failed/i));
});

it('stops a running solve and brings the solver back', async () => {
  let abort!: (e: Error) => void;
  vi.mocked(solveShip).mockReturnValue(new Promise((_, reject) => { abort = reject; }));
  vi.mocked(stopSolver).mockImplementation(async () => { abort(new Error('Aborted by restart().')); });
  const app = await generate();
  await waitFor(() => expect(app.busy()).toBe('true'));
  fireEvent.click(app.getByText('Stop'));
  await waitFor(() => expect(app.q('#status')?.textContent).toBe('Stopped.'));
  expect(stopSolver).toHaveBeenCalledTimes(1);
  await waitFor(() => expect((app.q('#go') as HTMLButtonElement).disabled).toBe(false));
  expect(app.alert()).toBeUndefined();
});
