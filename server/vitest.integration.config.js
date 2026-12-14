import { defineConfig } from "vitest/config";

// Explicit opt-in only. These tests use the real configured development DB
// and must never run as part of the normal mocked suite.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.js"],
    // Neon round-trips occasionally spike (observed 10-30s); hooks that
    // upload + index fixtures need headroom. Assertions are unchanged.
    testTimeout: 120000,
    hookTimeout: 120000,
    // Each file creates its own Prisma client/engine. Running multiple files
    // concurrently against Neon has crashed a Windows worker, so keep this
    // suite sequential.
    fileParallelism: false,
  },
});
