import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir: "tests/browser",
  ...(process.env.SYSWORK_WEB_AUDIT === "1" && {
    testMatch: "**/*.audit.ts",
    outputDir: "playwright-report/web-audit",
  }),
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  retries: 0,
  reporter: "list",
  use: {
    actionTimeout: 12000,
    baseURL: process.env.APP_ORIGIN,
    viewport: { width: 1365, height: 950 },
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    },
    screenshot: "only-on-failure",
  },
});
