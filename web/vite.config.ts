import { defineConfig } from "vitest/config";

// Relative base so the build works at https://<user>.github.io/<repo>/ without knowing the repo name.
export default defineConfig({
  base: "./",
  test: { testTimeout: 300_000 },
});
