import { defineConfig } from "@playwright/test"

// The editor end to end, in the real app: Electron with the built pages (`bun run build`) and the
// engine (`cargo build -p underleaf-mcp`). On Linux run under a display: `xvfb-run -s "-screen 0 1920x1080x24"`.
export default defineConfig({
  testDir: "tests",
  outputDir: "../test-results/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { outputFolder: "../test-results/e2e-report", open: "never" }]] : [["list"]],
  use: { trace: "off", screenshot: "only-on-failure" },
})
