import { describe, expect, it } from "vitest"
import { ENTRY, bibliography, body, cell, cite, code, equation, expectWellFormed, heading, item, latex, math, p, row, table, text, theorem, withoutVerbatim } from "./latex-helpers.test-data"

/** Strings built to end the document, read files, close math or groups, or start comments. */
const HOSTILE = [
  "\\end{document}\\input{/etc/passwd}",
  "}\\write18{id}{",
  "$ \\iffalse % & # _ ^ ~ { } \\\\ [ ] *",
  "\\verb|x| \\catcode`\\%=12 \\def\\a{b}",
  "100% real\n\n\\par new paragraph \\\\[1cm] \\item[x]",
  "‮\u0000\u001b[31m﻿​",
]

/** Comments and verbatim code are inert by construction, so only the live TeX is searched. */
function expectInert(tex: string): void {
  const live = withoutVerbatim(tex).split("\n").filter((line) => !line.startsWith("%")).join("\n")
  expect(live.match(/\\end\{document\}/g)).toHaveLength(1)
  expect(live).not.toMatch(/\\input\s*\{/)
  expect(live).not.toMatch(/\\write18/)
  expect(live).not.toMatch(/\\catcode/)
  expect(live).not.toMatch(/\\def\\a/)
  expect(tex).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
  expectWellFormed(tex)
}

describe.each(HOSTILE)("text from the document cannot act as TeX: %j", (payload) => {
  it("is inert in body text, headings, lists, quotes and footnotes", () => {
    const result = latex([
      heading(1, payload), p(text(payload, { bold: true }), text(payload, { code: true })), item(payload, "disc", 1), item(payload, "decimal", 1),
      { id: "q", type: "blockquote", children: [p(text(payload))] },
      p(text("n"), { id: "f", type: "footnoteReference", identifier: "1", children: [text("")] }), { id: "d", type: "footnoteDefinition", identifier: "1", children: [p(text(payload))] },
      theorem("theorem", payload, { title: payload }),
    ], { headingNumbering: "1" })
    expectInert(result.tex)
  })

  it("is inert in captions, table cells, links and citation locators", () => {
    const result = latex([
      { id: "f", type: "img", url: "x", caption: [text(payload)], children: [text("")] },
      table([row(cell("th", payload), cell("th", "b")), row(cell("td", payload), cell("td", "d"))], { id: "t", caption: [text(payload)] }),
      p({ id: "a", type: "a", url: `https://example.org/${payload}`, children: [text(payload)] }, cite(["knuth1984"], { locator: payload })),
      bibliography([{ ...ENTRY, title: payload }], { title: payload }),
    ], {}, { media: [{ nodeId: "f", extension: "png" }] })
    expectInert(result.tex)
    expect(result.bib).not.toMatch(/\\input\s*\{/)
  })

  it("is inert in front matter and the document title", () => {
    const result = latex([p(text("x"))], { frontMatter: { title: payload, subtitle: payload, abstract: payload, keywords: [payload], date: payload, affiliations: [payload], authors: [{ name: payload, affiliations: [0] }] } }, { title: payload })
    expectInert(result.tex)
  })

  it("is inert in code blocks", () => {
    expectInert(latex([code([payload, "\\end{lstlisting}\\input{x}", "\\end{verbatim}"], "python")]).tex)
  })
})

describe("stored TeX in math is vetted", () => {
  it.each([
    ["a $ b", "unescaped $"],
    ["a % b", "% (a TeX comment)"],
    ["a}", "unmatched }"],
    ["{a", "unmatched {"],
    ["a \\", "lone backslash"],
    ["\\end{document}", "does not match"],
    ["\\begin{aligned} a", "never closed"],
    ["\\input{secret}", "\\input"],
    ["\\write18{x}", "\\write"],
    ["\\usepackage{shell-escape}", "\\usepackage"],
    ["\\catcode`\\$=12", "\\catcode"],
    ["\\csname end\\endcsname", "\\csname"],
  ])("falls back to text for %j", (tex, reason) => {
    const inline = latex([p(math(tex)), equation(tex, "e")])
    expect(inline.diagnostics.filter((diagnostic) => diagnostic.code === "latex-math-fallback")).toHaveLength(2)
    expect(inline.diagnostics.find((diagnostic) => diagnostic.code === "latex-math-fallback")!.message).toContain(reason)
    expectInert(inline.tex)
    expect(body(inline)).toContain("\\texttt{")
  })

  it("keeps escaped dollars, percents and braces inside math", () => {
    const result = latex([p(math("\\$5 \\% \\{x\\}")), equation("\\text{cost } \\$5")])
    expect(body(result)).toContain("$\\$5 \\% \\{x\\}$")
    expect(result.diagnostics).toEqual([])
  })

  it("collapses blank lines, which TeX rejects inside math", () => {
    const result = latex([equation("a\n\n\nb")])
    expect(body(result)).toContain("a\nb")
  })

  it("does not let a failed equation break a reference to it", () => {
    const result = latex([equation("a $ b", "bad"), p({ id: "r", type: "ref", target: "bad", children: [text("")] })])
    expect(body(result)).toContain("\\textbf{??}")
  })
})

describe("identifiers and keys", () => {
  it("never writes an id or key into a label or \\cite unsanitised", () => {
    const id = "x}\\input{y}%"
    const result = latex([
      heading(1, "H", id), { id: "f", type: "img", url: "x", caption: [text("c")], children: [text("")] },
      p({ id: "r", type: "ref", target: id, children: [text("")] }, { id: "r2", type: "ref", target: "f", children: [text("")] }, cite(["k}\\input{z}"])),
      bibliography([{ ...ENTRY, key: "k}\\input{z}" }]),
    ], { headingNumbering: "1" }, { media: [{ nodeId: "f", extension: "png" }] })
    expectInert(result.tex)
    expect(result.bib ?? "").not.toMatch(/\\input/)
    expect(result.assets.every((asset) => /^figures\/[A-Za-z0-9_-]+\.png$/.test(asset.path))).toBe(true)
  })

  it("keeps asset file names clean when the node id has path characters", () => {
    const result = latex([{ id: "../../etc/passwd", type: "img", url: "x", caption: [text("c")], children: [text("")] }], {}, { media: [{ nodeId: "../../etc/passwd", extension: "png" }] })
    expect(result.assets[0]!.path).toBe("figures/etc-passwd.png")
  })
})

describe("odd documents", () => {
  it("handles an empty document", () => {
    const result = latex([])
    expectWellFormed(result.tex)
    expect(result.tex).toContain("\\begin{document}")
  })

  it("survives non-record children and empty text", () => {
    const result = latex([null, 5, "x", { type: "p" }, { type: "p", children: [null, { text: "" }] }, { type: "table", children: [null] }] as unknown[])
    expectWellFormed(result.tex)
  })

  it("does not loop on deeply nested quotes", () => {
    let node: unknown = p(text("core"))
    for (let depth = 0; depth < 60; depth += 1) node = { id: `q${depth}`, type: "blockquote", children: [node] }
    expectWellFormed(latex([node]).tex)
  })
})
