import { defineConfig, devices } from "@playwright/test"

// The editor end to end: the built pages (`bun run build`) served by the test bridge
// (crates/underleaf-e2e-bridge), which answers the app's commands with the app's own engine.
// See e2e/README.md.
const port = Number(process.env.E2E_PORT ?? 4710)
const bridge = process.env.E2E_BRIDGE ?? "target/debug/underleaf-e2e-bridge"
const executablePath = process.env.E2E_CHROMIUM || undefined

export default defineConfig({
  testDir: "tests",
  outputDir: "../test-results/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { outputFolder: "../test-results/e2e-report", open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1400, height: 950 },
    trace: "off",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `${bridge} dist ${port}`,
    cwd: "..",
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    stdout: "ignore",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 950 }, launchOptions: { executablePath } } },
    // The Mac app runs WebKit; CI runs every test there too.
    ...(process.env.E2E_WEBKIT ? [{ name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1400, height: 950 } } }] : []),
  ],
})
