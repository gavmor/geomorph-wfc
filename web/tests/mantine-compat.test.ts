// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';

beforeEach(() => {
  document.body.innerHTML = '<main id="mantine-smoke"></main>';
});

it('renders a Mantine button through Preact and responds to a click', async () => {
  await import('../src/mantine-smoke');
  const button = screen.getByRole('button', { name: 'Compatibility check: 0' });
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Compatibility check: 1' });
  expect(button.className).toContain('mantine-Button-root');
});
