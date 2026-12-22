import { defineConfig } from "vitest/config";

// base "./" keeps every asset path relative, so the build works from any
// static host sub-folder (for example https://<user>.github.io/puppy-home-web/).
export default defineConfig({
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 600_000 },
});
