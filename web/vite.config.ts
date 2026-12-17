import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";

// Relative base so the build works at https://<user>.github.io/<repo>/ without knowing the repo name.
export default defineConfig({
  base: "./",
  plugins: [preact()],
  resolve: { alias: [
    { find: /^react$/, replacement: 'preact/compat' },
    { find: /^react-dom$/, replacement: 'preact/compat' },
    { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
    { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
  ] },
  test: { setupFiles: ['./tests/setup.js'], testTimeout: 300_000, server: { deps: { inline: ['@mantine/core', '@mantine/hooks', '@floating-ui/react', '@floating-ui/react-dom'] } } },
});
