import { vi } from 'vitest';

// The real solver needs a WASM worker; UI tests drive a stand-in, and tests/ship.test.ts covers the real one.
vi.mock('../src/solver', () => ({
  loadSolver: vi.fn(async () => 'tile facts'),
  solveShip: vi.fn(async () => null),
  stopSolver: vi.fn(async () => {}),
}));

if (typeof window !== 'undefined') {
  class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ tiles: [
    { img: 1, name: 'Bridge', cw: 1, ch: 1, rot: 0 },
    { img: 2, name: 'Engineering', cw: 1, ch: 1, rot: 0 },
    { img: 3, name: 'Medical', cw: 1, ch: 1, rot: 0 },
  ] }) }));
}
