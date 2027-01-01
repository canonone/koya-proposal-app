import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Only the "@/..." alias (the same as tsconfig paths) so tests can import app components.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
