/**
 * Builds the browser editor's WebAssembly (crates/underleaf-wasm: the Rust Markdown parser the app's
 * engine runs too) into src/generated/underleaf.wasm, where `src/lib/markdown-parse.ts` loads it.
 * Needs the wasm32-unknown-unknown target (`rustup target add wasm32-unknown-unknown`).
 */
import { copyFileSync, mkdirSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dir, "..")
const cargo = process.env.CARGO ?? "cargo"
const built = Bun.spawnSync([cargo, "build", "-p", "underleaf-wasm", "--target", "wasm32-unknown-unknown", "--profile", "wasm"], { cwd: root, stdio: ["inherit", "inherit", "inherit"] })
if (built.exitCode !== 0) {
  console.error("The WebAssembly build failed. It needs: rustup target add wasm32-unknown-unknown")
  process.exit(built.exitCode ?? 1)
}
mkdirSync(path.join(root, "src/generated"), { recursive: true })
copyFileSync(path.join(root, "target/wasm32-unknown-unknown/wasm/underleaf_wasm.wasm"), path.join(root, "src/generated/underleaf.wasm"))
