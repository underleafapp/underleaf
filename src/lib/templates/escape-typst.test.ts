import { describe, it, expect } from "vitest"
import { escapeTypst, escapeTypstString, esc, typstStr, sanitizeLabel, sanitizeTypstText, normalizeColor, normalizeTypstUrl } from "./escape-typst"

describe("escapeTypst", () => {
  it("escapes all Typst-special characters", () => {
    expect(escapeTypst("# heading")).toBe("\\# heading")
    expect(escapeTypst("$x$")).toBe("\\$x\\$")
    expect(escapeTypst("[bracket]")).toBe("\\[bracket\\]")
    expect(escapeTypst("<tag>")).toBe("\\<tag\\>")
    expect(escapeTypst("*bold*")).toBe("\\*bold\\*")
    expect(escapeTypst("_under_")).toBe("\\_under\\_")
    expect(escapeTypst("@ref")).toBe("\\@ref")
    expect(escapeTypst("back\\slash")).toBe("back\\\\slash")
  })

  it("escapes backslash and preserves escaped specials as legal Typst escapes", () => {
    expect(escapeTypst("\\#")).toBe("\\#")
    expect(escapeTypst("\\$")).toBe("\\$")
  })

  it("leaves plain text unchanged", () => {
    expect(escapeTypst("hello world")).toBe("hello world")
    expect(escapeTypst("12345")).toBe("12345")
    expect(escapeTypst("")).toBe("")
  })

  it("escapes every special char in a mixed string", () => {
    const input = `# heading [with] $math$ <html> *emph* _under_ @ref \\backslash`
    const result = escapeTypst(input)
    expect(result).toContain("\\#")
    expect(result).toContain("\\[")
    expect(result).toContain("\\]")
    expect(result).toContain("\\$")
    expect(result).toContain("\\<")
    expect(result).toContain("\\>")
    expect(result).toContain("\\*")
    expect(result).toContain("\\_")
    expect(result).toContain("\\@")
    expect(result).toContain("\\\\")
  })

  it("removes control and replacement characters that Typst rejects", () => {
    expect(sanitizeTypstText("a\u0000b\u000bc\uFFFDd\te\nf")).toBe("abcd\te\nf")
    expect(escapeTypst("a\u0000b\uFFFD")).toBe("ab")
  })

  it("escapes backslashes and quotes in Typst strings", () => {
    expect(escapeTypstString(`a\\b\"c`)).toBe(`a\\\\b\\\"c`)
  })

  it("escapes // to avoid commenting out following markup", () => {
    expect(escapeTypst("hello // world")).toBe("hello \\/\\/ world")
    expect(escapeTypst("// comment")).toBe("\\/\\/ comment")
  })

  it("escapes literal slashes so dismissed slash commands stay text", () => {
    expect(escapeTypst("/")).toBe("\\/")
    expect(escapeTypst("line\n/ ")).toBe("line\n\\/ ")
    expect(escapeTypst("path/to")).toBe("path\\/to")
  })

  it("escapes leading heading and list markers to keep editor text literal", () => {
    expect(escapeTypst("= Heading")).toBe("\\= Heading")
    expect(escapeTypst("line 1\n= heading 2")).toBe("line 1\n\\= heading 2")
    expect(escapeTypst("- not a list\n+ not a list")).toBe("\\- not a list\n\\+ not a list")
    expect(escapeTypst("a = b")).toBe("a = b")
  })
})

describe("esc", () => {
  it("escapes Typst characters plus double quotes", () => {
    expect(esc('say "hi"')).toBe('say \\"hi\\"')
    expect(esc("#title")).toBe("\\#title")
  })

  it("escapes both backslash and quote correctly", () => {
    expect(esc('path\\to"file"')).toBe('path\\\\to\\"file\\"')
  })

  it("leaves plain text unchanged", () => {
    expect(esc("no specials here")).toBe("no specials here")
  })
})

describe("typstStr", () => {
  it("wraps an escaped string in Typst content brackets", () => {
    expect(typstStr("hello")).toBe("[hello]")
  })

  it("escapes special chars inside the brackets", () => {
    expect(typstStr("#title")).toBe("[\\#title]")
    expect(typstStr('quote "this"')).toBe('[quote \\"this\\"]')
  })
})

