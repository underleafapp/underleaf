import { describe, expect, it } from "vitest"
import { formatAgentCompileDiagnostics } from "./agent-compile-diagnostics"
describe("agent compile feedback", () => {
  it("preserves actual errors and node identities instead of object coercion", () => {
    expect(formatAgentCompileDiagnostics({ success: false, error: "Typst failed", diagnostics: [{ severity: "error", message: "Unknown variable", blockId: "eq-1" }] })).toEqual(["Typst failed", "error: Unknown variable [node eq-1]"])
  })
  it("does not lose a failure when diagnostics is an empty array", () => {
    expect(formatAgentCompileDiagnostics({ success: false, error: "Engine unavailable", diagnostics: [] })).toEqual(["Engine unavailable"])
  })
  it("bounds feedback to the request schema", () => {
    const result = formatAgentCompileDiagnostics({ success: false, diagnostics: Array.from({ length: 120 }, (_, i) => `${i}:` + "x".repeat(12_000)) })
    expect(result).toHaveLength(100)
    expect(result.every((message) => message.length <= 10_000)).toBe(true)
  })
})
