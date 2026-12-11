import { describe, expect, it } from "vitest"
import { applyVariablesToValue, buildVariableContext, resolveVariables } from "./variables"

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

  it("resolves user variables with dots, hyphens, and underscores", () => {
    const context = buildVariableContext(null, [
      { key: "author.name", value: "Alice Smith" },
      { key: "doc-version", value: "2.1.0" },
      { key: "org_id", value: "acme-corp" },
    ])
    expect(resolveVariables("By {{author.name}} (v{{doc-version}}, org: {{org_id}})", context))
      .toBe("By Alice Smith (v2.1.0, org: acme-corp)")
  })

  it("applyVariablesToValue replaces variables and preserves File and Blob instances", () => {
    const dummyFile = new File([new Uint8Array([1, 2, 3])], "test.png", { type: "image/png" })
    const value = [
      {
        id: "node-1",
        type: "p",
        children: [{ text: "Hello {{author.name}}!" }],
      },
      {
        id: "node-2",
        type: "img",
        url: "blob:preview",
        file: dummyFile,
        children: [{ text: "" }],
      },
    ]

    const result = applyVariablesToValue(value, [{ key: "author.name", value: "Bob" }])
    expect((result[0] as any).children[0].text).toBe("Hello Bob!")
    expect((result[1] as any).file).toBe(dummyFile)
  })
})
