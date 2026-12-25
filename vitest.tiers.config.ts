import { configDefaults, defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import { alias, browser as jsdom, nodeDeps } from "./vitest.config"
import DurationShardSequencer from "./scripts/vitest-shard-sequencer.mjs"

// Two workers by default for the 8 GB dev machine; CI runners raise it with VITEST_MAX_WORKERS.
const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || 2

const shared = {
  globals: true,
  maxWorkers,
  // A few WASM/editor characterization tests perform real async scheduling.
  // Keep the tier runner deterministic under CI contention without changing
  // the default Vitest timeout used by the compatibility config.
  testTimeout: 15_000,
}

const browser = { ...shared, ...jsdom }

const node = {
  ...shared,
  environment: "node" as const,
  server: { deps: nodeDeps },
}

// A custom `exclude` replaces Vitest's defaults, which keep node_modules out;
// Bun 1.4 links workspace dependencies into packages/*/node_modules.
export default defineConfig({
  test: {
    // With --shard, pack files by recorded run time instead of by path hash.
    sequence: { sequencer: DurationShardSequencer },
    projects: [
    {
      resolve: { alias },
      test: { name: "unit-packages", ...node, include: ["packages/**/*.test.{ts,tsx}"], exclude: [...configDefaults.exclude, "**/*integration.test.*", "**/integration/**/*.test.*", "**/*.contract.test.*", "**/*.adversarial.test.*", "**/*.fragile.test.*"] },
    },
    {
      resolve: { alias },
      test: { name: "integration-node", ...node, testTimeout: 30_000, include: ["packages/**/*integration.test.{ts,tsx}", "packages/**/integration/**/*.test.{ts,tsx}"] },
    },
    {
      resolve: { alias },
      plugins: [react()],
      test: {
        name: "unit",
        ...browser,
        include: ["src/**/*.test.{ts,tsx}"],
        exclude: [
          ...configDefaults.exclude,
          "**/*.adversarial.test.*",
          "**/*.fragile.test.*",
          "**/*integration.test.*",
          "**/integration/**/*.test.*",
          "src/contracts/**/*.contract.test.{ts,tsx}",
          "packages/**/*.contract.test.{ts,tsx}",
        ],
      },
    },
    {
      resolve: { alias },
      test: {
        name: "contract",
        ...node,
        include: [
          "src/contracts/**/*.contract.test.{ts,tsx}",
          "packages/**/*.contract.test.{ts,tsx}",
        ],
      },
    },
    {
      resolve: { alias },
      plugins: [react()],
      test: {
        name: "adversarial",
        ...browser,
        include: [
          "src/**/*.adversarial.test.{ts,tsx}",
          "src/**/*.fragile.test.{ts,tsx}",
        ],
      },
    },
    {
      resolve: { alias },
      plugins: [react()],
      test: {
        name: "integration",
        ...browser,
        include: [
          "src/**/*-integration.test.{ts,tsx}",
          "src/**/integration/**/*.test.{ts,tsx}",
        ],
      },
    },
    ],
  },
})
