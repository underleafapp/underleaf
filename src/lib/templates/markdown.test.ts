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

  it("renders nested unordered lists with proper indentation", () => {
    const result = renderMarkdown("- parent\n  - child one\n  - child two\n- other")
    expect(result).toBe("- parent\n  - child one\n  - child two\n- other")
  })

  it("renders deeply nested lists", () => {
    const result = renderMarkdown("- a\n  - b\n    - c\n      - d")
    expect(result).toBe("- a\n  - b\n    - c\n      - d")
  })

  it("renders nested ordered lists", () => {
    const result = renderMarkdown("1. first\n   1. nested")
    expect(result).toBe("+ first\n  + nested")
  })

  it("renders mixed ordered list nested inside unordered list", () => {
    const result = renderMarkdown("- item\n  1. numbered")
    expect(result).toBe("- item\n  + numbered")
  })

  it("keeps inline formatting inside nested items", () => {
    const result = renderMarkdown("- **bold** parent\n  - *italic* child\n  - `code` child")
    expect(result).toBe("- #strong[bold] parent\n  - #emph[italic] child\n  - `code` child")
  })

  it("renders loose list items as indented paragraphs", () => {
    const result = renderMarkdown("- para one\n\n  para two\n- next")
    expect(result).toBe("- para one\n\n  para two\n- next")
  })

  it("renders fenced code blocks inside list items", () => {
    const result = renderMarkdown("- item\n  ```ts\n  const x = 1\n  ```")
    expect(result).toBe("- item\n  ```ts\n  const x = 1\n  ```")
  })

  it("renders blockquotes inside list items indented", () => {
    const result = renderMarkdown("- item\n  > quoted")
    expect(result).toContain("- item")
    expect(result).toContain("  #block(fill: luma(245)")
    expect(result).toContain("quoted")
  })

  it("renders a nested list in a bare item", () => {
    const result = renderMarkdown("- - weird")
    expect(result).toBe("-\n  - weird")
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

  it("renders nested formatting (bold + italic)", () => {
    const result = renderMarkdown("**bold and *italic* text**")
    expect(result).toContain("#strong[bold and ")
    expect(result).toContain("#emph[italic]")
  })

  it("renders inline code with special chars", () => {
    const result = renderMarkdown("use `foo() => bar` in code")
    expect(result).toContain("foo()")
    expect(result).toContain("bar")
  })

  it("renders markdown tables", () => {
    const result = renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |")
    expect(result).toContain("#table(")
    expect(result).toContain("columns: (auto, auto)")
    expect(result).toContain("table.header([*A*], [*B*])")
    expect(result).toContain("[1], [2]")
  })

  it("renders table alignment values", () => {
    const result = renderMarkdown("| A | B |\n|:--|--:|\n| 1 | 2 |")
    expect(result).toContain("align: (left, right)")
  })

  it("renders formatting inside table cells", () => {
    const result = renderMarkdown("| **bold** | `code` |\n|---|---|\n| *em* | [link](https://x.com) |")
    expect(result).toContain("[*#strong[bold]*]")
    expect(result).toContain("#link(")
  })

  it("escapes special characters in table cells", () => {
    const result = renderMarkdown("| a_b | c#d |\n|---|---|\n| e[f | g]h |")
    expect(result).toContain("a\\_b")
    expect(result).toContain("c\\#d")
    expect(result).toContain("e\\[f")
    expect(result).toContain("g\\]h")
  })
})

describe("convertLatexToTypstMath - basic", () => {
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
})

describe("convertLatexToTypstMath - nested/compound", () => {
  it("handles frac inside sqrt", () => {
    const result = convertLatexToTypstMath("\\sqrt{\\frac{a}{b}}")
    expect(result).toContain("sqrt(frac(a, b))")
  })

  it("handles sqrt inside frac numerator", () => {
    const result = convertLatexToTypstMath("\\frac{\\sqrt{x}}{y}")
    expect(result).toContain("frac(sqrt(x), y)")
  })

  it("handles frac inside overset", () => {
    const result = convertLatexToTypstMath("\\overset{\\frac{a}{b}}{\\rightarrow}")
    expect(result).toContain("top(->, frac(a, b))")
  })

  it("handles binom inside frac", () => {
    const result = convertLatexToTypstMath("\\frac{\\binom{n}{k}}{2}")
    expect(result).toContain("frac(binom(n, k), 2)")
  })

  it("handles sub/sup with nested frac inside", () => {
    const result = convertLatexToTypstMath("x^{\\frac{1}{2}}")
    expect(result).toContain("x^(frac(1, 2))")
  })

  it("handles multiple nested commands", () => {
    const result = convertLatexToTypstMath("\\sqrt{\\frac{x^{2}}{\\sqrt{y}}}")
    expect(result).toContain("sqrt")
    expect(result).toContain("frac")
    expect(result).toContain("x^(2)")
  })
})

