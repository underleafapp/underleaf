import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  checkInstructionPaths,
  compareEngineCommands,
  engineCommands,
  passedCommands,
  referencedPaths,
} from "./check-repo-rules.mjs"

describe("engine commands", () => {
  it("reads both lists", () => {
    assert.deepEqual(passedCommands('const ENGINE_COMMANDS = new Set([\n  "a_b", "c",\n])'), ["a_b", "c"])
    assert.deepEqual(engineCommands('match cmd {\n        "a_b" => x,\n        "c" => {\n'), ["a_b", "c"])
  })

  it("names a command the engine does not answer", () => {
    assert.deepEqual(compareEngineCommands({ passed: ["a", "b"], answered: ["a"] }), ["the app passes b to the engine, which does not answer it"])
    assert.deepEqual(compareEngineCommands({ passed: ["a"], answered: ["a", "z"] }), [])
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
    writeFileSync(path.join(root, "AGENTS.md"), [
      "`src/here.ts` `src/gone.ts` `session/new` `@scope/pkg`",
      "`dist/bundle-stats.json` `target/debug/underleaf-mcp` `src/generated/underleaf.wasm`",
      "`bun run build` and `bun run nope`",
    ].join("\n"))
    assert.deepEqual(checkInstructionPaths(root, ["AGENTS.md"]), [
      "AGENTS.md names `src/gone.ts`, which does not exist",
      "AGENTS.md names `bun run nope`, which is not a package.json script",
    ])
  })
})
