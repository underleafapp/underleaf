import { defineConfig } from "@playwright/test"

// The app speed report (`bun run perf:app`): one worker, so the numbers aren't shared with another app.
export default defineConfig({
  testDir: "perf",
  outputDir: "../test-results/perf",
  timeout: 300_000,
  workers: 1,
  retries: 0,
  expect: { timeout: 60_000 },
  reporter: [["list"]],
  use: { trace: "off" },
})
