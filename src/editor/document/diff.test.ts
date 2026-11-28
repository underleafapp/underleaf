import { describe, expect, it } from "vitest"

import { createDocumentDiff, diffInlineText, humanizeBlockType } from "./diff"

function paragraph(id: string, text: string) {
  return { id, type: "p", children: [{ text }] }
}

function documentData(overrides: Record<string, unknown> = {}) {
  return {
    content: [paragraph("one", "One"), paragraph("two", "Two")],
    title: "Draft",
    publishing: {},
    variables: [],
    ...overrides,
  }
}

describe("document diff", () => {
  it("matches blocks by stable id and identifies additions, removals, edits, and moves", () => {
    const result = createDocumentDiff(
      documentData({ content: [paragraph("two", "Changed two"), paragraph("three", "Three")] }),
      documentData(),
    )

    expect(result.valid).toBe(true)
    expect(result.summary).toEqual({ added: 1, removed: 1, modified: 1, moved: 1 })
    expect(result.changes.map((change) => [change.id, change.kind])).toEqual([
      ["two", "modified"],
      ["three", "added"],
      ["one", "removed"],
    ])
    expect(result.changes[0]?.moved).toBe(true)
    expect(result.changes[0]?.textDiff?.tokens).toEqual([
      { type: "added", text: "Changed two" },
      { type: "removed", text: "Two" },
    ])
  })

  it("reports metadata-only changes separately", () => {
    const result = createDocumentDiff(
      documentData({ title: "New title", publishing: { margin: "wide" }, variables: [{ key: "name", value: "Ada" }] }),
      documentData(),
    )

    expect(result.changes).toHaveLength(0)
    expect(result.metadataChanges.map((change) => change.field)).toEqual(["title", "publishing", "variables"])
    expect(result.hasChanges).toBe(true)
  })

  it("returns no changes for equivalent documents", () => {
    const result = createDocumentDiff(documentData(), documentData())
    expect(result.valid).toBe(true)
    expect(result.hasChanges).toBe(false)
    expect(result.changes).toEqual([])
  })

  it("produces deterministic inline word-level tokens", () => {
    expect(diffInlineText("hello world", "hello brave world").tokens).toEqual([
      { type: "equal", text: "hello " },
      { type: "added", text: "brave " },
      { type: "equal", text: "world" },
    ])
  })

  it("rejects malformed V2 content instead of diffing untrusted data", () => {
    const result = createDocumentDiff(documentData(), documentData({ content: [{ type: "p", children: [{ text: "missing id" }] }] }))
    expect(result.valid).toBe(false)
    expect(result.error).toContain("Snapshot is invalid")
  })

  it("humanizes Plate block types for clear non-slop labeling", () => {
    expect(humanizeBlockType("p")).toBe("Paragraph")
    expect(humanizeBlockType("h1")).toBe("Heading 1")
    expect(humanizeBlockType("code_block")).toBe("Code Block")
    expect(humanizeBlockType("table")).toBe("Table")
    expect(humanizeBlockType("callout")).toBe("Callout")
    expect(humanizeBlockType("pagebreak")).toBe("Page Break")
    expect(humanizeBlockType("barchart")).toBe("Chart")
    expect(humanizeBlockType("toString")).toBe("ToString")
    expect(humanizeBlockType("unknown_custom")).toBe("Unknown custom")
  })

  it("extracts nearest section heading context for changed blocks", () => {
    const heading = { id: "h1", type: "h1", children: [{ text: "System Architecture" }] }
    const result = createDocumentDiff(
      documentData({ content: [heading, paragraph("two", "Modified text in section")] }),
      documentData({ content: [heading, paragraph("two", "Old text in section")] }),
    )
    expect(result.changes[0]?.sectionHeading).toBe("System Architecture")
  })
})
