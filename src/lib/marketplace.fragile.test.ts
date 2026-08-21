import { describe, expect, it } from "vitest"
import { normalizeMarketplaceTemplate } from "./marketplace"

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "tpl-1",
    name: "Template",
    category: "report",
    author_id: "user-1",
    initial_blocks: "[]",
    pdf_defaults: null,
    style_defaults: null,
    tags: "[]",
    ...overrides,
  }
}

describe("normalizeMarketplaceTemplate persisted JSON boundaries", () => {
  it("falls back when collection fields contain valid JSON of the wrong shape", () => {
    const template = normalizeMarketplaceTemplate(raw({
      initial_blocks: JSON.stringify({ type: "section" }),
      tags: JSON.stringify("not-an-array"),
    }))

    expect(template.initialBlocks).toEqual([])
    expect(template.tags).toEqual([])
  })

  it("rejects mixed-type tags rather than leaking corrupt values to UI consumers", () => {
    const template = normalizeMarketplaceTemplate(raw({
      tags: JSON.stringify(["valid", 42, null]),
    }))

    expect(template.tags).toEqual([])
  })

  it("drops non-object option payloads", () => {
    const template = normalizeMarketplaceTemplate(raw({
      pdf_defaults: JSON.stringify(["wide"]),
      style_defaults: JSON.stringify("decorative"),
    }))

    expect(template.pdfDefaults).toBeUndefined()
    expect(template.styleDefaults).toBeUndefined()
  })

  it("keeps valid decoded object and collection values", () => {
    const template = normalizeMarketplaceTemplate(raw({
      initial_blocks: [{ type: "section", data: { heading: "Intro" } }],
      pdf_defaults: { margin: "wide" },
      style_defaults: { section: { variant: "decorative" } },
      tags: ["report", "school"],
    }))

    expect(template.initialBlocks).toEqual([{ type: "section", data: { heading: "Intro" } }])
    expect(template.pdfDefaults).toEqual({ margin: "wide" })
    expect(template.styleDefaults).toEqual({ section: { variant: "decorative" } })
    expect(template.tags).toEqual(["report", "school"])
  })
})
