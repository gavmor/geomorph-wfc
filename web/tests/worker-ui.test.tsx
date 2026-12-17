// @vitest-environment jsdom
import { fireEvent, render, waitFor, cleanup } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/App';

const renderer = vi.hoisted(() => ({ drawBoard: vi.fn(async () => {}), drawShip: vi.fn(async () => {}) }));
vi.mock('../src/render', () => renderer);

class TestWorker {
  static instances: TestWorker[] = [];
  onmessage!: (e: { data: any }) => void;
  onerror!: () => void;
  sent: any[] = [];
  terminated = false;
  constructor() { TestWorker.instances.push(this); }
  postMessage(message: any) { this.sent.push(message); if (message.load) queueMicrotask(() => this.onmessage({ data: { kind: 'ready', id: 0 } })); }
  terminate() { this.terminated = true; }
  emit(data: any) { this.onmessage({ data }); }
}

afterEach(cleanup);

it('ignores stale worker frames and reports a failed solve', async () => {
  vi.stubGlobal('Worker', TestWorker);
  const { findByText, getByText, container } = render(<App />);
  await findByText('Generate');
  fireEvent.click(getByText('Generate'));
  const w = TestWorker.instances.at(-1)!;
  const request = w.sent.at(-1);
  w.emit({ id: request.id + 99, kind: 'done', ship: null, ms: 1 });
  expect(container.querySelector('#result')?.getAttribute('aria-busy')).toBe('true');
  w.emit({ id: request.id, kind: 'done', ship: null, ms: 1 });
  await waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toMatch(/No ship met/));
  expect(container.querySelector<HTMLButtonElement>('#go')?.disabled).toBe(false);
});

it('reports frame rendering failures without waiting for the worker to finish', async () => {
  vi.stubGlobal('Worker', TestWorker);
  renderer.drawBoard.mockRejectedValueOnce(new Error('image failed'));
  const { findByText, getByText, container } = render(<App />);
  await findByText('Generate');
  fireEvent.click(getByText('Generate'));
  const worker = TestWorker.instances.at(-1)!;
  worker.emit({ id: worker.sent.at(-1).id, kind: 'frame', frame: { cells: [0], attempt: 0, step: 1 } });
  await waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toMatch(/renderer failed/i));
  expect(worker.terminated).toBe(true);
});

it('reports worker errors instead of leaving the interface busy', async () => {
  vi.stubGlobal('Worker', TestWorker);
  const { findByText, getByText, container } = render(<App />);
  await findByText('Generate');
  fireEvent.click(getByText('Generate'));
  const w = TestWorker.instances.at(-1)!;
  w.onerror();
  await waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toMatch(/solver or image renderer failed/i));
  expect(container.querySelector('#result')?.getAttribute('aria-busy')).toBe('false');
});
