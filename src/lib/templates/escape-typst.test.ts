import { describe, it, expect } from "vitest"
import { escapeTypst, esc, typstStr } from "./escape-typst"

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
