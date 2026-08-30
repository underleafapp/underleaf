import { describe, expect, it } from "vitest"
import { buildVariableContext, resolveVariables } from "./variables"

describe("template variables", () => {
  it("resolves every repeated date token", () => {
    const context = buildVariableContext(null, [])
    const resolved = resolveVariables("{{currentDate:YYYY-YYYY}}", context)
    expect(resolved).not.toContain("{{currentDate")
    expect(resolved).toMatch(/^\d{4}-\d{4}$/)
  })

  it("leaves malformed date formats literal instead of aborting export", () => {
    const context = buildVariableContext(null, [])
    expect(resolveVariables("prefix {{currentDate:unknown-token}} suffix", context))
      .toBe("prefix {{currentDate:unknown-token}} suffix")
  })
})
