# Web UI

Run `pnpm install`, `pnpm test`, and `pnpm build` in this directory. The UI uses Preact and Mantine 9, with a local React compatibility module at `src/react-compat.js`. Mantine does not officially support Preact. Component tests run against that combination in jsdom, not a browser.

`@preact/preset-vite`'s default React aliases are disabled (`reactAliasesEnabled: false`) so the `react` alias points at `src/react-compat.js`. That module re-exports `preact/compat` and adds React 19's `Activity`, which Preact compat does not provide yet ([preact#4977](https://github.com/preactjs/preact/issues/4977)) and Mantine 9 imports.

The `Activity` shim keeps children mounted and preserves their state while hiding them with `display: none`; when visible it uses `display: contents`. Unlike React's `Activity`, it does not suspend effects inside hidden content, and it adds a wrapper element.
