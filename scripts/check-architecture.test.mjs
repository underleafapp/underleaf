import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  extractImports,
  findCycles,
  FORBIDDEN_IMPORT_RULES,
  maskComments,
  reportAgainstBaseline,
  scanSourcePolicyViolations,
} from "./check-architecture.mjs"

describe("architecture import parsing", () => {
  it("marks type-only edges so runtime cycle checks can ignore them", () => {
    assert.deepEqual(extractImports([
      'import type { User } from "./auth"',
      'import { getSession } from "./session"',
      'export type { Session } from "./types"',
    ].join("\n")), [
      { specifier: "./auth", typeOnly: true },
      { specifier: "./session", typeOnly: false },
      { specifier: "./types", typeOnly: true },
    ])
  })
})

describe("architecture cycle detection", () => {
  it("reports each cycle once with a deterministic path", () => {
    const graph = new Map([
      ["a", ["b"]],
      ["b", ["a", "c"]],
      ["c", ["d"]],
      ["d", ["c"]],
    ])
    assert.deepEqual(findCycles(graph), [["a", "b"], ["c", "d"]])
  })

  it("does not mistake an acyclic graph for a cycle", () => {
    assert.deepEqual(findCycles(new Map([["a", ["b"]], ["b", []]])), [])
  })
})

describe("runtime-neutral contract boundaries", () => {
  it("keeps contracts independent from runtime and legacy layers", () => {
    const rule = FORBIDDEN_IMPORT_RULES.find((entry) => entry.from === "src/contracts")
    assert.ok(rule)
    assert.deepEqual(rule.to, [
      "src/components",
      "src/routes",
      "src/hooks",
      "src/editor",
      "src/lib",
      "src/types",
      "functions",
      "electron",
    ])
  })
})

describe("source glue policies", () => {
  it("masks comments without changing source line positions", () => {
    const source = [
      "// fetch('/ignored')",
      "/* getApiUrl('/ignored') */",
      "const value = fetch('/api')",
    ].join("\n")
    assert.equal(maskComments(source).split("\n")[0].trim(), "")
    assert.equal(maskComments(source).split("\n")[1].trim(), "")
    assert.equal(maskComments(source).split("\n")[2], "const value = fetch('/api')")
    assert.deepEqual(scanSourcePolicyViolations("src/legacy-transport.ts", source), [
      { file: "src/legacy-transport.ts", line: 3, rule: "browser-raw-fetch" },
    ])
  })

  it("allows approved browser adapters and excludes agent and generated migration sources", () => {
    const browserSource = "const value = fetch(getApiUrl('/api'))"
    assert.deepEqual(scanSourcePolicyViolations("src/lib/api-client.ts", browserSource), [])
    assert.deepEqual(scanSourcePolicyViolations("functions/api/agent/cloud-repository.ts", "const value = context.env.DB"), [])
    assert.deepEqual(scanSourcePolicyViolations("functions/api/admin/migrate-v2-content.ts", "const value = context.env.DB"), [])
    assert.deepEqual(scanSourcePolicyViolations("src/routeTree.gen.ts", browserSource), [])
    assert.deepEqual(scanSourcePolicyViolations("src/test/settings-test-harness.tsx", browserSource), [])
  })

  it("finds stringly Electron channels and direct server bindings", () => {
    assert.deepEqual(scanSourcePolicyViolations("electron/example.ts", [
      'ctx.send("run-output", payload)',
      "ctx.send(channel, payload)",
    ].join("\n")), [
      { file: "electron/example.ts", line: 1, rule: "electron-raw-ipc-channel" },
    ])
    assert.deepEqual(scanSourcePolicyViolations("functions/api/example.ts", [
      "const db = context.env.DB",
      "const { DATA_BUCKET } = env",
      "const bucket = env['DATA_BUCKET']",
      "const optional = context.env?.DB",
    ].join("\n")), [
      { file: "functions/api/example.ts", line: 1, rule: "server-direct-storage-binding" },
      { file: "functions/api/example.ts", line: 2, rule: "server-destructured-storage-binding" },
      { file: "functions/api/example.ts", line: 3, rule: "server-direct-storage-binding" },
      { file: "functions/api/example.ts", line: 4, rule: "server-direct-storage-binding" },
    ])
  })
})

describe("source glue ratchets", () => {
  const cleanReport = (sourcePolicyViolations) => ({
    moduleSizes: {},
    cycles: [],
    forbiddenImports: [],
    sourcePolicyViolations,
    packageFamilies: [],
  })

  it("permits line movement while preserving the checked-in per-file count", () => {
    const comparison = reportAgainstBaseline(cleanReport([
      { file: "src/legacy-transport.ts", line: 99, rule: "browser-raw-fetch" },
    ]), {
      defaultMaxLines: 500,
      sourcePolicyCounts: { "src/legacy-transport.ts": { "browser-raw-fetch": 1 } },
    })
    assert.equal(comparison.passed, true)
    assert.deepEqual(comparison.sourcePolicyRatchetViolations, [])
  })

  it("fails new files and increases in existing files", () => {
    const comparison = reportAgainstBaseline(cleanReport([
      { file: "src/legacy-transport.ts", line: 1, rule: "browser-raw-fetch" },
      { file: "src/legacy-transport.ts", line: 2, rule: "browser-raw-fetch" },
      { file: "src/new-transport.ts", line: 1, rule: "browser-get-api-url" },
    ]), {
      defaultMaxLines: 500,
      sourcePolicyCounts: { "src/legacy-transport.ts": { "browser-raw-fetch": 1 } },
    })
    assert.equal(comparison.passed, false)
    assert.deepEqual(comparison.sourcePolicyRatchetViolations, [
      "src/legacy-transport.ts added 1 browser-raw-fetch violation (1 -> 2)",
      "src/new-transport.ts has 1 new browser-get-api-url violation",
    ])
  })
})
