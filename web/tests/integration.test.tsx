// @vitest-environment jsdom
import { render, fireEvent, waitFor } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';

const draw = vi.hoisted(() => ({ board: vi.fn(async () => {}), ship: vi.fn(async () => {}) }));
vi.mock('../src/render', () => ({ drawBoard: draw.board, drawShip: draw.ship }));
afterEach(() => vi.restoreAllMocks());

it('edits settings, forwards frames, stops, reloads and downloads a result', async () => {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    messages: any[] = []; terminated = false; onmessage!: (event: {data: any}) => void;
    constructor() { this.messages = []; workers.push(this); }
    postMessage(message: any) {
      this.messages.push(message);
      if (message.load) queueMicrotask(() => this.onmessage({ data: { kind: 'ready', id: 0 } }));
    }
    terminate() { this.terminated = true; }
    emit(data: any) { this.onmessage({ data }); }
  }
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  const { container, getByText, getByLabelText, findByText } = render(<App />);
  const el = (selector: string) => container.querySelector<HTMLElement>(selector)!;
  await findByText('Generate');
  expect((el('#live') as HTMLInputElement).checked).toBe(false);
  expect(el('#width').getAttribute('aria-describedby')).toBe('width-description');
  fireEvent.click(container.querySelector('#display-settings > summary')!);
  fireEvent.click(el('#live'));
  fireEvent.click(container.querySelector('#feature-settings > summary')!);
  fireEvent.click(el('.mantine-MultiSelect-inputField'));
  await waitFor(() => expect(el('.mantine-MultiSelect-inputField').getAttribute('aria-expanded')).toBe('true'));
  fireEvent.click(await findByText('Medical bay (1 decks)'));
  fireEvent.keyDown(el('.mantine-MultiSelect-inputField'), { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(el('.mantine-MultiSelect-inputField').getAttribute('aria-expanded')).toBe('false'));
  fireEvent.click(el('#search-settings > summary'));
  fireEvent.input(el('#seed'), { target: { value: '123' } });
  fireEvent.click(el('#hull-settings > summary'));
  fireEvent.click(getByLabelText('Draw an outline'));
  const firstCell = getByLabelText('Row 1, column 1');
  firstCell.focus();
  fireEvent.keyDown(firstCell, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(getByLabelText('Row 1, column 2'));
  fireEvent.input(el('#width'), { target: { value: '8' } });
  expect(getByLabelText('Row 1, column 8')).toBeTruthy();
  fireEvent.click(getByText('Clear'));
  fireEvent.click(getByText('Generate'));
  expect(el('#error').textContent).toMatch(/outline is empty/i);
  fireEvent.click(getByText('All cells'));
  fireEvent.click(getByText('Generate'));
  const request = workers[0]!.messages.at(-1);
  expect(request.options.seed).toBe(123);
  expect(request.options.mask).toHaveLength(32);
  expect(request.options.require.map((r: {label: string}) => r.label)).toContain('Medical bay');
  expect(request.live).toBe(true);
  workers[0]!.emit({ id: request.id, kind: 'frame', frame: { cells: [0], attempt: 0, step: 1 } });
  await waitFor(() => expect(draw.board).toHaveBeenCalled());
  fireEvent.click(getByText('Stop'));
  await waitFor(() => expect(workers[0]!.terminated).toBe(true));
  await waitFor(() => expect((el('#go') as HTMLButtonElement).disabled).toBe(false));
  expect(el('#status').textContent).toBe('Stopped.');
  fireEvent.click(getByText('Generate'));
  const second = workers[1]!.messages.at(-1);
  workers[1]!.emit({ id: second.id, kind: 'done', ms: 500, ship: {
    width: 1, height: 1, attempt: 0, backtracks: 0,
    placements: [{ x: 0, y: 0, tile: 0 }],
  } });
  await waitFor(() => expect(el('#parts').textContent).toContain('Bridge'));
  expect(el('#ship').getAttribute('aria-label')).toMatch(/1 decks/);
  expect((el('#download') as HTMLButtonElement).disabled).toBe(false);
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA');
  fireEvent.click(el('#download'));
  expect(download).toHaveBeenCalled();
});
