// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { App } from '../src/App';

describe('Preact Mantine application', () => {
  it('renders the compact settings alongside the result', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Deck plan' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ship settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /loading tiles/i })).toBeTruthy();
  });
});
