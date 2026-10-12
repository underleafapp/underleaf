import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "node:path"

const alias = {
  "@": path.resolve(__dirname, "./src"),
}

const pipelineFiles = [
  "src/editor/export/markdown.test.ts",
  "src/editor/export/markdown-typst.test.ts",
  "src/editor/export/typst/serialize.test.ts",
  "src/editor/export/typst/compile.test.ts",
  "src/editor/export/typst/media.test.ts",
  "src/lib/templates/markdown.test.ts",
  "src/lib/templates/escape-typst.test.ts",
]

const shared = {
  globals: true,
  maxWorkers: 2,
  minWorkers: 1,
  // A few WASM/editor characterization tests perform real async scheduling.
  // Keep the tier runner deterministic under CI contention without changing
  // the default Vitest timeout used by the compatibility config.
  testTimeout: 15_000,
}

const browser = {
  ...shared,
  environment: "jsdom" as const,
  setupFiles: ["./src/test/setup.ts"],
  server: {
    deps: {
      inline: [/@platejs\/docx-io/, /@platejs\/math/, /virtual-dom/, /html-to-vdom/],
    },
  },
}

const node = {
  ...shared,
  environment: "node" as const,
  server: { deps: { inline: [/@platejs\/docx-io/, /virtual-dom/, /html-to-vdom/] } },
}

export default defineConfig({
  test: {
    projects: [
    {
      resolve: { alias },
      test: { name: "unit-packages", ...node, include: ["packages/**/*.test.{ts,tsx}"], exclude: ["**/*integration.test.*", "**/integration/**/*.test.*", "**/*.contract.test.*", "**/*.adversarial.test.*", "**/*.fragile.test.*"] },
    },
    {
      resolve: { alias },
      test: { name: "integration-node", ...node, testTimeout: 30_000, include: ["packages/**/*integration.test.{ts,tsx}", "packages/**/integration/**/*.test.{ts,tsx}", "functions/**/*integration.test.{ts,tsx}", "functions/**/integration/**/*.test.{ts,tsx}"] },
    },
    {
      resolve: { alias },
      plugins: [react()],
      test: {
        name: "unit",
        ...browser,
        include: ["src/**/*.test.{ts,tsx}"],
        exclude: [
          "**/*.adversarial.test.*",
          "**/*.fragile.test.*",
          "**/*integration.test.*",
          "**/integration/**/*.test.*",
          "src/editor/export/markdown.test.ts",
          "src/editor/export/markdown-typst.test.ts",
          "src/editor/export/typst/serialize.test.ts",
          "src/editor/export/typst/compile.test.ts",
          "src/editor/export/typst/media.test.ts",
          "src/lib/templates/markdown.test.ts",
          "src/lib/templates/escape-typst.test.ts",
          "src/contracts/**/*.contract.test.{ts,tsx}",
          "packages/**/*.contract.test.{ts,tsx}",
        ],
      },
    },
    {
      resolve: { alias },
      test: {
        name: "unit-functions",
        ...node,
        include: ["functions/**/*.test.{ts,tsx}"],
        exclude: [
          "**/*.adversarial.test.*",
          "**/*.fragile.test.*",
          "**/*integration.test.*",
          "**/integration/**/*.test.*",
          "functions/api/schema-contract.test.ts",
          "functions/api/[[route]].test.ts",
          "functions/**/*.contract.test.*",
        ],
      },
    },
    {
      resolve: { alias },
      test: {
        name: "contract",
        ...node,
        include: [
          "functions/api/schema-contract.test.ts",
          "functions/api/[[route]].test.ts",
          "functions/**/*.contract.test.{ts,tsx}",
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
          "functions/**/*.adversarial.test.{ts,tsx}",
          "functions/**/*.fragile.test.{ts,tsx}",
        ],
      },
    },
    {
      resolve: { alias },
      plugins: [react()],
      test: {
        name: "pipeline",
        ...browser,
        include: pipelineFiles,
      },
    },
    {
      resolve: { alias },
      test: {
        name: "electron",
        ...node,
        include: ["electron/**/*.test.{ts,tsx}"],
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