describe("sanitizeLabel", () => {
  it("strips characters that are invalid in Typst labels", () => {
    expect(sanitizeLabel("Hello World")).toBe("Hello-World")
    expect(sanitizeLabel("foo bar baz")).toBe("foo-bar-baz")
  })

  it("collapses multiple separators into a single dash", () => {
    expect(sanitizeLabel("foo   bar")).toBe("foo-bar")
    expect(sanitizeLabel("foo---bar")).toBe("foo-bar")
    expect(sanitizeLabel("foo !@# bar")).toBe("foo-bar")
  })

  it("trims leading and trailing dashes", () => {
    expect(sanitizeLabel("---leading")).toBe("leading")
    expect(sanitizeLabel("trailing---")).toBe("trailing")
    expect(sanitizeLabel("---both---")).toBe("both")
  })

  it("preserves valid label characters", () => {
    expect(sanitizeLabel("valid.label:1_0")).toBe("valid.label:1_0")
    expect(sanitizeLabel("Section1.2.3")).toBe("Section1.2.3")
  })

  it("returns empty string for null/undefined/whitespace input", () => {
    expect(sanitizeLabel(null as unknown as string)).toBe("")
    expect(sanitizeLabel(undefined as unknown as string)).toBe("")
    expect(sanitizeLabel("   ")).toBe("")
    expect(sanitizeLabel("---")).toBe("")
  })

  it("handles mixed valid and invalid characters", () => {
    expect(sanitizeLabel("Section 1: Introduction!")).toBe("Section-1:-Introduction")
  })
})

describe("normalizeColor", () => {
  it("normalizes valid 3-digit hex colors to lowercase with #", () => {
    expect(normalizeColor("#FFF")).toBe("#fff")
    expect(normalizeColor("abc")).toBe("#abc")
    expect(normalizeColor("#AbC")).toBe("#abc")
  })

  it("normalizes valid 6-digit hex colors to lowercase with #", () => {
    expect(normalizeColor("#FF0000")).toBe("#ff0000")
    expect(normalizeColor("00ff00")).toBe("#00ff00")
    expect(normalizeColor("#AbCdEf")).toBe("#abcdef")
  })

  it("returns undefined for empty or null input", () => {
    expect(normalizeColor(undefined)).toBeUndefined()
    expect(normalizeColor(null)).toBeUndefined()
    expect(normalizeColor("")).toBeUndefined()
    expect(normalizeColor("   ")).toBeUndefined()
  })

  it("returns undefined for invalid hex strings", () => {
    expect(normalizeColor("#FF")).toBeUndefined()
    expect(normalizeColor("#FFFF")).toBeUndefined()
    expect(normalizeColor("#FFFFFFF")).toBeUndefined()
    expect(normalizeColor("not-a-color")).toBeUndefined()
    expect(normalizeColor("#GGG")).toBeUndefined()
    expect(normalizeColor("rgb(0,0,0)")).toBe("#000000")
  })

  it("trims whitespace before validating", () => {
    expect(normalizeColor("  #FFF  ")).toBe("#fff")
    expect(normalizeColor("  abc  ")).toBe("#abc")
  })

  it("strips a leading # before re-adding it", () => {
    expect(normalizeColor("#fff")).toBe("#fff")
    expect(normalizeColor("fff")).toBe("#fff")
  })

  it("rejects malformed hex and accepts 8-digit alpha colors", () => {
    expect(normalizeColor("#FFFF")).toBeUndefined()
    expect(normalizeColor("#FFFFFFFF")).toBe("#ffffffff")
    expect(normalizeColor("1234")).toBeUndefined()
  })

  it("rejects hex with non-hex characters mixed in", () => {
    expect(normalizeColor("#ff0g0")).toBeUndefined()
    expect(normalizeColor("gggggg")).toBeUndefined()
  })

  it("accepts mixed-case and normalizes to lowercase", () => {
    expect(normalizeColor("aBcDeF")).toBe("#abcdef")
    expect(normalizeColor("#Aa0")).toBe("#aa0")
  })
})

