// Purpose: Browser (end-to-end) tests. Starts the web app and Flask back end if they are not already running.
import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  // Live market data comes from Yahoo Finance through the back end, so allow time for it.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  // One browser at a time: the tests share one back end and Yahoo rate-limits bursts.
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /(responsive|mobile-app)\.spec\.ts/ },
    // Phone-size checks of the website, plus the Expo mobile app running on the web
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /(responsive|mobile-app)\.spec\.ts/ },
  ],
  webServer: [
    {
      command: "npm run dev -- --port 5173 --strictPort",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // Uses the project's virtual environment when it exists (see tests/README.md).
      command: "sh -c 'if [ -x venv/bin/python ]; then venv/bin/python app.py; else python app.py; fi'",
      cwd: "..",
      url: "http://localhost:5001/api/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
})
