import { defineConfig } from "@playwright/test";
import dotenv from "dotenv";

// Credentials come only from .env.e2e (git-ignored). Values are never printed.
dotenv.config({ path: ".env.e2e", quiet: true });
for (const k of ["E2E_SALES_EMAIL", "E2E_SALES_PASSWORD", "E2E_APPROVER_EMAIL", "E2E_APPROVER_PASSWORD"]) {
  if (!process.env[k]) throw new Error(`Missing ${k} in .env.e2e`);
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.e2e\.ts/,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    viewport: { width: 1100, height: 900 },
    trace: "off",
    video: "off",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000/login",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
