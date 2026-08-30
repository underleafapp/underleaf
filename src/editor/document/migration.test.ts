import { describe, expect, it } from "vitest"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, migrateDocumentToCurrent } from "./migration"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"

const base = {
  version: 2,
  id: "migration-doc",
  title: "Migration fixture",
  createdAt: "2026-08-30T00:00:00.000Z",
  updatedAt: "2026-08-30T00:00:00.000Z",
}

describe("V2 schema revision migration", () => {
  it("normalizes aliases and preserves editable custom node data", () => {
    const source = {
      ...base,
      content: [
        { id: "paragraph", type: "paragraph", children: [{ text: "Text" }] },
        { id: "chart", type: "chart", labels: ["A"], datasets: [{ label: "Series", data: [1] }], children: [{ text: "" }] },
        { id: "drawing", type: "drawing", caption: "Sketch", strokes: [{ id: 1, pen: "pen", color: "#111", size: 4, opacity: 1, points: [[0, 0, 1]] }], children: [{ text: "" }] },
        { id: "mermaid", type: "mermaid", source: "flowchart LR\nA-->B", children: [{ text: "" }] },
      ],
    }

    const migrated = migrateDocumentToCurrent(source)
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(migrated)

    expect(parsed.schemaRevision).toBe(CURRENT_DOCUMENT_SCHEMA_REVISION)
    expect(parsed.content.map((node) => node.type)).toEqual(["p", "barchart", "drawing", "mermaid"])
    expect(parsed.content[2]).toMatchObject({ caption: "Sketch", strokes: source.content[2].strokes })
    expect(parsed.content[3]).toMatchObject({ source: "flowchart LR\nA-->B" })
  })

  it("converts retired academic blocks to canonical callouts", () => {
    const migrated = migrateDocumentToCurrent({
      ...base,
      content: [
        {
          id: "problem",
          type: "problem",
          number: "1",
          children: [
            { type: "problem_question", children: [{ type: "p", children: [{ text: "Find x" }] }] },
            { type: "problem_solution", children: [{ type: "p", children: [{ text: "x = 4" }] }] },
          ],
        },
        { id: "definition", type: "definition", title: "Vector", definition: "A directed quantity", children: [] },
      ],
    })

    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(migrated)
    expect(parsed.content[0]).toMatchObject({ id: "problem", type: "callout", variant: "note" })
    expect(parsed.content[1]).toMatchObject({ id: "definition", type: "callout", variant: "info" })
    expect(JSON.stringify(parsed.content[0])).toContain("Problem 1")
    expect(JSON.stringify(parsed.content[0])).toContain("Solution")
    expect(JSON.stringify(parsed.content[1])).toContain("Vector")
    expect(JSON.stringify(parsed.content[1])).toContain("A directed quantity")
  })

  it("is idempotent and leaves malformed nodes for strict validation", () => {
    const once = migrateDocumentToCurrent({
      ...base,
      content: [{ id: "bad", type: "p", children: [{ children: "not a node" }] }],
    })
    const twice = migrateDocumentToCurrent(once)

    expect(twice).toEqual(once)
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(once).success).toBe(false)
  })
})
