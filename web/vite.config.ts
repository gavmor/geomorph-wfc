import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import preact from "@preact/preset-vite";

// Relative base so the build works at https://<user>.github.io/<repo>/ without knowing the repo name.
export default defineConfig({
  base: "./",
  plugins: [preact({ reactAliasesEnabled: false })],
  resolve: { alias: [
    { find: /^react$/, replacement: fileURLToPath(new URL("./src/react-compat.js", import.meta.url)) },
    { find: /^react-dom$/, replacement: "preact/compat" },
    { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
    { find: /^react\/jsx-runtime$/, replacement: "preact/jsx-runtime" },
  ] },
  test: { setupFiles: ["./tests/setup.js"], testTimeout: 300_000, server: { deps: { inline: ["@mantine/core", "@mantine/hooks", "@floating-ui/react", "@floating-ui/react-dom"] } } },
});
