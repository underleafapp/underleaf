import { describe, it, expect } from "vitest"
import { convertLatexToTypstMath, renderMarkdown, renderMarkdownInline } from "./markdown"

describe("convertLatexToTypstMath", () => {
  describe("basic symbols", () => {
    it("converts Greek letters", () => {
      expect(convertLatexToTypstMath("\\alpha")).toBe("alpha")
      expect(convertLatexToTypstMath("\\beta")).toBe("beta")
      expect(convertLatexToTypstMath("\\gamma")).toBe("gamma")
      expect(convertLatexToTypstMath("\\omega")).toBe("omega")
      expect(convertLatexToTypstMath("\\Gamma")).toBe("Gamma")
      expect(convertLatexToTypstMath("\\Delta")).toBe("Delta")
    })

    it("converts math operators", () => {
      expect(convertLatexToTypstMath("\\sum")).toBe("sum")
      expect(convertLatexToTypstMath("\\prod")).toBe("product")
      expect(convertLatexToTypstMath("\\int")).toBe("integral")
      expect(convertLatexToTypstMath("\\iint")).toBe("integral.double")
      expect(convertLatexToTypstMath("\\oint")).toBe("integral.contour")
    })

    it("converts relation symbols", () => {
      expect(convertLatexToTypstMath("\\leq")).toBe("le")
      expect(convertLatexToTypstMath("\\geq")).toBe("ge")
      expect(convertLatexToTypstMath("\\neq")).toBe("neq")
      expect(convertLatexToTypstMath("\\approx")).toBe("approx")
      expect(convertLatexToTypstMath("\\equiv")).toBe("equiv")
    })

    it("converts arrows", () => {
      expect(convertLatexToTypstMath("\\rightarrow")).toBe("->")
      expect(convertLatexToTypstMath("\\Rightarrow")).toBe("=>")
      expect(convertLatexToTypstMath("\\leftrightarrow")).toBe("<->")
      expect(convertLatexToTypstMath("\\Leftrightarrow")).toBe("<=>")
      expect(convertLatexToTypstMath("\\mapsto")).toBe("|->")
    })

    it("converts set symbols", () => {
      expect(convertLatexToTypstMath("\\in")).toBe("in")
      expect(convertLatexToTypstMath("\\notin")).toBe("in.not")
      expect(convertLatexToTypstMath("\\subset")).toBe("subset")
      expect(convertLatexToTypstMath("\\subseteq")).toBe("subset.eq")
      expect(convertLatexToTypstMath("\\cup")).toBe("union")
      expect(convertLatexToTypstMath("\\cap")).toBe("sect")
      expect(convertLatexToTypstMath("\\emptyset")).toBe("emptyset")
    })
  })

  describe("fractions", () => {
    it("converts simple fractions", () => {
      expect(convertLatexToTypstMath("\\frac{a}{b}")).toBe("frac(a, b)")
    })

    it("converts nested fractions", () => {
      expect(convertLatexToTypstMath("\\frac{1}{\\frac{a}{b}}")).toBe("frac(1, frac(a, b))")
    })

    it("converts fractions with complex content", () => {
      expect(convertLatexToTypstMath("\\frac{x+1}{x-1}")).toBe("frac(x+1, x-1)")
    })

    it("handles fractions without proper braces gracefully", () => {
      const result = convertLatexToTypstMath("\\frac ab")
      // Without braces, frac isn't detected; the command maps to "frac"
      expect(result).toContain("frac")
    })
  })

  describe("subscripts and superscripts", () => {
    it("converts braced subscripts", () => {
      expect(convertLatexToTypstMath("x_{1}")).toBe("x_(1)")
    })

    it("converts braced superscripts", () => {
      expect(convertLatexToTypstMath("x^{2}")).toBe("x^(2)")
    })

    it("converts nested braced sub/superscripts", () => {
      expect(convertLatexToTypstMath("x_{a_{b}}")).toBe("x_(a_(b))")
      expect(convertLatexToTypstMath("x^{a^{b}}")).toBe("x^(a^(b))")
    })

    it("preserves simple single-char sub/superscripts", () => {
      expect(convertLatexToTypstMath("x^2")).toBe("x^2")
      expect(convertLatexToTypstMath("x_n")).toBe("x_n")
    })
  })

  describe("square roots", () => {
    it("converts simple sqrt", () => {
      expect(convertLatexToTypstMath("\\sqrt{x}")).toBe("sqrt(x)")
    })

    it("converts nth roots", () => {
      expect(convertLatexToTypstMath("\\sqrt[3]{x}")).toBe("root(3, x)")
      expect(convertLatexToTypstMath("\\sqrt[n]{x}")).toBe("root(n, x)")
    })

    it("converts nested sqrt", () => {
      expect(convertLatexToTypstMath("\\sqrt{\\sqrt{x}}")).toBe("sqrt(sqrt(x))")
    })

    it("handles sqrt without braces", () => {
      const result = convertLatexToTypstMath("\\sqrt")
      expect(result).toBe("sqrt")
    })
  })

  describe("binomials", () => {
    it("converts binom", () => {
      expect(convertLatexToTypstMath("\\binom{n}{k}")).toBe("binom(n, k)")
    })

    it("converts nested binom", () => {
      expect(convertLatexToTypstMath("\\binom{\\binom{a}{b}}{c}")).toBe("binom(binom(a, b), c)")
    })
  })

  describe("text and mathrm", () => {
    it("converts \\text to quoted string", () => {
      expect(convertLatexToTypstMath("\\text{if}")).toBe('"if"')
    })

    it("converts \\mathrm to quoted string", () => {
      expect(convertLatexToTypstMath("\\mathrm{log}")).toBe('"log"')
    })

    it("escapes double quotes inside text", () => {
      expect(convertLatexToTypstMath('\\text{say "hi"}')).toBe('"say \\"hi\\""')
    })
  })

  describe("font commands", () => {
    it("converts \\mathbf", () => {
      expect(convertLatexToTypstMath("\\mathbf{x}")).toBe("bold(x)")
    })

    it("converts \\mathit", () => {
      expect(convertLatexToTypstMath("\\mathit{x}")).toBe("italic(x)")
    })

    it("converts \\mathbb", () => {
      expect(convertLatexToTypstMath("\\mathbb{R}")).toBe("bb(R)")
    })

    it("converts \\mathcal", () => {
      expect(convertLatexToTypstMath("\\mathcal{L}")).toBe("cal(L)")
    })

    it("converts \\mathfrak", () => {
      expect(convertLatexToTypstMath("\\mathfrak{g}")).toBe("frak(g)")
    })
  })

  describe("accents", () => {
    it("converts \\hat", () => {
      expect(convertLatexToTypstMath("\\hat{x}")).toBe("hat(x)")
    })

    it("converts \\vec", () => {
      expect(convertLatexToTypstMath("\\vec{x}")).toBe("arrow(x)")
    })

    it("converts \\bar", () => {
      expect(convertLatexToTypstMath("\\bar{x}")).toBe("bar(x)")
    })

    it("converts \\tilde", () => {
      expect(convertLatexToTypstMath("\\tilde{x}")).toBe("tilde(x)")
    })

    it("converts single-letter accents without braces", () => {
      const result = convertLatexToTypstMath("\\hat x")
      expect(result).toContain("hat(x)")
    })
  })

  describe("environments", () => {
    it("converts cases environment", () => {
      const result = convertLatexToTypstMath("\\begin{cases} x & 1 \\\\ y & 0 \\end{cases}")
      expect(result).toContain("cases(")
      expect(result).toContain("x")
      expect(result).toContain("y")
    })

    it("converts matrix environment", () => {
      const result = convertLatexToTypstMath("\\begin{matrix} a & b \\\\ c & d \\end{matrix}")
      expect(result).toContain("mat(")
      expect(result).toContain("a")
      expect(result).toContain("b")
      expect(result).toContain("c")
      expect(result).toContain("d")
    })

    it("converts pmatrix environment", () => {
      const result = convertLatexToTypstMath("\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}")
      expect(result).toContain("mat(")
    })

    it("converts aligned environment", () => {
      const result = convertLatexToTypstMath("\\begin{aligned} x &= 1 \\\\ y &= 2 \\end{aligned}")
      expect(result).toContain("align(")
    })
  })

  describe("boxed", () => {
    it("converts \\boxed", () => {
      expect(convertLatexToTypstMath("\\boxed{x}")).toBe("box(x)")
    })
  })

  describe("operatorname", () => {
    it("converts \\operatorname", () => {
      expect(convertLatexToTypstMath("\\operatorname{tr}")).toBe('op("tr")')
    })
  })

  describe("mod commands", () => {
    it("converts \\pmod", () => {
      expect(convertLatexToTypstMath("x \\pmod{n}")).toContain("mod(n)")
    })

    it("converts \\bmod", () => {
      const result = convertLatexToTypstMath("a \\bmod b")
      expect(result).toContain("mod")
    })
  })

  describe("overset/underset", () => {
    it("converts \\overset", () => {
      expect(convertLatexToTypstMath("\\overset{a}{b}")).toBe("top(b, a)")
    })

    it("converts \\underset", () => {
      expect(convertLatexToTypstMath("\\underset{a}{b}")).toBe("bottom(b, a)")
    })
  })

  describe("cancel", () => {
    it("converts \\cancel", () => {
      expect(convertLatexToTypstMath("\\cancel{x}")).toBe("cancel(x)")
    })

    it("converts \\bcancel", () => {
      expect(convertLatexToTypstMath("\\bcancel{x}")).toBe("cancel(x)")
    })
  })

  describe("degree notations", () => {
    it("converts ^\\circ to degree", () => {
      expect(convertLatexToTypstMath("45^\\circ")).toContain("degree")
    })

    it("converts ^{\\circ} to degree", () => {
      expect(convertLatexToTypstMath("45^{\\circ}")).toContain("degree")
    })

    it("converts \\text{C} degree to Celsius", () => {
      const result = convertLatexToTypstMath("^\\circ\\text{C}")
      expect(result).toContain("degree")
      expect(result).toContain("C")
    })
  })

  describe("newcommand definitions", () => {
    it("strips \\newcommand definitions", () => {
      expect(convertLatexToTypstMath("\\newcommand{\\R}{\\mathbb{R}} \\R")).toBe("bb(R)")
    })

    it("strips \\renewcommand definitions", () => {
      expect(convertLatexToTypstMath("\\renewcommand{\\R}{\\mathbb{R}} \\R")).toBe("bb(R)")
    })

    it("uses the optional-arg default when a macro use omits it", () => {
      expect(convertLatexToTypstMath("\\newcommand{\\x}[1][2]{x + #1} \\x")).toBe("x + 2")
    })

    it("prefers an explicit bracket argument over the optional default", () => {
      expect(convertLatexToTypstMath("\\newcommand{\\x}[1][2]{x + #1} \\x[5]")).toBe("x + 5")
    })
  })

  describe("tag/label removal", () => {
    it("removes \\tag{...}", () => {
      const result = convertLatexToTypstMath("x^2 \\tag{1}")
      expect(result).not.toContain("tag")
      expect(result).toContain("x^2")
    })

    it("removes \\label{...}", () => {
      const result = convertLatexToTypstMath("x^2 \\label{eq:x}")
      expect(result).not.toContain("label")
    })
  })

  describe("multi-letter variables", () => {
    it("splits multi-letter variables into spaced letters", () => {
      expect(convertLatexToTypstMath("abc")).toBe("a b c")
    })

    it("preserves known math keywords as single tokens", () => {
      expect(convertLatexToTypstMath("sin")).toBe("sin")
      expect(convertLatexToTypstMath("cos")).toBe("cos")
    })

    it("does not split inside quoted text strings", () => {
      const result = convertLatexToTypstMath('\\text{abc}')
      expect(result).toBe('"abc"')
    })
  })

  describe("strip commands", () => {
    it("removes \\displaystyle", () => {
      const result = convertLatexToTypstMath("\\displaystyle x^2")
      expect(result).not.toContain("displaystyle")
    })

    it("removes \\big, \\Big, etc.", () => {
      const result = convertLatexToTypstMath("\\big(x + 1\\big)")
      expect(result).not.toContain("big")
      expect(result).toContain("x + 1")
    })

    it("removes \\left and \\right", () => {
      const result = convertLatexToTypstMath("\\left( x + 1 \\right)")
      expect(result).not.toContain("left")
      expect(result).not.toContain("right")
    })
  })

  describe("edge cases", () => {
    it("returns empty string for empty input", () => {
      expect(convertLatexToTypstMath("")).toBe("")
    })

    it("handles plain numbers", () => {
      expect(convertLatexToTypstMath("123")).toBe("123")
    })

    it("handles plain operators", () => {
      expect(convertLatexToTypstMath("1 + 2 = 3")).toBe("1 + 2 = 3")
    })

    it("handles a formula starting with bare ^ gracefully", () => {
      const result = convertLatexToTypstMath("^2")
      // Should be prefixed with "" to prevent Typst error
      expect(result.startsWith('""')).toBe(true)
    })

    it("handles a formula starting with bare _ gracefully", () => {
      const result = convertLatexToTypstMath("_2")
      expect(result.startsWith('""')).toBe(true)
    })

    it("handles escaped underscores", () => {
      expect(convertLatexToTypstMath("\\_")).toBe("_")
    })

    it("handles escaped braces", () => {
      expect(convertLatexToTypstMath("\\{x\\}")).toBe("{x}")
    })

  it("handles spacing commands", () => {
      expect(convertLatexToTypstMath("x\\,y")).toBe("x y")
      expect(convertLatexToTypstMath("x\\:y")).toBe("x y")
      expect(convertLatexToTypstMath("x\\;y")).toBe("x y")
      expect(convertLatexToTypstMath("x\\!y")).toBe("xy")
    expect(convertLatexToTypstMath("x\\ y")).toBe("x y")
  })

  it("handles bare circ prefixes and cancel variants", () => {
    expect(convertLatexToTypstMath("^circ x")).toContain("degree")
    expect(convertLatexToTypstMath("\\bcancel{x} \\xcancel{y}")).toContain("cancel(x)")
    expect(convertLatexToTypstMath("cancelled")).toBe("c a n c e l l e d")
  })

  it("survives malformed groups and incomplete macro calls", () => {
    const malformed = [
      "\\frac", "\\frac{a}", "x_{", "x^{", "\\sqrt[3]", "\\sqrt[",
      "\\text", "\\mathrm", "\\mathbf", "\\mathit", "\\mathcal", "\\mathbb", "\\mathfrak",
      "\\hat", "\\hat 1", "\\binom", "\\binom{a}", "\\overset", "\\overset{a}",
      "\\pmod", "\\mod", "\\mod{x}", "\\boxed", "\\operatorname",
      "\\begin{cases} lone \\end{cases}", "\\begin{matrix} a & b \\end{matrix}",
      "\\begin{mystery}x\\end{mystery}", "\\newcommand", "\\newcommand{x}{bad}",
      "\\newcommand{\\x}", "\\newcommand{\\x}[1]{#1} \\x{a}", "\\newcommand{\\y}[1]{#1} \\y a",
      "\\newcommand{\\z}[1]{#1} \\z{unterminated", "\\newcommand{\\w}[1]{#2} \\w{a}",
      "\\newcommand{\\x}{x} \\x{unterminated", "\\newcommand{\\x}[bad]{x} \\x",
    ]
    for (const formula of malformed) expect(() => convertLatexToTypstMath(formula)).not.toThrow()
    expect(renderMarkdown("UNDERLEAFMATHIDX999END")).toBe("")
    expect(renderMarkdown("<div>raw html</div>")).toBe("")
    expect(renderMarkdownInline("<br>")).toBe("\\<br\\>")
    expect(renderMarkdownInline("> quote")).toContain("quote")
    expect(convertLatexToTypstMath("\\frac\\alpha\\beta")).toContain("frac")
    expect(convertLatexToTypstMath("\\frac\\%{b}")).toContain("frac")
    expect(convertLatexToTypstMath("\\begin{cases} & 1 \\end{cases}")).toContain("cases")
    expect(renderMarkdown("-")).toBe("-")
  })
  })

  describe("complex formulas", () => {
    it("converts the quadratic formula", () => {
      const result = convertLatexToTypstMath("x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}")
      expect(result).toContain("frac(")
      expect(result).toContain("sqrt(")
      expect(result).toContain("pm")
    })

    it("converts Euler's identity", () => {
      const result = convertLatexToTypstMath("e^{i\\pi} + 1 = 0")
      expect(result).toContain("pi")
    })

    it("converts a sum with limits", () => {
      const result = convertLatexToTypstMath("\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}")
      expect(result).toContain("sum")
      expect(result).toContain("frac(")
    })

    it("converts an integral", () => {
      const result = convertLatexToTypstMath("\\int_0^1 x^2 dx")
      expect(result).toContain("integral")
    })
  })
})

