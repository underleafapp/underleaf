import { describe, expect, it } from "vitest"
import { normalizeMarketplaceTemplate } from "./marketplace"

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "tpl-1",
    name: "Template",
    category: "report",
    author_id: "user-1",
    content: "[]",
    pdf_defaults: null,
    style_defaults: null,
    tags: "[]",
    ...overrides,
  }
}

describe("normalizeMarketplaceTemplate persisted JSON boundaries", () => {
  it("falls back when collection fields contain valid JSON of the wrong shape", () => {
    const template = normalizeMarketplaceTemplate(raw({
    content: JSON.stringify({ type: "section" }),
      tags: JSON.stringify("not-an-array"),
    }))

    expect(template.content).toEqual([])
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
    content: [{ id: "intro", type: "p", children: [{ text: "Intro" }] }],
      pdf_defaults: { margin: "wide" },
      style_defaults: { section: { variant: "decorative" } },
      tags: ["report", "school"],
    }))

    expect(template.content).toEqual([{ id: "intro", type: "p", children: [{ text: "Intro" }] }])
    expect(template.pdfDefaults).toEqual({ margin: "wide" })
    expect(template.styleDefaults).toEqual({ section: { variant: "decorative" } })
    expect(template.tags).toEqual(["report", "school"])
  })
})