describe("escapeTypst — order-sensitivity & unicode", () => {
  it("does not double-escape an already-escaped backslash", () => {
    expect(escapeTypst("\\#")).toBe("\\#")
    // The "\" inserted by escaping "#" must not be re-escaped later
    expect(escapeTypst("#")).toBe("\\#")
  })

  it("escapes a string composed entirely of special characters", () => {
    expect(escapeTypst("#$[]<>*_@\\")).toBe("\\#\\$\\[\\]\\<\\>\\*\\_\\@\\\\")
  })

  it("preserves non-ASCII / unicode text verbatim", () => {
    expect(escapeTypst("café — naïve")).toBe("café — naïve")
    expect(escapeTypst("日本語")).toBe("日本語")
    expect(escapeTypst("α β γ")).toBe("α β γ")
  })

  it("handles newlines and tabs without escaping them", () => {
    expect(escapeTypst("line1\nline2")).toBe("line1\nline2")
    expect(escapeTypst("a\tb")).toBe("a\tb")
  })

  it("escapes each special char exactly once when repeated", () => {
    expect(escapeTypst("###")).toBe("\\#\\#\\#")
    expect(escapeTypst("___")).toBe("\\_\\_\\_")
  })

  it("escapes special characters adjacent to each other", () => {
    expect(escapeTypst("#*_<>")).toBe("\\#\\*\\_\\<\\>")
  })
})

describe("esc — additional edges", () => {
  it("escapes quotes that appear adjacent to other specials", () => {
    expect(esc('"#')).toBe('\\"\\#')
    expect(esc('"_"')).toBe('\\"\\_\\"')
  })

  it("handles a string with only a quote", () => {
    expect(esc('"')).toBe('\\"')
  })

  it("handles a string with only a backslash", () => {
    expect(esc("\\")).toBe("\\\\")
  })

  it("escapes mixed backslash-quote sequences correctly", () => {
    expect(esc('\\"')).toBe('\\\\\\"')
  })
})

describe("typstStr — additional edges", () => {
  it("wraps and escapes a string with both brackets and quotes", () => {
    expect(typstStr('[say "hi"]')).toBe('[\\[say \\"hi\\"\\]]')
  })

  it("wraps an empty string", () => {
    expect(typstStr("")).toBe("[]")
  })

  it("preserves unicode inside brackets without escaping", () => {
    expect(typstStr("café")).toBe("[café]")
  })
})

describe("sanitizeLabel — additional edges", () => {
  it("treats each invalid char group as one separator", () => {
    expect(sanitizeLabel("a+b*c")).toBe("a-b-c")
    expect(sanitizeLabel("a   !@#$   b")).toBe("a-b")
  })

  it("preserves dots, colons, and underscores (valid label chars)", () => {
    expect(sanitizeLabel("fig_1.2:note")).toBe("fig_1.2:note")
  })

  it("handles an all-invalid-char input", () => {
    expect(sanitizeLabel("!!!")).toBe("")
    expect(sanitizeLabel("   !!!   ")).toBe("")
  })

  it("handles a single valid character", () => {
    expect(sanitizeLabel("x")).toBe("x")
    expect(sanitizeLabel(".")).toBe(".")
  })

  it("collapses separators before and after valid content", () => {
    expect(sanitizeLabel("---a---b---")).toBe("a-b")
  })

  it("preserves digits and mixed case", () => {
    expect(sanitizeLabel("Step 2: A")).toBe("Step-2:-A")
  })
})

describe("normalizeColor — additional edges", () => {
  it("returns undefined for numeric and object input", () => {
    expect(normalizeColor(123 as unknown as string)).toBeUndefined()
    expect(normalizeColor({} as unknown as string)).toBeUndefined()
  })

  it("returns undefined for a # with no hex digits", () => {
    expect(normalizeColor("#")).toBeUndefined()
    expect(normalizeColor("   #   ")).toBeUndefined()
  })

  it("normalizes 3-digit before checking length (no false 6-digit match)", () => {
    // "fff" is valid 3-digit → "#fff", not treated as a 6-digit fragment
    expect(normalizeColor("fff")).toBe("#fff")
  })
})


it.each([['rgb(255, 0, 128)', '#ff0080'], ['rgba(0, 128, 255, 0.5)', '#0080ff80'], ['rgb(100%, 0%, 0%)', '#ff0000'], ['red', '#ff0000']])('B22: CSS color %s survives PDF export', (input, expected) => expect(normalizeColor(input)).toBe(expected));
it.each(['rgb(999, 0, 0)', 'rgb(-1, 0, 0)', 'rgba(0, 0, 0, 2)', 'rgba(0, 0, 0, -0.1)', 'rgb(1); #panic("bad")', 'var(--color)'])('B22: unsafe or malformed color %s is rejected', input => expect(normalizeColor(input)).toBeUndefined());

describe("normalizeTypstUrl", () => {
  it.each([undefined, null, 42, {}, []])("rejects non-string URL input %#", (value) => {
    expect(normalizeTypstUrl(value)).toBeUndefined()
  })
})
