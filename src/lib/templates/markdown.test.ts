import { describe, it, expect } from "vitest"
import { renderMarkdown, convertLatexToTypstMath } from "./markdown"

describe("renderMarkdown", () => {
  it("returns empty string for empty input", () => {
    expect(renderMarkdown("")).toBe("")
    expect(renderMarkdown("   ")).toBe("")
    expect(renderMarkdown(null as any)).toBe("")
    expect(renderMarkdown(undefined as any)).toBe("")
  })

  it("renders bold text", () => {
    expect(renderMarkdown("**bold**")).toContain("#strong[bold]")
  })

  it("renders italic text", () => {
    expect(renderMarkdown("*italic*")).toContain("#emph[italic]")
  })

  it("renders inline code", () => {
    expect(renderMarkdown("`code`")).toContain("`code`")
  })

  it("renders links", () => {
    const result = renderMarkdown("[text](https://example.com)")
    expect(result).toContain("#link")
    expect(result).toContain("example.com")
    expect(result).toContain("text")
  })

  it("renders headings (capped at level 4)", () => {
    expect(renderMarkdown("# H1")).toContain("= H1")
    expect(renderMarkdown("## H2")).toContain("== H2")
    expect(renderMarkdown("### H3")).toContain("=== H3")
    expect(renderMarkdown("#### H4")).toContain("==== H4")
    expect(renderMarkdown("##### H5")).toContain("==== H5")
    expect(renderMarkdown("###### H6")).toContain("==== H6")
  })

  it("renders code blocks", () => {
    const result = renderMarkdown("```ts\nconst x = 1\n```")
    expect(result).toContain("```ts")
    expect(result).toContain("const x = 1")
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

  it("renders blockquotes", () => {
    const result = renderMarkdown("> quote")
    expect(result).toContain("block(fill: luma(245)")
    expect(result).toContain("quote")
  })

  it("renders horizontal rules", () => {
    const result = renderMarkdown("---")
    expect(result).toContain("line(length: 100%")
  })

  it("renders strikethrough", () => {
    expect(renderMarkdown("~~deleted~~")).toContain("#strike[deleted]")
  })

  it("renders underline via <u> tags", () => {
    const result = renderMarkdown("<u>underlined</u>")
    expect(result).toContain("#underline[underlined]")
  })
})

describe("convertLatexToTypstMath", () => {
  it("returns empty string unchanged", () => {
    expect(convertLatexToTypstMath("")).toBe("")
  })

  it("converts fractions", () => {
    expect(convertLatexToTypstMath("\\frac{a}{b}")).toContain("frac(a, b)")
  })

  it("handles nested fractions", () => {
    expect(convertLatexToTypstMath("\\frac{\\frac{a}{b}}{c}")).toContain("frac(frac(a, b), c)")
  })

  it("converts subscripts", () => {
    expect(convertLatexToTypstMath("x_{i}")).toContain("x_(i)")
  })

  it("converts superscripts", () => {
    expect(convertLatexToTypstMath("x^{2}")).toContain("x^(2)")
  })

  it("converts sqrt", () => {
    expect(convertLatexToTypstMath("\\sqrt{x}")).toContain("sqrt(x)")
  })

  it("converts \\text and \\mathrm", () => {
    expect(convertLatexToTypstMath("\\text{hello}")).toContain('"hello"')
    expect(convertLatexToTypstMath("\\mathrm{test}")).toContain('"test"')
  })

  it("converts font commands", () => {
    expect(convertLatexToTypstMath("\\mathbf{x}")).toContain("bold(x)")
    expect(convertLatexToTypstMath("\\mathbb{R}")).toContain("bb(R)")
    expect(convertLatexToTypstMath("\\mathcal{F}")).toContain("cal(F)")
    expect(convertLatexToTypstMath("\\mathfrak{g}")).toContain("frak(g)")
  })

  it("converts accents", () => {
    expect(convertLatexToTypstMath("\\bar{x}")).toContain("bar(x)")
    expect(convertLatexToTypstMath("\\hat{y}")).toContain("hat(y)")
    expect(convertLatexToTypstMath("\\tilde{z}")).toContain("tilde(z)")
    expect(convertLatexToTypstMath("\\vec{v}")).toContain("vec(v)")
    expect(convertLatexToTypstMath("\\dot{a}")).toContain("dot(a)")
  })

  it("maps Greek letters", () => {
    expect(convertLatexToTypstMath("\\alpha")).toContain("alpha")
    expect(convertLatexToTypstMath("\\beta")).toContain("beta")
    expect(convertLatexToTypstMath("\\gamma")).toContain("gamma")
    expect(convertLatexToTypstMath("\\theta")).toContain("theta")
    expect(convertLatexToTypstMath("\\pi")).toContain("pi")
    expect(convertLatexToTypstMath("\\omega")).toContain("omega")
  })

  it("maps capital Greek letters", () => {
    expect(convertLatexToTypstMath("\\Gamma")).toContain("Gamma")
    expect(convertLatexToTypstMath("\\Delta")).toContain("Delta")
    expect(convertLatexToTypstMath("\\Omega")).toContain("Omega")
  })

  it("maps math operators", () => {
    expect(convertLatexToTypstMath("\\sum")).toContain("sum")
    expect(convertLatexToTypstMath("\\int")).toContain("integral")
    expect(convertLatexToTypstMath("\\prod")).toContain("product")
    expect(convertLatexToTypstMath("\\lim")).toContain("lim")
  })

  it("maps relations", () => {
    expect(convertLatexToTypstMath("\\leq")).toMatch(/l.?e/)
    expect(convertLatexToTypstMath("\\geq")).toMatch(/g.?e/)
    expect(convertLatexToTypstMath("\\neq")).toMatch(/neq/)
    expect(convertLatexToTypstMath("\\approx")).toMatch(/approx/)
    expect(convertLatexToTypstMath("\\equiv")).toMatch(/e.*q.*u.*i.*v/)
  })

  it("maps arrows", () => {
    expect(convertLatexToTypstMath("\\to")).toContain("->")
    expect(convertLatexToTypstMath("\\rightarrow")).toContain("->")
    expect(convertLatexToTypstMath("\\Rightarrow")).toContain("=>")
    expect(convertLatexToTypstMath("\\leftrightarrow")).toContain("<->")
  })

  it("maps set symbols", () => {
    expect(convertLatexToTypstMath("\\forall")).toMatch(/forall/)
    expect(convertLatexToTypstMath("\\exists")).toMatch(/exists/)
    expect(convertLatexToTypstMath("\\in")).toMatch(/in/)
    expect(convertLatexToTypstMath("\\subset")).toMatch(/subset/)
    expect(convertLatexToTypstMath("\\cup")).toMatch(/u.*n.*i.*o.*n/)
    expect(convertLatexToTypstMath("\\cap")).toMatch(/s.*e.*c.*t/)
  })

  it("handles math functions", () => {
    expect(convertLatexToTypstMath("\\sin x")).toContain("sin")
    expect(convertLatexToTypstMath("\\cos x")).toContain("cos")
    expect(convertLatexToTypstMath("\\log x")).toContain("log")
    expect(convertLatexToTypstMath("\\det A")).toContain("det")
  })

  it("splits multi-letter variables", () => {
    const result = convertLatexToTypstMath("xy")
    expect(result).toContain("x y")
  })

  it("does not split known keywords", () => {
    expect(convertLatexToTypstMath("sin")).not.toContain(" ")
  })

  it("unescapes markdown-escaped characters", () => {
    expect(convertLatexToTypstMath("\\_")).toContain("_")
    expect(convertLatexToTypstMath("\\{")).toContain("{")
  })

  it("handles integral with limits", () => {
    const result = convertLatexToTypstMath("\\int_{a}^{b}")
    expect(result).toContain("integral")
  })

  it("converts \\cdot", () => {
    expect(convertLatexToTypstMath("\\cdot")).toContain("dot.c")
  })

  it("handles \\hbar", () => {
    expect(convertLatexToTypstMath("\\hbar")).toContain("hbar")
  })

  it("handles LaTeX degree expressions without unexpected hat errors", () => {
    expect(convertLatexToTypstMath("^\\circ\\text{C}")).toContain("degree")
    expect(convertLatexToTypstMath("35.0^\\circ\\text{C}")).toContain("degree")
    expect(convertLatexToTypstMath("^\\circ")).toContain("degree")
  })

  it("prevents bare leading hat/underscore from causing Typst syntax errors", () => {
    const hatResult = convertLatexToTypstMath("^2")
    expect(hatResult.startsWith("^")).toBe(false)
    const subResult = convertLatexToTypstMath("_1")
    expect(subResult.startsWith("_")).toBe(false)
  })
})

describe("renderMarkdown with math", () => {
  it("renders inline math", () => {
    const result = renderMarkdown("text $x^2$ more")
    expect(result).toContain("$")
    expect(result).toContain("x^2")
  })

  it("renders display math", () => {
    const result = renderMarkdown("$$\n\\int_a^b\n$$")
    expect(result).not.toContain("$$")
  })
})
