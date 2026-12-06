// Builds the desktop app with the engine inside it.
//
//   bun scripts/build-tauri-app.mjs [--debug]
//
// 1. `bun run build:cli-binary` makes the single-file `underleaf` executable
//    (web editor, MCP server, Typst addon, fonts).
// 2. It is copied to apps/tauri/src-tauri/binaries/underleaf-<target triple>,
//    where Tauri expects a sidecar (tauri.bundle.conf.json lists it).
// 3. `tauri build` bundles it next to the app's executable. The app starts it
//    as its engine, and Claude or Codex run the same file as `mcp serve`, so
//    they work with the app closed.
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)))
const run = (command, args, cwd = root) => execFileSync(command, args, { cwd, stdio: "inherit" })
const triple = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(/^host: (.+)$/m)?.[1]
if (!triple) throw new Error("rustc did not report its host target triple.")
const exe = process.platform === "win32" ? ".exe" : ""

run("bun", ["run", "build:cli-binary"])
const binaries = path.join(root, "apps/tauri/src-tauri/binaries")
mkdirSync(binaries, { recursive: true })
copyFileSync(path.join(root, "dist-cli-binary", `underleaf${exe}`), path.join(binaries, `underleaf-${triple}${exe}`))
run("bunx", ["@tauri-apps/cli@2.13.0", "build", "--config", "tauri.bundle.conf.json", ...(process.argv.includes("--debug") ? ["--debug"] : [])], path.join(root, "apps/tauri/src-tauri"))
