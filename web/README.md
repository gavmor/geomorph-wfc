# Web UI

Run `pnpm install`, `pnpm test`, and `pnpm build` in this directory. The production entry point uses Preact through `@preact/preset-vite` and compat aliases; Mantine does not officially support Preact. Component tests run against that combination in jsdom, not a browser.

Mantine core and hooks are pinned to 8.3.18. Mantine 9.9.1 could not build with the installed Preact compat because it imports React `Activity`, which compat does not export. `patches/@mantine__core@8.3.18.patch` is a pnpm dependency patch: the shipped MultiSelect uses Combobox.EventsTarget but does not expose its combobox role or expanded state. The patch enables the dependency's existing expanded-state support and adds the role to the input. Both ESM and CJS artifacts are patched. Tests cover closed and opened states. This should be proposed upstream and re-evaluated when upgrading Mantine; it is not an assertion of official Preact support.
