// @vitest-environment jsdom
import { Activity, createElement, useState } from 'react';
import * as React from 'react';
import * as compat from 'preact/compat';
import { Collapse, MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount((n) => n + 1)}>{count}</button>;
}

function Host({ mode }: { mode: 'visible' | 'hidden' }) {
  return (
    <Activity mode={mode}>
      <Counter />
    </Activity>
  );
}

describe('Preact Activity shim', () => {
  it('re-exports preact/compat and is what React imports resolve to', () => {
    expect(React.useState).toBe(compat.useState);
    expect(React.createElement).toBe(compat.createElement);
    expect(React.forwardRef).toBe(compat.forwardRef);
    expect(React.useId).toBe(compat.useId);
    expect(createElement).toBe(compat.createElement);
    expect(typeof Activity).toBe('function');
  });

  it('hides without unmounting or losing state', () => {
    const { rerender } = render(<Host mode="visible" />);
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(button.textContent).toBe('1');

    const wrapper = button.closest('[data-activity]') as HTMLElement;
    expect(wrapper.style.display).toBe('contents');
    expect(wrapper.hidden).toBe(false);

    rerender(<Host mode="hidden" />);
    expect(screen.getByRole('button', { hidden: true })).toBe(button);
    expect(button.textContent).toBe('1');
    expect(wrapper.hidden).toBe(true);
    expect(wrapper.hasAttribute('inert')).toBe(true);
    expect(wrapper.style.display).toBe('none');

    rerender(<Host mode="visible" />);
    expect(screen.getByRole('button')).toBe(button);
    expect(button.textContent).toBe('1');
  });

  it('is used by Mantine 9 when it keeps collapsed content mounted', () => {
    render(
      <MantineProvider>
        <Collapse expanded={false} keepMounted>
          <button>Inside</button>
        </Collapse>
      </MantineProvider>,
    );
    const button = screen.getByText('Inside').closest('button')!;
    expect(button.closest('[data-activity="hidden"]')).not.toBeNull();
  });
});
