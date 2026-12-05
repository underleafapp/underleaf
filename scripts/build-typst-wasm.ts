/**
 * Builds the Typst engine for the editor (crates/underleaf-typst-wasm) to
 * WebAssembly, into crates/underleaf-typst-wasm/pkg, where Vite picks it up.
 * Needs `rustup target add wasm32-unknown-unknown` and
 * `cargo install wasm-bindgen-cli --version 0.2.130`. Runs `wasm-opt` when
 * it is on the PATH.
 */
import { spawnSync } from "node:child_process"
import { statSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const pkg = path.join(root, "crates/underleaf-typst-wasm/pkg")

function run(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" })
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") return false
  if (result.status !== 0) process.exit(result.status ?? 1)
  return true
}

run("cargo", ["build", "--profile", "wasm-release", "-p", "underleaf-typst-wasm", "--target", "wasm32-unknown-unknown"])
const built = path.join(root, "target/wasm32-unknown-unknown/wasm-release/underleaf_typst_wasm.wasm")
if (!run("wasm-bindgen", ["--target", "web", "--out-dir", pkg, built])) {
  console.error("wasm-bindgen is missing: cargo install wasm-bindgen-cli --version 0.2.130")
  process.exit(1)
}
const wasm = path.join(pkg, "underleaf_typst_wasm_bg.wasm")
if (!run("wasm-opt", ["-O2", "--enable-bulk-memory", "--enable-nontrapping-float-to-int", "--enable-sign-ext", "--enable-mutable-globals", wasm, "-o", wasm])) {
  console.log("wasm-opt not found; the engine is left unoptimized.")
}
console.log(`${path.relative(root, wasm)}: ${(statSync(wasm).size / 1024 / 1024).toFixed(1)} MB`)
