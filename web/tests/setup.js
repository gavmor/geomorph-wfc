import { vi } from 'vitest';

if (typeof window !== 'undefined') {
  class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
  class WorkerMock {
    onmessage = null;
    onerror = null;
    postMessage(message) { if (message.load) queueMicrotask(() => this.onmessage?.({ data: { kind: 'ready', id: 0 } })); }
    terminate() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('Worker', WorkerMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ tiles: [
    { img: 1, name: 'Bridge', cw: 1, ch: 1, rot: 0 },
    { img: 2, name: 'Engineering', cw: 1, ch: 1, rot: 0 },
    { img: 3, name: 'Medical', cw: 1, ch: 1, rot: 0 },
  ] }) }));
}
