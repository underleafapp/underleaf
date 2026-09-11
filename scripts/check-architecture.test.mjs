import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { extractImports, findCycles, FORBIDDEN_IMPORT_RULES } from "./check-architecture.mjs"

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
