import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "node:path"

const pipelineFiles = [
  "src/editor/export/markdown.test.ts",
  "src/editor/export/codec-audit.test.ts",
  "src/editor/export/markdown-typst.test.ts",
  "src/editor/export/typst/serialize.test.ts",
  "src/editor/export/typst/compile.test.ts",
  "src/editor/export/typst/media.test.ts",
  "src/lib/templates/markdown.test.ts",
  "src/lib/templates/escape-typst.test.ts",
]

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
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
        "src/editor/export/typst/serialize-document.ts",
        "src/editor/export/typst/serialize-node.ts",
        "src/editor/export/typst/serialize-text.ts",
        "src/editor/export/typst/media.ts",
        "src/lib/templates/escape-typst.ts",
        "packages/document-export/src/markdown.ts",
        "packages/document-export/src/typst/serialize-document.ts",
        "packages/document-export/src/typst/serialize-node.ts",
        "packages/document-export/src/typst/serialize-text.ts",
        "packages/document-export/src/typst/escape.ts",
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
