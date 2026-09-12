import { describe, expect, it } from "vitest"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, migrateDocumentToCurrent, stripEditorGeneratedTrailingParagraph } from "./migration"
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

  it("normalizes legacy equation nodes and alternative property keys", () => {
    const migrated = migrateDocumentToCurrent({
      ...base,
      content: [
        { id: "eq-children", type: "equation", children: [{ text: "E = mc^2" }] },
        { id: "eq-alias", type: "math", equation: "x + y = z", children: [] },
        { id: "inline-eq", type: "inline_equation", formula: "a^2 + b^2 = c^2", children: [{ text: "" }] },
        { id: "valid-eq", type: "equation", texExpression: "\\int_0^1 x dx", children: [{ text: "" }] },
      ],
    })

    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(migrated)
    expect(parsed.content[0]).toMatchObject({
      id: "eq-children",
      type: "equation",
      texExpression: "E = mc^2",
      children: [{ text: "" }],
    })
    expect(parsed.content[1]).toMatchObject({
      id: "eq-alias",
      type: "equation",
      texExpression: "x + y = z",
      children: [{ text: "" }],
    })
    expect(parsed.content[2]).toMatchObject({
      id: "inline-eq",
      type: "inline_equation",
      texExpression: "a^2 + b^2 = c^2",
      children: [{ text: "" }],
    })
    expect(parsed.content[3]).toMatchObject({
      id: "valid-eq",
      type: "equation",
      texExpression: "\\int_0^1 x dx",
      children: [{ text: "" }],
    })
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

  it("does not downgrade documents from a newer schema revision", () => {
    const future = {
      ...base,
      schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION + 1,
      content: [{ id: "future-paragraph", type: "p", children: [{ text: "Kept intact" }] }],
      futureOnlyField: { preserve: true },
    }

    const migrated = migrateDocumentToCurrent(future)

    expect(migrated).toEqual(future)
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(migrated).success).toBe(false)
  })

  it("normalizes media string captions to Plate text node arrays and strips empty captions", () => {
    const source = {
      ...base,
      content: [
        { id: "img-str", type: "img", url: "https://example.com/a.png", caption: "Diagram A", children: [{ text: "" }] },
        { id: "img-empty", type: "img", url: "https://example.com/b.png", caption: "   ", children: [{ text: "" }] },
        { id: "img-valid", type: "img", url: "https://example.com/c.png", caption: [{ text: "Valid" }], children: [{ text: "" }] },
        { id: "vid-str", type: "video", url: "https://example.com/v.mp4", caption: "Video 1", children: [{ text: "" }] },
        { id: "file-empty-arr", type: "file", url: "https://example.com/doc.pdf", caption: [], children: [{ text: "" }] },
      ],
    }

    const migrated = migrateDocumentToCurrent(source)
    const parsed = UNDERLEAF_DOCUMENT_SCHEMA.parse(migrated)

    expect(parsed.content[0]).toMatchObject({ id: "img-str", type: "img", caption: [{ text: "Diagram A" }] })
    expect(parsed.content[1]).toMatchObject({ id: "img-empty", type: "img" })
    expect((parsed.content[1] as any).caption).toBeUndefined()
    expect(parsed.content[2]).toMatchObject({ id: "img-valid", type: "img", caption: [{ text: "Valid" }] })
    expect(parsed.content[3]).toMatchObject({ id: "vid-str", type: "video", caption: [{ text: "Video 1" }] })
    expect(parsed.content[4]).toMatchObject({ id: "file-empty-arr", type: "file" })
    expect((parsed.content[4] as any).caption).toBeUndefined()
  })

  it("strips only an editor-generated trailing paragraph during reconciliation", () => {
    const expected = [{ id: "content", type: "p", children: [{ text: "Content" }] }]
    const generatedTrailing = { id: "fresh-trailing-id", type: "p", children: [{ text: "" }] }
    const intentionalTrailing = { id: "intentional-empty", type: "p", children: [{ text: "" }] }

    expect(stripEditorGeneratedTrailingParagraph([...expected, generatedTrailing], expected)).toEqual(expected)
    expect(stripEditorGeneratedTrailingParagraph([...expected, intentionalTrailing], [...expected, intentionalTrailing])).toEqual([
      ...expected,
      intentionalTrailing,
    ])
  })
})
