import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "node:path"

const pipelineFiles = [
  "src/editor/export/markdown.test.ts",
  "src/editor/export/codec-audit.test.ts",
  "src/editor/export/media/media.test.ts",
]

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: pipelineFiles,
    maxWorkers: 2,
    server: {
      deps: {
        inline: [/@platejs\/docx-io/, /virtual-dom/, /html-to-vdom/],
      },
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: [
        "src/editor/export/markdown.ts",
        "src/editor/export/media/media.ts",
        "packages/document-export/src/markdown.ts",
      ],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**"],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
})