describe("renderMarkdown", () => {
  it("returns empty string for empty or whitespace input", () => {
    expect(renderMarkdown("")).toBe("")
    expect(renderMarkdown("   ")).toBe("")
    expect(renderMarkdown("\n\n")).toBe("")
  })

  it("renders a simple paragraph", () => {
    const result = renderMarkdown("Hello world")
    expect(result).toBe("Hello world")
  })

  it("renders headings with = prefix", () => {
    const result = renderMarkdown("# Title")
    expect(result).toContain("= Title")
  })

  it("caps heading depth at 4", () => {
    const result = renderMarkdown("###### Deep heading")
    expect(result).toContain("==== Deep heading")
  })

  it("renders bold text", () => {
    const result = renderMarkdown("**bold text**")
    expect(result).toContain("#strong[bold text]")
  })

  it("renders italic text", () => {
    const result = renderMarkdown("*italic text*")
    expect(result).toContain("#emph[italic text]")
  })

  it("renders strikethrough text", () => {
    const result = renderMarkdown("~~deleted~~")
    expect(result).toContain("#strike[deleted]")
  })

  it("renders code spans", () => {
    const result = renderMarkdown("Use `code` here")
    expect(result).toContain("`code`")
  })

  it("renders links", () => {
    const result = renderMarkdown("[text](https://example.com)")
    expect(result).toContain('#link("https://example.com")[text]')
  })

  it("renders code blocks", () => {
    const result = renderMarkdown("```python\nprint('hi')\n```")
    expect(result).toContain("```python")
    expect(result).toContain("print('hi')")
  })

  it("renders unordered lists", () => {
    const result = renderMarkdown("- item 1\n- item 2")
    expect(result).toContain("- item 1")
    expect(result).toContain("- item 2")
  })

  it("renders ordered lists", () => {
    const result = renderMarkdown("1. first\n2. second")
    expect(result).toContain("+ first")
    expect(result).toContain("+ second")
  })

  it("renders horizontal rules", () => {
    const result = renderMarkdown("---")
    expect(result).toContain("#v(0.5em)")
    expect(result).toContain("#line(length: 100%)")
  })

  it("renders tables with headers", () => {
    const result = renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |")
    expect(result).toContain("#table(")
    expect(result).toContain("columns:")
    expect(result).toContain("table.header(")
  })

  it("renders blockquotes", () => {
    const result = renderMarkdown("> A quote")
    expect(result).toContain("#block(")
    expect(result).toContain("luma(245)")
  })

  it("escapes Typst-special characters in text", () => {
    const result = renderMarkdown("Use # symbol")
    expect(result).toContain("\\#")
  })

  it("preserves inline math", () => {
    const result = renderMarkdown("$x^2$")
    expect(result).toContain("$x^2$")
  })

  it("preserves display math", () => {
    const result = renderMarkdown("$$x^2 + y^2$$")
    expect(result).toContain("$")
    expect(result).toContain("x^2 + y^2")
  })

  it("converts LaTeX inside math to Typst math", () => {
    const result = renderMarkdown("$\\alpha + \\beta$")
    expect(result).toContain("alpha")
    expect(result).toContain("beta")
  })

  it("decodes HTML entities in text", () => {
    const result = renderMarkdown("&amp; &lt; &gt; &quot;")
    expect(result).toContain("&")
    expect(result).toContain("<")
    expect(result).toContain(">")
    expect(result).toContain('"')
  })

  it("renders underline tags", () => {
    const result = renderMarkdown("<u>underlined</u>")
    expect(result).toContain("#underline[")
    expect(result).toContain("underlined")
  })

  it("handles alternate inline renderer paths and protected syntax", () => {
    expect(renderMarkdownInline("")).toBe("")
    expect(renderMarkdownInline("  ")).toBe("")
    expect(renderMarkdownInline("**bold** *italic* ~~deleted~~")).toContain("#strong[")
    expect(renderMarkdownInline("[link](https://x.test/a\\b\"c)")).toContain('#link("https://x.test/a\\\\b\\\"c")')
    expect(renderMarkdownInline("`code` and $x^2$ and \\(y\\)")).toContain("$y$")
    expect(renderMarkdownInline("<u>underlined</u>")).toContain("#underline[")
    expect(renderMarkdownInline("plain\nsecond")).toContain("plain")
  })

  it("preserves dollar amounts and bracket display math", () => {
    expect(renderMarkdown("Cost is $50 and the discount is $20")).toContain("$50")
    expect(renderMarkdown("$2x$")).toContain("$2x$")
    expect(renderMarkdown("\\[x^2 + y^2\\]")).toContain("x^2 + y^2")
    expect(renderMarkdown("![alt](https://example.test/image.png)")).toBe("")
    expect(renderMarkdown("<u></u>")).toBe("#underline[]")
  })

  it("renders loose and nested list content without throwing", () => {
    const result = renderMarkdown("- top\n\n  continuation\n\n  - nested\n\n    ```ts\n    const x = 1\n    ```")
    expect(result).toContain("top")
    expect(result).toContain("nested")
    expect(result).toContain("const x = 1")
    for (const markdown of [
      "-\n  - nested",
      "- top\n\n  > quote",
      "- top\n\n  ---",
      "- top\n\n  # heading",
    ]) {
      expect(() => renderMarkdown(markdown)).not.toThrow()
    }
  })
})

