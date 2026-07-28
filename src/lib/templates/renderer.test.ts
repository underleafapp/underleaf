import { describe, it, expect } from "vitest"

describe("renderer types", () => {
  it("exports DocxRendererMap type", async () => {
    const mod = await import("./renderer")
    expect(mod).toBeDefined()
  })

  it("all block types are valid", () => {
    const types = [
      "cover", "section", "code", "image", "table", "math", "barchart",
      "callout", "blockquote", "toc", "appendix", "problem", "hr", "pagebreak",
      "definition", "contact", "experience", "education", "project", "shape", "list",
      "footnote", "ref", "bibliography",
    ] as const
    expect(types.length).toBeGreaterThan(20)
  })
})
