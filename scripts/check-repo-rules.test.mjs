import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  capabilityCommands,
  checkInstructionPaths,
  compareTauriCommands,
  handlerCommands,
  manifestCommands,
  referencedPaths,
} from "./check-repo-rules.mjs"

describe("tauri command registration", () => {
  it("reads the three lists", () => {
    assert.deepEqual(handlerCommands("x.invoke_handler(tauri::generate_handler![set_title, editor::editor_open])"), ["set_title", "editor_open"])
    assert.deepEqual(manifestCommands('AppManifest::new().commands(&["set_title", "editor_open"])'), ["set_title", "editor_open"])
    assert.deepEqual(capabilityCommands({ permissions: ["core:event:allow-listen", "allow-set-title", { identifier: "allow-editor-open" }] }), ["set_title", "editor_open"])
  })

  it("names each list a command is missing from", () => {
    assert.deepEqual(compareTauriCommands({ handler: ["a", "b"], manifest: ["a"], capability: ["a", "c"] }), [
      "tauri command b is missing from build.rs commands and capabilities/default.json allow-*",
      "tauri command c is missing from generate_handler! and build.rs commands",
    ])
    assert.deepEqual(compareTauriCommands({ handler: ["a"], manifest: ["a"], capability: ["a"] }), [])
  })
})

describe("instruction references", () => {
  it("collects paths and skips URLs, globs and placeholders", () => {
    assert.deepEqual(referencedPaths("see `src/a.ts:12`, `@/lib/x`, `https://x.y/z`, `packages/*`, `<repo>/dist`, `bun`"), ["src/a.ts", "src/lib/x"])
  })

  it("flags a missing path and a missing bun script", () => {
    const root = mkdtempSync(path.join(tmpdir(), "repo-rules-"))
    mkdirSync(path.join(root, "src"))
    writeFileSync(path.join(root, "src/here.ts"), "")
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: { build: "x" } }))
    writeFileSync(path.join(root, "AGENTS.md"), "`src/here.ts` `src/gone.ts` `session/new` `@scope/pkg` `bun run build` and `bun run nope`")
    assert.deepEqual(checkInstructionPaths(root, ["AGENTS.md"]), [
      "AGENTS.md names `src/gone.ts`, which does not exist",
      "AGENTS.md names `bun run nope`, which is not a package.json script",
    ])
  })
})
