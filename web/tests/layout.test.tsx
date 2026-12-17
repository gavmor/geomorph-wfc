// @vitest-environment jsdom
import { render, cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';

afterEach(cleanup);
describe('compact settings layout', () => {
  it('keeps the deck plan ahead of settings in reading order', () => {
    const { container } = render(<App />);
    const result = container.querySelector('#result')!;
    const settings = container.querySelector('#controls')!;
    expect(result.compareDocumentPosition(settings) & 4).toBeTruthy();
  });
  it('groups advanced controls into initially collapsed disclosures', () => {
    const { container } = render(<App />);
    for (const id of ['hull-settings', 'feature-settings', 'search-settings', 'display-settings']) {
      const group = container.querySelector<HTMLDetailsElement>(`#${id}`);
      expect(group?.tagName).toBe('DETAILS');
      expect(group?.open).toBe(false);
      expect(group?.querySelector('summary')?.textContent?.trim()).toBeTruthy();
    }
  });
  it('keeps generation controls outside the collapsed settings', () => {
    const { container } = render(<App />);
    for (const id of ['go', 'stop', 'download']) {
      expect(container.querySelector(`#${id}`)?.closest('details')).toBeNull();
    }
  });
});
