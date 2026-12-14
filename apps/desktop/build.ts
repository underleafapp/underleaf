// Bundles the app's main process and preload into apps/desktop/build (CommonJS, Electron left external).
import { copyFileSync } from "node:fs"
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

// The light and dark app icons, for the Dock or window icon the person picks in Settings (main.ts).
for (const icon of ["icon.png", "icon-dark.png"]) copyFileSync(path.join(dir, "icons", icon), path.join(dir, "build", icon))
