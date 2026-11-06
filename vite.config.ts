import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"
import tailwindcss from "@tailwindcss/vite"
import path from "path"
import { gzipSync } from "node:zlib"

function bundleStatsPlugin() {
  return {
    name: "underleaf-bundle-stats",
    generateBundle(this: { emitFile: (file: { type: "asset"; fileName: string; source: string }) => void }, _options: unknown, bundle: Record<string, { type: string; code?: string; source?: string | Uint8Array; isEntry?: boolean; name?: string }>) {
      const assets = Object.entries(bundle)
        .filter(([, item]) => item.type === "chunk" && typeof item.code === "string")
        .map(([fileName, item]) => ({
          fileName,
          name: item.name ?? fileName,
          isEntry: item.isEntry === true,
          imports: (item as { imports?: string[] }).imports ?? [],
          dynamicImports: (item as { dynamicImports?: string[] }).dynamicImports ?? [],
          modules: Object.entries((item as { modules?: Record<string, { renderedLength?: number }> }).modules ?? {})
            .map(([id, module]) => ({ id, renderedLength: module.renderedLength ?? 0 }))
            .sort((a, b) => b.renderedLength - a.renderedLength),
          rawBytes: item.code!.length,
          gzipBytes: gzipSync(item.code!).byteLength,
        }))
        .sort((a, b) => b.gzipBytes - a.gzipBytes)
      this.emitFile({ type: "asset", fileName: "bundle-stats.json", source: JSON.stringify({ generatedAt: new Date().toISOString(), assets }, null, 2) })
    },
  }
}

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
    bundleStatsPlugin(),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      // pagedjs exports no dist/ subpaths; the print preview injects this bundle into its frame.
      { find: /^pagedjs-browser-bundle(\?.*)?$/, replacement: `${path.resolve(__dirname, "./node_modules/pagedjs/dist/paged.min.js")}$1` },
    ],
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
        // Live rooms use WebSockets under /api/live.
        ws: true,
      }
    },
    strictPort: true,
  },
  // These modules are imported by the Typst worker after the editor mounts.
  // Pre-bundling them at server startup prevents Vite from discovering them
  // on first use and forcing a full-page reload while a document is saving.
  optimizeDeps: {
    include: [
      "@myriaddreamin/typst.ts/contrib/snippet",
      "@myriaddreamin/typst.ts/compiler",
    ],
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "es2020",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    manifest: true,
    rollupOptions: {
      treeshake: {
        // KaTeX initializes only its own font/macro registries. Its unused
        // imports in Plate barrels must not eagerly load the renderer; used
        // render APIs still retain that initialization in the lazy chunk.
        moduleSideEffects: (id) => !/[\\/]node_modules[\\/]katex[\\/]dist[\\/]katex\.mjs$/.test(id),
      },
      output: {
        /* manualChunks intentionally omitted: Rollup feature boundaries are
         * the lazy boundaries. */
        /*
          // Keep the heavyweight extraction/rendering libraries in their own
          // lazily-loaded chunks so they can never be hoisted into the entry
          // bundle by Rollup's shared-module logic. React itself must be
          // pinned to its own chunk too: otherwise Rollup co-locates it into
          // the "pdf" chunk (its heavy importer), which would force the entry
          // to statically import the pdf chunk just to get React.
          if (/node_modules[\\/](react|react\/jsx-runtime|scheduler|clsx|tailwind-merge|js-tokens|loose-envify|object-assign|prop-types)[\\/]/.test(id)) return "react"
          if (/node_modules[\\/](react-pdf|pdfjs-dist)[\\/]/.test(id)) return "pdf"
          if (/node_modules[\\/]posthog-js[\\/]/.test(id)) return "analytics"
          if (/node_modules[\\/]@sentry[\\/]/.test(id)) return "sentry"
          if (/node_modules[\\/]cmdk[\\/]/.test(id)) return "command"
          if (/node_modules[\\/](mermaid|drawesome)[\\/]/.test(id)) return "media"
          if (/node_modules[\\/](?:@platejs\/(?:docx|docx-io|markdown)|mammoth|turndown|marked|docx)[\\/]/.test(id)) return "export"
        }, */
      },
    },
  },
  worker: {
    format: "es",
  },
})
