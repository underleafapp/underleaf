import { describe, expect, it } from "vitest"
import { FORMAT_SPEC_SCHEMA } from "./format-spec"

describe("FORMAT_SPEC_SCHEMA", () => {
  it("accepts a spec with every rule group", () => {
    const spec = FORMAT_SPEC_SCHEMA.parse({
      id: "my-journal", name: "My journal", source: { url: "https://example.org/rules", retrieved: "2026-11-15" },
      page: { sizes: ["a4"], margin: { minMm: 20 }, columns: 2 },
      type: { fonts: ["lora"], fontSizePt: { min: 10, max: 12 }, lineHeight: { min: 1.4 } },
      length: { maxPages: 8, maxAbstractWords: 200, maxWords: 6000 },
      structure: { frontMatter: ["title", "abstract"], headings: ["Introduction"], bibliography: true, citationStyle: "ieee" },
      integrity: { noUnresolvedReferences: true, noLayoutOverflow: true, captions: true },
    })
    expect(spec.page?.columns).toBe(2)
  })

  it("accepts a spec with only an id and a name", () => {
    expect(FORMAT_SPEC_SCHEMA.safeParse({ id: "empty", name: "Empty" }).success).toBe(true)
  })

  it.each([
    ["a bad id", { id: "Bad Id", name: "x" }],
    ["an unknown group", { id: "x", name: "x", layout: {} }],
    ["an unknown rule", { id: "x", name: "x", page: { gutter: 3 } }],
    ["three columns", { id: "x", name: "x", page: { columns: 3 } }],
    ["an empty range", { id: "x", name: "x", type: { fontSizePt: {} } }],
    ["an inverted range", { id: "x", name: "x", type: { fontSizePt: { min: 12, max: 10 } } }],
    ["an empty margin rule", { id: "x", name: "x", page: { margin: {} } }],
    ["a zero page limit", { id: "x", name: "x", length: { maxPages: 0 } }],
    ["an unknown front matter field", { id: "x", name: "x", structure: { frontMatter: ["funding"] } }],
    ["a source without a date", { id: "x", name: "x", source: { url: "https://example.org" } }],
  ])("rejects %s", (_label, value) => {
    expect(FORMAT_SPEC_SCHEMA.safeParse(value).success).toBe(false)
  })
})