describe("convertLatexToTypstMath — edge cases", () => {
  it("converts adjacent commands without merging them", () => {
    // \alpha\beta must not become "alphabeta"
    const result = convertLatexToTypstMath("\\alpha\\beta")
    expect(result).toContain("alpha")
    expect(result).toContain("beta")
    expect(result).not.toContain("alphabeta")
  })

  it("converts a command directly followed by a digit", () => {
    // \pi2 → "pi 2" (pi is a keyword, not merged into "pi2")
    const result = convertLatexToTypstMath("\\pi 2")
    expect(result).toContain("pi")
    expect(result).toContain("2")
  })

  it("keeps a single-letter variable intact", () => {
    expect(convertLatexToTypstMath("x")).toBe("x")
  })

  it("splits an unknown multi-letter word into spaced letters", () => {
    expect(convertLatexToTypstMath("abc")).toBe("a b c")
  })

  it("preserves known function names as single tokens", () => {
    expect(convertLatexToTypstMath("\\sin x")).toContain("sin")
    expect(convertLatexToTypstMath("\\cos x")).toContain("cos")
  })

  it("converts a fraction containing commands in both parts", () => {
    const result = convertLatexToTypstMath("\\frac{\\alpha}{\\beta}")
    expect(result).toBe("frac(alpha, beta)")
  })

  it("converts nested fractions and sqrt together", () => {
    const result = convertLatexToTypstMath("\\frac{\\sqrt{x}}{y}")
    expect(result).toBe("frac(sqrt(x), y)")
  })

  it("strips \\displaystyle and keeps the body", () => {
    const result = convertLatexToTypstMath("\\displaystyle \\sum_{i=1}^{n}")
    expect(result).not.toContain("displaystyle")
    expect(result).toContain("sum")
  })

  it("strips \\left and \\right but keeps delimiters", () => {
    const result = convertLatexToTypstMath("\\left( x + 1 \\right)")
    expect(result).not.toContain("left")
    expect(result).not.toContain("right")
    expect(result).toContain("( x + 1 )")
  })

  it("removes \\tag and \\label but keeps the equation", () => {
    const result = convertLatexToTypstMath("E = mc^2 \\tag{1} \\label{eq:emc}")
    expect(result).not.toContain("tag")
    expect(result).not.toContain("label")
    expect(result).toContain("E")
    expect(result).toContain("mc^2")
  })

  it("expands \\newcommand macros in later use", () => {
    expect(convertLatexToTypstMath("\\newcommand{\\R}{\\mathbb{R}} \\R")).toBe("bb(R)")
  })

  it("expands nested \\newcommand macros", () => {
    const result = convertLatexToTypstMath("\\newcommand{\\R}{\\mathbb{R}} \\newcommand{\\vR}{\\vec{\\R}} \\vR")
    expect(result).toContain("arrow(")
    expect(result).toContain("bb(R)")
  })

  it("handles whitespace-only input by returning empty", () => {
    expect(convertLatexToTypstMath("   ")).toBe("")
    expect(convertLatexToTypstMath("\n\t")).toBe("")
  })

  it("prefixes a bare superscript with empty quotes", () => {
    expect(convertLatexToTypstMath("^2").startsWith('""')).toBe(true)
  })

  it("does not prefix a lone escaped underscore", () => {
    expect(convertLatexToTypstMath("\\_")).toBe("_")
  })

  it("handles escaped braces", () => {
    expect(convertLatexToTypstMath("\\{x\\}")).toBe("{x}")
  })

  it("handles a formula that is just one number", () => {
    expect(convertLatexToTypstMath("42")).toBe("42")
  })

  it("converts \\text with no content", () => {
    expect(convertLatexToTypstMath("\\text{}")).toBe('""')
  })

  it("escapes quotes inside \\text without splitting the word", () => {
    expect(convertLatexToTypstMath('\\text{say "hi"}')).toBe('"say \\"hi\\""')
  })

  it("converts a complex real-world formula", () => {
    const result = convertLatexToTypstMath("\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}")
    expect(result).toContain("frac(")
    expect(result).toContain("sqrt(")
    expect(result).toContain("pm")
    expect(result).toContain("b^2")
  })

  it("does not merge \\pi into an adjacent variable", () => {
    const result = convertLatexToTypstMath("e^{i\\pi}")
    expect(result).toContain("pi")
    expect(result).not.toContain("p i")
  })

  it("removes negative thin space \\! joining two variables", () => {
    expect(convertLatexToTypstMath("x\\!y")).toBe("xy")
  })

  it("keeps positive thin space \\, as a separator", () => {
    expect(convertLatexToTypstMath("x\\,y")).toBe("x y")
  })

  it("handles malformed commands and degree-prefixed expressions", () => {
    expect(convertLatexToTypstMath("\\cancel")).toBe("")
    expect(convertLatexToTypstMath("\\unknown x")).toContain("u n k n o w n")
    expect(convertLatexToTypstMath("^\\circ x")).toContain("degree")
  })

  it("delegates commands outside the compatibility converter to tex2typst", () => {
    expect(convertLatexToTypstMath("\\overline{x}")).toContain("overline")
    expect(convertLatexToTypstMath("\\mathscr{L}")).toContain("scr(L)")
  })
})

