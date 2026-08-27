import { defineConfig } from "vite"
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
    react({
      babel: {
        plugins: [["babel-plugin-react-compiler", { target: "19" }]],
      },
    }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
      }
    },
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep the heavyweight extraction/rendering libraries in their own
          // lazily-loaded chunks so they can never be hoisted into the entry
          // bundle by Rollup's shared-module logic. React itself must be
          // pinned to its own chunk too: otherwise Rollup co-locates it into
          // the "pdf" chunk (its heavy importer), which would force the entry
          // to statically import the pdf chunk just to get React.
          if (/node_modules[\\/](react|react\/jsx-runtime|scheduler|clsx|tailwind-merge|js-tokens|loose-envify|object-assign|prop-types)[\\/]/.test(id)) return "react"
          if (/node_modules[\\/](react-pdf|pdfjs-dist)[\\/]/.test(id)) return "pdf"
        },
      },
    },
  },
})
