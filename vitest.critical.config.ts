import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "node:path"

const alias = { "@": path.resolve(__dirname, "./src") }
const shared = { globals: true, maxWorkers: 2, minWorkers: 1 }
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
const node = { ...shared, environment: "node" as const }

/**
 * Small, intentionally separate projects for high-risk lifecycle contracts.
 * Run `bun run test:critical-coverage` when changing one of these domains;
 * the normal tiers remain fast and do not collect coverage on every change.
 */
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: [
        "src/editor/document/autosave-state-machine.ts",
        "src/editor/document/use-document-persistence.ts",
        "src/editor/document/store.ts",
        "functions/api/agent/event-stream.ts",
        "functions/api/auth/oauth-services.ts",
        "functions/api/payments/dodo-client.ts",
        "functions/api/payments/webhook-decoder.ts",
        "functions/api/payments/webhook-delivery.ts",
        "functions/api/payments/webhook-lifecycle.ts",
        "functions/api/payments/webhook-verification.ts",
        "electron/ipc.ts",
      ],
      thresholds: {
        lines: 60,
        functions: 60,
        branches: 45,
        statements: 60,
        "src/editor/document/autosave-state-machine.ts": { lines: 85, functions: 85, branches: 70, statements: 85 },
        "src/editor/document/use-document-persistence.ts": { lines: 65, functions: 65, branches: 45, statements: 65 },
        "src/editor/document/store.ts": { lines: 75, functions: 75, branches: 55, statements: 75 },
        "functions/api/agent/event-stream.ts": { lines: 85, functions: 85, branches: 70, statements: 85 },
        "functions/api/auth/oauth-services.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "functions/api/payments/dodo-client.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "functions/api/payments/webhook-decoder.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "functions/api/payments/webhook-delivery.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "functions/api/payments/webhook-lifecycle.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "functions/api/payments/webhook-verification.ts": { lines: 80, functions: 80, branches: 65, statements: 80 },
        "electron/ipc.ts": { lines: 90, functions: 90, branches: 75, statements: 90 },
      },
    },
    projects: [
      {
        resolve: { alias },
        plugins: [react()],
        test: {
          name: "critical-autosave-conflict",
          ...browser,
          include: [
            "src/editor/document/autosave-state-machine.test.ts",
            "src/editor/document/store.test.ts",
            "src/editor/document/autosave.test.ts",
            "src/editor/document/document-autosave-lifecycle.test.ts",
            "src/editor/document/concurrency.adversarial.test.ts",
          ],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "critical-agent-events",
          ...node,
          include: [
            "functions/api/agent/event-stream.test.ts",
            "functions/api/agent/stream.v2.test.ts",
          ],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "critical-auth-payments",
          ...node,
          include: [
            "functions/api/auth/**/*.test.ts",
            "functions/api/payments/**/*.test.ts",
          ],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "critical-electron-ipc",
          ...node,
          include: ["electron/ipc.test.ts"],
        },
      },
    ],
  },
})
