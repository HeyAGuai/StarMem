import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60000,
  reporter: "list",
  use: { headless: true, screenshot: "off", trace: "off" },
  webServer: {
    command: "bun scripts/e2e-servers.ts",
    url: "http://127.0.0.1:37821/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
});
