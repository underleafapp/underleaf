import { defineConfig } from "vite"
import react, { reactCompilerPreset } from "@vitejs/plugin-react"
import babel from "@rolldown/plugin-babel"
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
  // `vite` alone serves the public website; the editor runs inside the desktop app.
  server: {
    strictPort: true,
  },
  // Scan only the app's entry, not every .html under the folder (build output, worktrees).
  optimizeDeps: {
    entries: ["index.html"],
  },
  build: {
    target: "es2020",
    manifest: true,
    rolldownOptions: {
      treeshake: {
        // KaTeX initializes only its own font/macro registries. Its unused
        // imports in Plate barrels must not eagerly load the renderer; used
        // render APIs still retain that initialization in the lazy chunk.
        moduleSideEffects: (id) => !/[\\/]node_modules[\\/]katex[\\/]dist[\\/]katex\.mjs$/.test(id),
      },
    },
  },
})
