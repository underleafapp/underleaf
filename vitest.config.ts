import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "path"

const alias = [
  { find: "@", replacement: path.resolve(__dirname, "./src") },
  // Same as vite.config.ts: pagedjs exports no dist/ subpaths, so point the print preview's bundle import at the file.
  { find: /^pagedjs-browser-bundle(\?.*)?$/, replacement: `${path.resolve(__dirname, "./node_modules/pagedjs/dist/paged.min.js")}$1` },
]

export default defineConfig({
  test: {
    maxWorkers: 2,
    globals: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/**/*.{ts,tsx}", "functions/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.d.ts",
        "src/test/**",
        "src/routeTree.gen.ts",
        "src/main.tsx",
        "src/index.css",
        "src/types/session.ts",
        "src/types/template.ts",
        "src/lib/templates/renderer.ts",
      ],
    },
    projects: [
      {
        resolve: { alias },
        test: { name: "packages", include: ["packages/**/*.test.{ts,tsx}"], environment: "node", globals: true, testTimeout: 30_000,
          // The shipped Node bundle resolves this upstream package's extensionless ESM imports.
          server: { deps: { inline: [/@platejs\/docx-io/, /virtual-dom/, /html-to-vdom/] } },
        },
      },
      {
        resolve: { alias },
        test: {
          name: "functions",
          include: ["functions/**/*.test.{ts,tsx}"],
          environment: "node",
          globals: true,
        },
      },
      {
        resolve: { alias },
        plugins: [react()],
        test: {
          name: "frontend",
          include: ["src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          globals: true,
          setupFiles: ["./src/test/setup.ts"],
          server: {
            deps: {
              inline: [/@platejs\/docx-io/, /@platejs\/math/, /virtual-dom/, /html-to-vdom/],
            },
          },
        },
      },
    ],
  },
})
