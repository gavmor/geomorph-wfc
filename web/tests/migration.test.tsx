// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { App } from '../src/App';

it('uses an accessible Mantine feature input', () => {
  const { container } = render(<App />);
  fireEvent.click(container.querySelector('#feature-settings > summary')!);
  const input = screen.getByRole('combobox', { name: /must include/i });
  expect(input.getAttribute('aria-expanded')).toBe('false');
});
