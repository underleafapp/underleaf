import { describe, expect, it } from "vitest"
import { commentText, escapeLatex, guardStart, pdfString, safeHref, safeKey } from "./escape"

describe("escapeLatex", () => {
  it.each([
    ["&", "\\&"], ["%", "\\%"], ["$", "\\$"], ["#", "\\#"], ["_", "\\_"], ["{", "\\{"], ["}", "\\}"],
    ["~", "\\textasciitilde{}"], ["^", "\\textasciicircum{}"], ["\\", "\\textbackslash{}"],
    ["<", "\\textless{}"], [">", "\\textgreater{}"], ["|", "\\textbar{}"], ["`", "\\textasciigrave{}"],
  ])("escapes %s", (input, expected) => {
    expect(escapeLatex(input)).toBe(expected)
  })

  it("escapes every special in one string", () => {
    expect(escapeLatex("50% of $5 & #1_a {b} ~x^2 \\n")).toBe("50\\% of \\$5 \\& \\#1\\_a \\{b\\} \\textasciitilde{}x\\textasciicircum{}2 \\textbackslash{}n")
  })

  it("keeps a backslash from forming a command with the next letters", () => {
    expect(escapeLatex("\\input{/etc/passwd}")).toBe("\\textbackslash{}input\\{/etc/passwd\\}")
    expect(escapeLatex("\\\\")).toBe("\\textbackslash{}\\textbackslash{}")
  })

  it("writes straight quotes as TeX quotes and keeps typed dashes literal", () => {
    expect(escapeLatex('say "hi" now')).toBe("say ``hi'' now")
    expect(escapeLatex("a -- b --- c")).toBe("a -{}- b -{}-{}- c")
    expect(escapeLatex("it''s")).toBe("it'{}'s")
  })

  it("maps spaces, newlines, controls and a few symbols", () => {
    expect(escapeLatex("a\u00a0b")).toBe("a~b")
    expect(escapeLatex("a\nb")).toBe("a\\newline{}b")
    expect(escapeLatex("a\nb", { singleLine: true })).toBe("a b")
    expect(escapeLatex("a\u0000b\u200bc")).toBe("abc")
    expect(escapeLatex("x \u2264 y")).toBe("x \\ensuremath{\\leq} y")
  })

  it("never lets a special character through, for any mix of them", () => {
    const alphabet = ["\\", "{", "}", "$", "&", "%", "#", "_", "^", "~", "<", ">", "|", "`", '"', "'", "-", "[", "]", "*", "\n", " ", "a", "\u2264", "\ufeff"]
    let seed = 7
    const next = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed }
    const known = /\\textbackslash\{\}|\\textasciitilde\{\}|\\textasciicircum\{\}|\\textless\{\}|\\textgreater\{\}|\\textbar\{\}|\\textasciigrave\{\}|\\newline\{\}|\\ensuremath\{\\leq\}|\\[{}$&%#_]|-\{\}|'\{\}/g
    for (let round = 0; round < 400; round += 1) {
      const input = Array.from({ length: 1 + (next() % 24) }, () => alphabet[next() % alphabet.length]).join("")
      const output = escapeLatex(input)
      const stripped = output.replace(known, "")
      expect(stripped, `input ${JSON.stringify(input)} gave ${output}`).not.toMatch(/[\\{}$&%#_^~]/)
    }
  })
})

describe("helpers", () => {
  it("guards text that an optional argument or star would swallow", () => {
    expect(guardStart("[x] y")).toBe("{}[x] y")
    expect(guardStart("*bold")).toBe("{}*bold")
    expect(guardStart("plain")).toBe("plain")
  })

  it("keeps comment text on one line", () => {
    expect(commentText("a\nb\r\nc")).toBe("a b c")
    expect(commentText("x".repeat(500))).toHaveLength(300)
  })

  it("strips characters a PDF string argument cannot hold", () => {
    expect(pdfString("A_{b} & 50% \\x")).toBe("Ab 50 x")
  })

  it("accepts http, https and mailto links only", () => {
    expect(safeHref("https://example.org/a_b?x=1&y=2#top")).toBe("https://example.org/a\\_b?x=1\\&y=2\\#top")
    expect(safeHref("mailto:a@b.org")).toBe("mailto:a@b.org")
    expect(safeHref("javascript:alert(1)")).toBeUndefined()
    expect(safeHref("file:///etc/passwd")).toBeUndefined()
    expect(safeHref("https://x.org/a b{c}")).toBe("https://x.org/a%20b%7Bc%7D".replace(/%/g, "\\%"))
  })

  it("makes keys safe for labels and citations", () => {
    expect(safeKey("a b%c#d")).toBe("a-b-c-d")
    expect(safeKey("%%%")).toBe("---")
    expect(safeKey("smith:2020_a")).toBe("smith:2020_a")
  })
})
