import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"
import tailwindcss from "@tailwindcss/vite"
import path from "path"

export default defineConfig({
  plugins: [
    TanStackRouterVite({ target: "react", autoCodeSplitting: true }),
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