describe("convertLatexToTypstMath - font commands", () => {
  it("converts \\mathbf", () => {
    expect(convertLatexToTypstMath("\\mathbf{x}")).toContain("bold(x)")
  })

  it("converts \\mathbb", () => {
    expect(convertLatexToTypstMath("\\mathbb{R}")).toContain("bb(R)")
  })

  it("converts \\mathcal", () => {
    expect(convertLatexToTypstMath("\\mathcal{F}")).toContain("cal(F)")
  })

  it("converts \\mathfrak", () => {
    expect(convertLatexToTypstMath("\\mathfrak{g}")).toContain("frak(g)")
  })

  it("converts \\mathrm", () => {
    expect(convertLatexToTypstMath("\\mathrm{test}")).toContain('"test"')
  })

  it("converts \\text", () => {
    expect(convertLatexToTypstMath("\\text{hello}")).toContain('"hello"')
  })
})

describe("convertLatexToTypstMath - accents", () => {
  it("converts \\bar", () => {
    expect(convertLatexToTypstMath("\\bar{x}")).toContain("bar(x)")
  })

  it("converts \\hat", () => {
    expect(convertLatexToTypstMath("\\hat{y}")).toContain("hat(y)")
  })

  it("converts \\tilde", () => {
    expect(convertLatexToTypstMath("\\tilde{z}")).toContain("tilde(z)")
  })

  it("converts \\vec", () => {
    expect(convertLatexToTypstMath("\\vec{v}")).toContain("vec(v)")
  })

  it("converts \\dot", () => {
    expect(convertLatexToTypstMath("\\dot{a}")).toContain("dot(a)")
  })
})

describe("convertLatexToTypstMath - operators and symbols", () => {
  it("maps Greek letters", () => {
    expect(convertLatexToTypstMath("\\alpha")).toContain("alpha")
    expect(convertLatexToTypstMath("\\beta")).toContain("beta")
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
    expect(convertLatexToTypstMath("\\equiv")).toMatch(/equiv|e q u i v/)
  })

  it("maps arrows", () => {
    expect(convertLatexToTypstMath("\\to")).toContain("->")
    expect(convertLatexToTypstMath("\\rightarrow")).toContain("->")
    expect(convertLatexToTypstMath("\\Rightarrow")).toContain("=>")
    expect(convertLatexToTypstMath("\\leftrightarrow")).toContain("<->")
  })

  it("maps set symbols", () => {
    expect(convertLatexToTypstMath("\\in")).toMatch(/in/)
    expect(convertLatexToTypstMath("\\subset")).toMatch(/subset/)
  })
})

describe("convertLatexToTypstMath - special cases", () => {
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

  it("handles degree expressions", () => {
    expect(convertLatexToTypstMath("^\\circ\\text{C}")).toContain("degree")
    expect(convertLatexToTypstMath("35.0^\\circ\\text{C}")).toContain("degree")
  })

  it("prevents bare leading hat from causing Typst syntax errors", () => {
    const result = convertLatexToTypstMath("^2")
    expect(result.startsWith("^")).toBe(false)
  })

  it("prevents bare leading underscore from causing Typst syntax errors", () => {
    const result = convertLatexToTypstMath("_1")
    expect(result.startsWith("_")).toBe(false)
  })

  it("unescapes markdown-escaped characters", () => {
    expect(convertLatexToTypstMath("\\_")).toContain("_")
    expect(convertLatexToTypstMath("\\{")).toContain("{")
  })
})

describe("convertLatexToTypstMath - sqrt with nth-root", () => {
  it("converts sqrt without index", () => {
    expect(convertLatexToTypstMath("\\sqrt{x}")).toContain("sqrt(x)")
  })

  it("converts nth-root with index", () => {
    const result = convertLatexToTypstMath("\\sqrt[3]{x}")
    expect(result).toContain("root(3, x)")
  })

  it("converts nth-root with nested content", () => {
    const result = convertLatexToTypstMath("\\sqrt[4]{\\frac{a}{b}}")
    expect(result).toContain("root(4, frac(a, b))")
  })

  it("handles missing braces after sqrt", () => {
    const result = convertLatexToTypstMath("\\sqrt")
    expect(result).not.toContain("sqrt(")
  })
})

describe("convertLatexToTypstMath - mod commands", () => {
  it("converts \\pmod with braces", () => {
    expect(convertLatexToTypstMath("\\pmod{n}")).toContain("mod(n)")
  })

  it("converts \\bmod", () => {
    const result = convertLatexToTypstMath("a \\bmod b")
    expect(result).toMatch(/a.*mod.*b/)
  })

  it("converts \\mod with braces", () => {
    const result = convertLatexToTypstMath("\\mod{n}")
    expect(result).toMatch(/mod.*n/)
  })

  it("handles \\pmod without braces", () => {
    const result = convertLatexToTypstMath("\\pmod")
    expect(result).toContain("mod")
  })
})

