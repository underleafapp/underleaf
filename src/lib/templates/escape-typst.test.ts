import { describe, it, expect } from "vitest"
import { escapeTypst, esc, typstStr, normalizeColor, sanitizeLabel } from "./escape-typst"

describe("escapeTypst", () => {
  it("escapes backslash", () => {
    expect(escapeTypst("a\\b")).toBe("a\\\\b")
  })

  it("escapes brackets", () => {
    expect(escapeTypst("[hello]")).toBe("\\[hello\\]")
  })

  it("escapes hash", () => {
    expect(escapeTypst("#foo")).toBe("\\#foo")
  })

  it("escapes dollar sign", () => {
    expect(escapeTypst("$100")).toBe("\\$100")
  })

  it("escapes angle brackets", () => {
    expect(escapeTypst("<tag>")).toBe("\\<tag\\>")
  })

  it("escapes asterisk", () => {
    expect(escapeTypst("*bold*")).toBe("\\*bold\\*")
  })

  it("escapes underscore", () => {
    expect(escapeTypst("_italic_")).toBe("\\_italic\\_")
  })

  it("escapes at sign", () => {
    expect(escapeTypst("@mention")).toBe("\\@mention")
  })

  it("handles empty string", () => {
    expect(escapeTypst("")).toBe("")
  })

  it("handles string with no special chars", () => {
    expect(escapeTypst("hello world")).toBe("hello world")
  })

  it("handles multiple special chars", () => {
    expect(escapeTypst("#[$_*")).toBe("\\#\\[\\$\\_\\*")
  })
})

describe("esc", () => {
  it("escapes quotes in addition to normal escaping", () => {
    expect(esc('he said "hello"')).toBe('he said \\"hello\\"')
  })

  it("escapes brackets and quotes together", () => {
    expect(esc('[test] "ok"')).toBe('\\[test\\] \\"ok\\"')
  })
})

describe("typstStr", () => {
  it("wraps in brackets", () => {
    expect(typstStr("hello")).toBe("[hello]")
  })

  it("escapes content inside brackets", () => {
    expect(typstStr("#foo")).toBe("[\\#foo]")
  })
})

describe("normalizeColor", () => {
  it("passes through 6-digit hex", () => {
    expect(normalizeColor("#ff0000")).toBe("#ff0000")
  })

  it("lowercases 6-digit hex", () => {
    expect(normalizeColor("#FF0000")).toBe("#ff0000")
  })

  it("preserves 3-digit hex", () => {
    expect(normalizeColor("#f00")).toBe("#f00")
  })

  it("lowercases 3-digit hex", () => {
    expect(normalizeColor("#F00")).toBe("#f00")
  })

  it("accepts hex without the hash", () => {
    expect(normalizeColor("00ff00")).toBe("#00ff00")
  })

  it("trims whitespace", () => {
    expect(normalizeColor("  #0f0  ")).toBe("#0f0")
  })

  it("rejects invalid hex", () => {
    expect(normalizeColor("#zzzzzz")).toBeUndefined()
    expect(normalizeColor("#12345")).toBeUndefined()
    expect(normalizeColor("red")).toBeUndefined()
  })

  it("handles empty and nullish input", () => {
    expect(normalizeColor("")).toBeUndefined()
    expect(normalizeColor(null)).toBeUndefined()
    expect(normalizeColor(undefined)).toBeUndefined()
  })
})

describe("sanitizeLabel", () => {
  it("passes through valid label names", () => {
    expect(sanitizeLabel("sec:intro")).toBe("sec:intro")
    expect(sanitizeLabel("fig.1-a_b")).toBe("fig.1-a_b")
  })

  it("replaces invalid characters with dashes", () => {
    expect(sanitizeLabel("My Section!")).toBe("My-Section")
  })

  it("collapses and trims dashes", () => {
    expect(sanitizeLabel("a  b")).toBe("a-b")
    expect(sanitizeLabel("-a-b-")).toBe("a-b")
  })

  it("trims surrounding whitespace", () => {
    expect(sanitizeLabel("  sec:intro  ")).toBe("sec:intro")
  })

  it("returns empty string when nothing valid remains", () => {
    expect(sanitizeLabel("!!!")).toBe("")
    expect(sanitizeLabel("")).toBe("")
    expect(sanitizeLabel("   ")).toBe("")
    expect(sanitizeLabel(undefined as unknown as string)).toBe("")
  })
})
