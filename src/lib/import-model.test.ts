import { describe, expect, it, vi } from "vitest"
import {
  MAX_IMPORT_ITEMS,
  MAX_IMPORT_PARAGRAPH_CHARS,
  MAX_IMPORT_TABLE_ROWS,
  parseImportItems,
  releaseImportPreviews,
  sanitizeImportText,
} from "./import-model"

describe("sanitizeImportText", () => {
  it("strips control characters but keeps newlines and tabs", () => {
    expect(sanitizeImportText("a\u0001b\u000Bc\nd\u007fe")).toBe("abc\nde")
  })

  it("truncates over the max length", () => {
    expect(sanitizeImportText("abcdef", 3)).toBe("abc")
  })

  it("does not trim", () => {
    expect(sanitizeImportText("  x  ")).toBe("  x  ")
  })
})

describe("releaseImportPreviews", () => {
  it("releases discarded previews but preserves adopted ones", () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL")
    const items = [
      { kind: "image", page: 1, confidence: "medium", x: 0, y: 0, width: 10, height: 10, preview: "blob:discard" } as const,
      { kind: "image", page: 1, confidence: "medium", x: 0, y: 0, width: 10, height: 10, preview: "blob:keep" } as const,
    ]
    releaseImportPreviews(items, new Set(["blob:keep"]))
    expect(revoke).toHaveBeenCalledWith("blob:discard")
    expect(revoke).not.toHaveBeenCalledWith("blob:keep")
    revoke.mockRestore()
  })
})