describe("convertLatexToTypstMath - newcommand with nested braces", () => {
  it("removes \\newcommand with simple body", () => {
    const result = convertLatexToTypstMath("\\newcommand{\\foo}{bar}")
    expect(result).not.toContain("foo")
    expect(result).not.toContain("newcommand")
  })

  it("removes \\newcommand with nested braces in body", () => {
    const result = convertLatexToTypstMath("\\newcommand{\\foo}{\\textbf{#1}}")
    expect(result).not.toContain("foo")
    expect(result).not.toContain("textbf")
  })

  it("removes \\newcommand with arguments", () => {
    const result = convertLatexToTypstMath("\\newcommand{\\foo}[1]{\\textbf{#1}}")
    expect(result).not.toContain("foo")
    expect(result).not.toContain("newcommand")
  })

  it("removes \\renewcommand with nested braces", () => {
    const result = convertLatexToTypstMath("\\renewcommand{\\bar}{\\text{hello}}")
    expect(result).not.toContain("bar")
    expect(result).not.toContain("renewcommand")
  })

  it("removes \\def", () => {
    const result = convertLatexToTypstMath("\\def\\x{value}")
    expect(result).not.toContain("def")
  })
})

describe("convertLatexToTypstMath - accents edge cases", () => {
  it("converts \\ddot", () => {
    expect(convertLatexToTypstMath("\\ddot{x}")).toContain("ddot(x)")
  })

  it("converts nested accents", () => {
    expect(convertLatexToTypstMath("\\hat{\\bar{x}}")).toContain("hat(bar(x))")
  })

  it("converts bare accent with single character", () => {
    const result = convertLatexToTypstMath("\\hat x")
    expect(result).toContain("hat(x)")
  })

  it("converts bare \\dot with single character", () => {
    const result = convertLatexToTypstMath("\\dot a")
    expect(result).toContain("dot(a)")
  })

  it("handles accent with no argument", () => {
    const result = convertLatexToTypstMath("\\hat")
    expect(result).toContain("hat")
  })
})

describe("convertLatexToTypstMath - binom/overset/underset fallback", () => {
  it("converts \\binom", () => {
    expect(convertLatexToTypstMath("\\binom{n}{k}")).toContain("binom(n, k)")
  })

  it("handles \\binom with missing braces", () => {
    const result = convertLatexToTypstMath("\\binom{n}")
    expect(result).toContain("binom")
  })

  it("converts \\overset", () => {
    const result = convertLatexToTypstMath("\\overset{a}{b}")
    expect(result).toContain("top(b, a)")
  })

  it("handles \\overset with missing braces", () => {
    const result = convertLatexToTypstMath("\\overset{a}")
    expect(result).not.toContain("top(")
  })

  it("converts \\underset", () => {
    const result = convertLatexToTypstMath("\\underset{a}{b}")
    expect(result).toContain("bottom(b, a)")
  })
})

describe("convertLatexToTypstMath - regression: no spaced-letter corruption for all LATEX_COMMAND_MAP entries", () => {
  const commands = [
    "alpha", "beta", "gamma", "theta", "pi", "omega", "varepsilon",
    "Gamma", "Delta", "Omega", "sum", "prod", "int", "iint", "oint",
    "partial", "nabla", "infty", "leq", "geq", "neq", "approx",
    "sim", "simeq", "equiv", "cong", "propto", "forall", "exists",
    "neg", "subset", "subseteq", "supset", "supseteq", "emptyset",
    "times", "cdot", "pm", "mp", "hbar", "ell", "aleph", "prime",
    "to", "rightarrow", "Rightarrow", "leftrightarrow", "iff",
    "mapsto", "nearrow", "searrow", "uparrow", "downarrow",
    "prec", "succ", "therefore", "because", "parallel", "perp",
    "oplus", "ominus", "otimes", "oslash", "odot", "amalg",
    "triangleleft", "triangleright", "dots", "cdots", "vdots", "ddots",
    "colon", "grad", "div", "curl", "rot",
  ]
  for (const cmd of commands) {
    it(`does not corrupt \\${cmd}`, () => {
      const result = convertLatexToTypstMath(`\\${cmd}`)
      expect(result).not.toMatch(/^[a-z]( [a-z])+$/)
      expect(result).not.toContain("  ")
    })
  }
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
    expect(result).toContain("integral")
  })

  it("renders markdown with math mixed with formatting", () => {
    const result = renderMarkdown("**bold** $\\frac{a}{b}$ *italic*")
    expect(result).toContain("#strong[bold]")
    expect(result).toContain("#emph[italic]")
    expect(result).toContain("frac(a, b)")
  })
})
