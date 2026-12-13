// Bundles the app's main process and preload into apps/desktop/build (CommonJS, Electron left external).
import path from "node:path"

const dir = import.meta.dir
for (const entry of ["main", "preload"]) {
  const result = await Bun.build({
    entrypoints: [path.join(dir, "src", `${entry}.ts`)],
    target: "node",
    format: "cjs",
    external: ["electron"],
    naming: `${entry}.cjs`,
    outdir: path.join(dir, "build"),
    define: { "process.env.NODE_ENV": '"production"' },
  })
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }
}
