import { describe, expect, it } from "vitest"
import { createDiscovery } from "@underleaf/runtime-node/discovery"
import { capabilitySummary } from "./tools/discovery"

describe("capabilities", () => {
  it("lists operations without their schemas, so discovery does not fill a small model's context", () => {
    const manifest = createDiscovery().capabilities()
    const summary = capabilitySummary(manifest)
    expect(summary.operations.map((operation) => operation.id)).toEqual(manifest.operations.map((operation) => operation.id))
    expect(summary.operations.every((operation) => !("inputSchema" in operation))).toBe(true)
    expect(JSON.stringify(summary).length).toBeLessThan(12_000)
    expect(summary.next).toContain("operation {operationId}")
  })
})
