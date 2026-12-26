import { defineConfig, devices } from "@playwright/test";

// The cloud dev container ships its own Chromium; elsewhere `npx playwright install chromium` provides one.
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  // Every page compiles 60 MB of Wasm, so more workers only make each other slower.
  workers: process.env.CI ? 2 : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:4174",
    trace: "off",
    launchOptions: executablePath ? { executablePath } : {},
    // Only pwa.spec.ts uses the service worker; elsewhere it would add a 60 MB precache per test.
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      testIgnore: /android\.spec\.ts/,
    },
    { name: "android", use: { ...devices["Pixel 7"] }, testMatch: /android\.spec\.ts/ },
  ],
  // The production build, served with the production security headers.
  webServer: {
    command: "npm run build && npm run preview",
    url: "http://localhost:4174",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
