import { defineConfig } from "vite"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import babel from "@rolldown/plugin-babel"
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"
import tailwindcss from "@tailwindcss/vite"
import path from "path"
import { gzipSync } from "node:zlib"
import { existsSync } from "node:fs"

/**
 * `underleaf-typst-wasm`: the Typst engine built to WebAssembly by
 * `bun run build:typst-wasm` (crates/underleaf-typst-wasm/pkg). Without that
 * build the module is a stub that fails to start, and the editor's page view
 * lays out on its own; `UNDERLEAF_REQUIRE_TYPST_WASM=1` makes it an error.
 */
function typstWasmPlugin() {
  const pkg = path.resolve(import.meta.dirname, "crates/underleaf-typst-wasm/pkg")
  const id = "\0underleaf-typst-wasm"
  return {
    name: "underleaf-typst-wasm",
    resolveId(source: string) {
      return source === "underleaf-typst-wasm" ? id : undefined
    },
    load(this: { warn: (message: string) => void }, loaded: string) {
      if (loaded !== id) return undefined
      const js = path.join(pkg, "underleaf_typst_wasm.js")
      if (existsSync(js)) {
        return [
          `export { default, Engine } from ${JSON.stringify(js)}`,
          `export { default as wasmUrl } from ${JSON.stringify(`${path.join(pkg, "underleaf_typst_wasm_bg.wasm")}?url`)}`,
        ].join("\n")
      }
      const message = "The Typst engine is not built (run `bun run build:typst-wasm`); the editor will lay pages out without it."
      if (process.env.UNDERLEAF_REQUIRE_TYPST_WASM === "1") throw new Error(message)
      this.warn(message)
      return [
        `export default async function init() { throw new Error(${JSON.stringify(message)}) }`,
        "export class Engine {}",
        "export const wasmUrl = \"\"",
      ].join("\n")
    },
  }
}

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
    react(),
    // The stable Babel React Compiler (plugin-react 6 also offers an experimental Rust port).
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    bundleStatsPlugin(),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(import.meta.dirname, "./src") },
    ],
  },
  // The editor's /api routes are served by `underleaf open` (packages/runtime-node/src/local-editor);
  // `vite` alone serves the public website.
  server: {
    strictPort: true,
  },
  // Scan only the app's entry. Without this Vite crawls every .html in the repo,
  // including promo/stage (its own package, deps not installed here) and old worktrees.
  optimizeDeps: {
    entries: ["index.html"],
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "es2020",
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    manifest: true,
    rolldownOptions: {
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
          if (/node_modules[\\/](pele|drawesome)[\\/]/.test(id)) return "media"
          if (/node_modules[\\/](?:@platejs\/(?:docx|docx-io|markdown)|mammoth|turndown|marked|docx)[\\/]/.test(id)) return "export"
        }, */
      },
    },
  },
  worker: {
    format: "es",
    plugins: () => [typstWasmPlugin()],
  },
})
