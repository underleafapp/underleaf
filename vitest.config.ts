import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"
import tailwindcss from "@tailwindcss/vite"
import path from "path"

export default defineConfig({
  plugins: [
    TanStackRouterVite({
      target: "react",
      autoCodeSplitting: true,
      routeFileIgnorePattern: ".*\\.test\\..*",
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "functions/**/*.test.{ts,tsx}", "electron/**/*.test.{ts,tsx}"],
    maxWorkers: 2,
    // @platejs/docx-io's ESM dist deep-imports legacy CJS packages
    // (virtual-dom et al.) that have no exports map, which native Node
    // resolution rejects. Bundling it through Vite keeps the DOCX suite green.
    server: {
      deps: {
        inline: [/@platejs\/docx-io/, /@platejs\/math/, /virtual-dom/, /html-to-vdom/],
      },
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/**/*.{ts,tsx}", "functions/**/*.{ts,tsx}", "electron/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/**/*.d.ts",
        "src/test/**",
        "src/routeTree.gen.ts",
        "src/main.tsx",
        "src/index.css",
        "electron/**/*.test.{ts,tsx}",
        "src/types/session.ts",
        "src/types/template.ts",
        "src/lib/templates/renderer.ts",
        "functions/api/test_fetch.ts",
      ],
    },
  },
})
