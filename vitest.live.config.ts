import path from "node:path";
import { defineConfig } from "vitest/config";

// Live tests call the real Claude API. Run with: npm run test:live (never part of npm test).
export default defineConfig({
  resolve: {
    alias: {
      "server-only": path.resolve(__dirname, "src/lib/generation/live/server-only-stub.ts"),
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    include: ["src/**/*.live.ts"],
    testTimeout: 240_000,
    hookTimeout: 30_000,
  },
});