describe("parseImportItems", () => {
  it("returns an empty model for an empty array", () => {
    const result = parseImportItems([])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.items).toEqual([])
  })

  it("defaults page, confidence, and engine", () => {
    const result = parseImportItems([{ kind: "paragraph", text: "hello" }])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.items).toEqual([
        { kind: "paragraph", text: "hello", page: 1, confidence: "medium" },
      ])
    }
  })

  it("preserves provided page, confidence, engine, and heading level", () => {
    const result = parseImportItems([
      { kind: "heading", text: "Intro", level: "2", page: "3", confidence: "low", engine: "vision" },
    ])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.items[0]).toEqual({
        kind: "heading",
        text: "Intro",
        level: 2,
        page: 3,
        confidence: "low",
        engine: "vision",
      })
    }
  })

  it("rejects non-arrays", () => {
    expect(parseImportItems({}).ok).toBe(false)
    expect(parseImportItems("nope").ok).toBe(false)
    expect(parseImportItems(42).ok).toBe(false)
  })

  it("rejects non-object items", () => {
    const result = parseImportItems(["nope"])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("item 1 must be an object")
  })

  it("rejects unknown kinds", () => {
    const result = parseImportItems([{ kind: "figure", text: "x" }])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("invalid 'kind'")
  })

  it("rejects invalid page values", () => {
    for (const page of [0, -1, 1.5, "abc", 10_001]) {
      const result = parseImportItems([{ kind: "hr", page }])
      expect(result.ok).toBe(false)
    }
  })

  it("rejects invalid confidence and engine values", () => {
    expect(parseImportItems([{ kind: "hr", confidence: "sure" }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "hr", engine: "magic" }]).ok).toBe(false)
  })

  it("requires paragraph text to be a string", () => {
    expect(parseImportItems([{ kind: "paragraph" }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "paragraph", text: 42 }]).ok).toBe(false)
  })

  it("rejects paragraph text over the cap", () => {
    const result = parseImportItems([{ kind: "paragraph", text: "x".repeat(MAX_IMPORT_PARAGRAPH_CHARS + 1) }])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(`exceeds ${MAX_IMPORT_PARAGRAPH_CHARS}`)
  })

  it("sanitizes control characters in parsed text", () => {
    const result = parseImportItems([{ kind: "paragraph", text: "a\u0001b" }])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.items[0].kind === "paragraph" && result.items[0].text).toBe("ab")
  })

  it("validates heading levels with coercion and bounds", () => {
    const ok = parseImportItems([{ kind: "heading", text: "H", level: "2" }])
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.items[0]).toMatchObject({ level: 2 })
    expect(parseImportItems([{ kind: "heading", text: "H", level: 7 }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "heading", text: "H", level: 0 }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "heading", text: "H", level: "3.5" }]).ok).toBe(false)
  })

  it("parses lists with boolean coercion and item validation", () => {
    const result = parseImportItems([{ kind: "list", ordered: "true", items: ["a", "b"] }])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.items[0]).toMatchObject({ ordered: true, items: ["a", "b"] })
    expect(parseImportItems([{ kind: "list", ordered: "yes", items: [] }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "list", ordered: false, items: "a" }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "list", ordered: false, items: [1] }]).ok).toBe(false)
    const numbered = parseImportItems([{ kind: "list", ordered: true, start: 3, items: ["c"] }])
    expect(numbered.ok).toBe(true)
    if (numbered.ok) expect(numbered.items[0]).toMatchObject({ start: 3 })
  })

  it("parses code with an optional language", () => {
    const result = parseImportItems([{ kind: "code", code: "x = 1", language: "python" }])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.items[0]).toMatchObject({ code: "x = 1", language: "python" })
    const bare = parseImportItems([{ kind: "code", code: "x" }])
    expect(bare.ok).toBe(true)
    if (bare.ok) expect(bare.items[0]).toMatchObject({ code: "x" })
    expect(parseImportItems([{ kind: "code" }]).ok).toBe(false)
  })

  it("parses math with boolean coercion", () => {
    const result = parseImportItems([{ kind: "math", expression: "x^2", display: "false" }])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.items[0]).toMatchObject({ expression: "x^2", display: false })
    expect(parseImportItems([{ kind: "math", expression: "x", display: "maybe" }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "math" }]).ok).toBe(false)
  })

  it("validates table shape and limits", () => {
    const ok = parseImportItems([{ kind: "table", headers: ["a", "b"], rows: [["1", "2"]] }])
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.items[0]).toMatchObject({ headers: ["a", "b"], rows: [["1", "2"]] })

    const empty = parseImportItems([{ kind: "table" }])
    expect(empty.ok).toBe(true)
    if (empty.ok) expect(empty.items[0]).toMatchObject({ headers: [], rows: [] })

    const tooWideHeader = parseImportItems([{ kind: "table", headers: Array.from({ length: 31 }, () => "h") }])
    expect(tooWideHeader.ok).toBe(false)

    const tooWideRow = parseImportItems([{ kind: "table", rows: [Array.from({ length: 31 }, () => "c")] }])
    expect(tooWideRow.ok).toBe(false)

    const tooManyRows = parseImportItems([
      { kind: "table", rows: Array.from({ length: MAX_IMPORT_TABLE_ROWS + 1 }, () => ["c"]) },
    ])
    expect(tooManyRows.ok).toBe(false)

    const longCell = parseImportItems([{ kind: "table", rows: [["x".repeat(501)]] }])
    expect(longCell.ok).toBe(false)

    const nonArrayRow = parseImportItems([{ kind: "table", rows: ["a"] }])
    expect(nonArrayRow.ok).toBe(false)
    const nonStringCell = parseImportItems([{ kind: "table", rows: [[1]] }])
    expect(nonStringCell.ok).toBe(false)
  })

  it("parses image regions with numeric coercion", () => {
    const result = parseImportItems([
      { kind: "image", x: "10", y: 20, width: "30", height: 40, caption: "Fig 1" },
    ])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.items[0]).toMatchObject({ x: 10, y: 20, width: 30, height: 40, caption: "Fig 1" })
    }
    expect(parseImportItems([{ kind: "image", x: -1 }]).ok).toBe(false)
    expect(parseImportItems([{ kind: "image", width: "wide" }]).ok).toBe(false)
  })

  it("parses blockquote, hr, and pagebreak minima", () => {
    const result = parseImportItems([
      { kind: "blockquote", text: "hi" },
      { kind: "hr" },
      { kind: "pagebreak" },
    ])
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.items.map((i) => i.kind)).toEqual(["blockquote", "hr", "pagebreak"])
    }
    expect(parseImportItems([{ kind: "blockquote" }]).ok).toBe(false)
  })

  it("rejects too many items", () => {
    const result = parseImportItems(Array.from({ length: MAX_IMPORT_ITEMS + 1 }, () => ({ kind: "hr" })))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("too many items")
  })

  it("rejects oversized serialized models", () => {
    const result = parseImportItems(
      Array.from({ length: 15 }, (_, i) => ({ kind: "paragraph", text: `p${i}` + "x".repeat(18_000) })),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("exceeds")
  })
})
