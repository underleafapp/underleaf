import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "path"

export const alias = [
  { find: "@", replacement: path.resolve(import.meta.dirname, "./src") },
]

// The shipped Node bundle resolves this upstream package's extensionless ESM imports.
export const nodeDeps = { inline: [/@platejs\/docx-io/, /virtual-dom/, /html-to-vdom/] }

export const browser = {
  environment: "jsdom" as const,
  setupFiles: ["./src/test/setup.ts"],
  server: { deps: { inline: [...nodeDeps.inline, /@platejs\/math/] } },
}

// Two workers by default for the 8 GB dev machine; CI raises it with VITEST_MAX_WORKERS.
const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || 2

export default defineConfig({
  test: {
    maxWorkers,
    globals: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.d.ts",
        "src/test/**",
        "src/routeTree.gen.ts",
        "src/main.tsx",
        "src/index.css",
      ],
    },
    projects: [
      {
        resolve: { alias },
        test: {
          name: "packages",
          include: ["packages/**/*.test.{ts,tsx}"],
          environment: "node",
          globals: true,
          testTimeout: 30_000,
          server: { deps: nodeDeps },
        },
      },
      {
        resolve: { alias },
        plugins: [react()],
        test: {
          name: "frontend",
          include: ["src/**/*.test.{ts,tsx}"],
          globals: true,
          testTimeout: 15_000,
          ...browser,
        },
      },
    ],
  },
})
