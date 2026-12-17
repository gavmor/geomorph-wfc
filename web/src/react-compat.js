import { h } from 'preact';

// React 19's Activity is the one compat export Preact does not provide yet:
// https://github.com/preactjs/preact/issues/4977
export * from 'preact/compat';
export { default } from 'preact/compat';

/*
 * Keep children mounted while hiding them. React's Activity also tears down
 * effects while hidden; Preact has no public way to suspend a subtree's
 * effects, so those keep running while the wrapper has display: none.
 */
export function Activity({ mode, children }) {
  const hidden = mode === 'hidden';
  return h(
    'div',
    {
      'data-activity': mode,
      style: { display: hidden ? 'none' : 'contents' },
      hidden,
      inert: hidden,
    },
    children,
  );
}