describe("renderMarkdown — edge cases", () => {
  it("trims surrounding whitespace from the whole document", () => {
    expect(renderMarkdown("  \n  Hello  \n  ")).toBe("Hello")
  })

  it("renders multiple paragraphs separated by blank lines", () => {
    const result = renderMarkdown("Para one\n\nPara two")
    expect(result).toContain("Para one")
    expect(result).toContain("Para two")
    expect(result).toContain("\n\n")
  })

  it("renders nested unordered lists", () => {
    const result = renderMarkdown("- top\n  - nested")
    expect(result).toContain("- top")
    expect(result).toContain("nested")
  })

  it("renders a code block with an unknown language", () => {
    const result = renderMarkdown("```xyz\nfoo()\n```")
    expect(result).toContain("```xyz")
    expect(result).toContain("foo()")
  })

  it("renders an empty code block", () => {
    const result = renderMarkdown("```\n```")
    expect(result).toContain("```")
  })

  it("renders inline code within a paragraph", () => {
    const result = renderMarkdown("Use `fmt` here")
    expect(result).toContain("`fmt`")
  })

  it("preserves display math delimiters", () => {
    const result = renderMarkdown("$$x^2$$")
    expect(result).toContain("$")
    expect(result).toContain("x^2")
  })

  it("escapes Typst-special characters that are not math", () => {
    const result = renderMarkdown("Cost is #5 and *star*")
    expect(result).toContain("\\#5")
  })

  it("decodes multiple HTML entities in one string", () => {
    const result = renderMarkdown("&amp;&lt;&gt;&quot;&nbsp;")
    expect(result).toContain("&")
    expect(result).toContain("<")
    expect(result).toContain(">")
  })

  it("renders a horizontal rule with the standard Typst #line", () => {
    const result = renderMarkdown("---")
    expect(result).toContain("#v(0.5em)")
    expect(result).toContain("#line(length: 100%)")
  })

  it("renders a link inside a list item", () => {
    const result = renderMarkdown("- see [docs](https://x.com)")
    expect(result).toContain("- see")
    expect(result).toContain('#link("https://x.com")')
  })
})
