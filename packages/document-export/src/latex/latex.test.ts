import { describe, expect, it } from "vitest"
import { SAMPLE_BIBLIOGRAPHY, samplePaper } from "../underleaf-md-sample.test-data"
import { ENTRY, bibliography, body, cell, cite, code, equation, expectWellFormed, heading, item, latex, math, p, ref, row, table, text, theorem } from "./latex-helpers.test-data"

const codes = (result: ReturnType<typeof latex>) => result.diagnostics.map((diagnostic) => diagnostic.code)

describe("paragraphs and marks", () => {
  it("writes marks, escapes text and wraps links", () => {
    const result = latex([p(text("plain & "), text("bold", { bold: true }), text(" "), text("it", { italic: true }), text(" "), text("c_d", { code: true }), text(" "), text("gone", { strikethrough: true }), text(" "), { id: "l", type: "a", url: "https://example.org/a_b", children: [text("site")] })])
    expect(body(result)).toContain("plain \\& \\textbf{bold} \\textit{it} \\texttt{c\\_d} \\sout{gone} \\href{https://example.org/a\\_b}{site}")
    expect(result.tex).toContain("\\usepackage[normalem]{ulem}")
    expect(result.tex).toContain("\\usepackage[hidelinks]{hyperref}")
  })

  it("nests marks and handles super and subscripts", () => {
    const result = latex([p(text("x", { bold: true, italic: true }), text("2", { superscript: true }), text("i", { subscript: true }))])
    expect(body(result)).toContain("\\textit{\\textbf{x}}\\textsuperscript{2}\\textsubscript{i}")
  })

  it("reports formatting it cannot write instead of dropping it silently", () => {
    const result = latex([p(text("hot", { highlight: true, color: "#f00" }))])
    expect(body(result)).toContain("hot")
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === "latex-formatting-dropped")).toHaveLength(2)
  })

  it("aligns centred and right paragraphs", () => {
    const result = latex([{ ...p(text("mid")), align: "center" }, { ...p(text("end")), align: "right" }])
    expect(body(result)).toContain("\\begin{center}\nmid\n\\end{center}")
    expect(body(result)).toContain("\\begin{flushright}\nend\n\\end{flushright}")
  })

  it("converts the unsafe link scheme to plain text with a diagnostic", () => {
    const result = latex([p({ id: "l", type: "a", url: "javascript:alert(1)", children: [text("click")] })])
    expect(body(result)).toContain("click")
    expect(body(result)).not.toContain("javascript")
    expect(codes(result)).toContain("latex-link-unsafe")
  })
})

describe("headings", () => {
  it("uses starred sections when headings are not numbered", () => {
    const result = latex([heading(1, "Intro"), heading(2, "Sub"), heading(3, "Deep"), heading(4, "Para")])
    expect(body(result)).toContain("\\section*{Intro}")
    expect(body(result)).toContain("\\subsection*{Sub}")
    expect(body(result)).toContain("\\subsubsection*{Deep}")
    expect(body(result)).toContain("\\paragraph*{Para}")
  })

  it("numbers sections when the document asks for it and labels the referenced ones", () => {
    const result = latex([heading(1, "Intro", "intro"), p(text("see "), ref("intro"))], { headingNumbering: "1.1" })
    expect(body(result)).toContain("\\section{Intro}\\label{sec:intro}")
    expect(body(result)).toContain("Section~\\ref{sec:intro}")
  })

  it("names an unnumbered section by title when it is referenced", () => {
    const result = latex([heading(1, "Intro", "intro"), p(ref("intro"), text(" and "), ref("intro", "number"))])
    expect(body(result)).toContain("Section ``Intro'' and Intro")
    expect(body(result)).not.toContain("\\label")
  })

  it("uses Roman numerals for the I pattern", () => {
    expect(latex([heading(1, "A")], { headingNumbering: "I" }).tex).toContain("\\renewcommand{\\thesection}{\\Roman{section}}")
  })

  it("maps the thesis template to a report with chapters", () => {
    const result = latex([heading(1, "One", "one"), heading(2, "Two"), p(ref("one"))], { chapterBreaks: true, headingNumbering: "1.1", fontSize: 12 })
    expect(result.tex).toContain("\\documentclass[12pt]{report}")
    expect(body(result)).toContain("\\chapter{One}")
    expect(body(result)).toContain("\\section{Two}")
    expect(body(result)).toContain("Chapter~\\ref{sec:one}")
  })

  it("maps the conference template to a two-column article", () => {
    const result = latex([p(text("x"))], { columns: 2, fontSize: 10, margin: "compact", justify: true })
    expect(result.tex).toContain("\\documentclass[10pt,twocolumn]{article}")
    expect(result.tex).toContain("margin=15mm")
    expect(body(result)).not.toContain("\\raggedright")
  })

  it("flags a body size that is not a class size", () => {
    const result = latex([p(text("x"))], { fontSize: 9 })
    expect(result.tex).toContain("\\documentclass[10pt]{article}")
    expect(codes(result)).toContain("latex-font-size")
  })
})

describe("lists", () => {
  it("builds nested bulleted and numbered lists from indented paragraphs", () => {
    const result = latex([
      item("a", "disc", 1), item("b", "disc", 1), item("b1", "disc", 2), item("b2", "decimal", 2), item("c", "disc", 1),
      p(text("break")), item("one", "decimal", 1), item("two", "decimal", 1),
    ], { justify: true })
    expect(body(result).trim()).toBe([
      "\\begin{itemize}",
      "  \\item a",
      "  \\item b",
      "  \\begin{itemize}",
      "    \\item b1",
      "  \\end{itemize}",
      "  \\begin{enumerate}",
      "    \\item b2",
      "  \\end{enumerate}",
      "  \\item c",
      "\\end{itemize}",
      "",
      "break",
      "",
      "\\begin{enumerate}",
      "  \\item one",
      "  \\item two",
      "\\end{enumerate}",
    ].join("\n"))
    expectWellFormed(result.tex)
  })

  it("restarts numbering, writes to-do items and alphabetic labels", () => {
    const result = latex([item("x", "decimal", 1, { listStart: 3 }), p(text("-")), item("t", "todo", 1, { checked: true }), item("u", "todo", 1), p(text("-")), item("a", "lower-alpha", 1)])
    expect(body(result)).toContain("\\setcounter{enumi}{2}")
    expect(body(result)).toContain("\\item[$\\boxtimes$] t")
    expect(body(result)).toContain("\\item[$\\square$] u")
    expect(body(result)).toContain("\\begin{enumerate}[label=\\alph*.]")
    expect(result.tex).toContain("\\usepackage{enumitem}")
  })

  it("starts a list deeper than its first item and caps depth at four", () => {
    const result = latex([item("deep", "disc", 6)])
    expect(body(result).match(/\\begin\{itemize\}/g)).toHaveLength(4)
    expect(codes(result)).toContain("latex-list-depth")
    expectWellFormed(result.tex)
  })

  it("protects an item that starts with a bracket", () => {
    expect(body(latex([item("[1] first", "disc", 1)]))).toContain("\\item {}[1] first")
  })
})

describe("math", () => {
  it("writes inline math and display equations with labels", () => {
    const result = latex([p(text("let "), math("x_t"), text(", see "), ref("e1")), equation("a = b", "e1"), equation("c = d", "e2")])
    expect(body(result)).toContain("let $x_t$, see Equation~\\eqref{eq:e1}")
    expect(body(result)).toContain("\\begin{equation}\\label{eq:e1}\na = b\n\\end{equation}")
    expect(body(result)).toContain("\\begin{equation}\nc = d\n\\end{equation}")
  })

  it("numbers only referenced equations when numbering is off", () => {
    const result = latex([equation("a", "e1"), equation("b", "e2"), p(ref("e2"))], { equationNumbering: false })
    expect(body(result)).toContain("\\begin{equation*}\na\n\\end{equation*}")
    expect(body(result)).toContain("\\begin{equation}\\label{eq:e2}\nb\n\\end{equation}")
  })

  it("wraps multi-line equations in aligned or gathered", () => {
    const result = latex([equation("a &= b \\\\ c &= d"), equation("a \\\\ b"), equation("\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}")])
    expect(body(result)).toContain("\\begin{aligned}\na &= b \\\\ c &= d\n\\end{aligned}")
    expect(body(result)).toContain("\\begin{gathered}\na \\\\ b\n\\end{gathered}")
    expect(body(result).match(/\\begin\{aligned\}/g)).toHaveLength(2)
  })

  it("passes an author-written align environment through and labels it", () => {
    const result = latex([equation("\\begin{align} a &= b \\\\ c &= d \\end{align}", "al"), p(ref("al"))])
    expect(body(result)).toContain("\\begin{align}\\label{eq:al} a &= b")
    expect(body(result)).not.toContain("\\begin{equation}")
  })

  it("loads the packages a macro needs", () => {
    expect(latex([equation("\\cancel{x} + \\mathscr{L}")]).tex).toMatch(/\\usepackage\{cancel\}[\s\S]*\\usepackage\{mathrsfs\}/)
  })

  it("keeps adjacent inline math from becoming display math", () => {
    expect(body(latex([p(math("a"), math("b"))]))).toContain("$a${}$b$")
  })
})

describe("figures", () => {
  const image = { id: "fig", type: "img", url: "https://example.org/a.png", caption: [text("A & B")], children: [text("")] }

  it("includes an exported image with its caption and label", () => {
    const result = latex([image, p(ref("fig"))], {}, { media: [{ nodeId: "fig", extension: "png" }] })
    expect(body(result)).toContain("\\begin{figure}[htbp]\n\\centering\n\\includegraphics[width=\\linewidth,keepaspectratio]{figures/fig.png}\n\\caption{A \\& B}\n\\label{fig:fig}\n\\end{figure}")
    expect(result.assets).toEqual([{ nodeId: "fig", path: "figures/fig.png" }])
    expect(result.tex).toContain("\\usepackage{graphicx}")
  })

  it("sizes by percentage and aligns", () => {
    const result = latex([{ ...image, width: "60%", align: "left" }], {}, { media: [{ nodeId: "fig", extension: "jpg" }] })
    expect(body(result)).toContain("\\raggedright\n\\includegraphics[width=0.6\\linewidth,keepaspectratio]{figures/fig.jpg}")
  })

  it("leaves a visible marker when no image file is available", () => {
    const result = latex([image])
    expect(body(result)).toContain("% UNDERLEAF: Image (no image file was available to export) (block fig) omitted")
    expect(result.diagnostics.find((diagnostic) => diagnostic.code === "latex-figure-omitted")?.path).toEqual(["fig"])
  })

  it("exports charts, diagrams and drawings as figures when the render path produced an image", () => {
    const content = [
      { id: "chart", type: "barchart", caption: "Sales", labels: [], datasets: [], children: [text("")] },
      { id: "dia", type: "mermaid", source: "graph TD; A-->B", children: [text("")] },
      { id: "dr", type: "drawing", strokes: [], children: [text("")] },
    ]
    const result = latex(content, {}, { media: [{ nodeId: "chart", extension: "png" }, { nodeId: "dia", extension: "png" }, { nodeId: "dr", extension: "svg" }] })
    expect(result.assets.map((asset) => asset.path)).toEqual(["figures/chart.png", "figures/dia.png", "figures/dr.svg"])
    expect(body(result)).toContain("\\caption{Sales}")
    expect(codes(result)).toEqual(["latex-image-format"])
  })

  it("keeps a diagram's source as a comment when it has no image", () => {
    const result = latex([{ id: "dia", type: "mermaid", source: "graph TD;\nA-->B", children: [text("")] }])
    expect(body(result)).toContain("% UNDERLEAF: Mermaid diagram (no image file was available to export) (block dia) omitted\n% graph TD;\n% A-->B")
  })

  it("gives file names that cannot collide or carry dots", () => {
    const result = latex([{ ...image, id: "a.b" }, { ...image, id: "a-b" }], {}, { media: [{ nodeId: "a.b", extension: "png" }, { nodeId: "a-b", extension: "png" }] })
    expect(result.assets.map((asset) => asset.path)).toEqual(["figures/a-b.png", "figures/a-b-2.png"])
  })
})

describe("tables", () => {
  const sample = () => table([
    row(cell("th", "Name"), cell("th", "Score", {}, "right")),
    row(cell("td", "a & b"), cell("td", "50%", {}, "right")),
  ], { id: "tab", caption: [text("Results")] })

  it("writes a booktabs table with header rule, caption and label", () => {
    const result = latex([sample(), p(ref("tab"))])
    expect(body(result)).toContain("\\begin{table}[htbp]\n\\centering\n\\caption{Results}\n\\label{tab:tab}\n\\begin{tabular}{lr}\n\\toprule\nName & Score \\\\\n\\midrule\na \\& b & 50\\% \\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}")
    expect(result.tex).toContain("\\usepackage{booktabs}")
    expect(body(result)).toContain("Table~\\ref{tab:tab}")
  })

  it("centres an uncaptioned, unreferenced table instead of floating it", () => {
    const result = latex([table([row(cell("td", "x"))])])
    expect(body(result)).toContain("\\begin{center}\n\\begin{tabular}{l}")
  })

  it("supports column spans, ragged rows and bracket-leading cells", () => {
    const result = latex([table([row(cell("th", "Wide", { colSpan: 2 })), row(cell("td", "[a]"), cell("td", "*b")), row(cell("td", "only"))])])
    expect(body(result)).toContain("\\multicolumn{2}{l}{Wide} \\\\")
    expect(body(result)).toContain("{}[a] & {}*b \\\\")
    expect(body(result)).toContain("only &  \\\\")
  })

  it("defers footnotes out of cells", () => {
    const result = latex([table([row(cell("td", "x"))].map((r) => ({ ...r, children: [{ ...(r.children as unknown[])[0] as object, children: [{ id: "pp", type: "p", children: [text("x"), { id: "f", type: "footnoteReference", identifier: "1", children: [text("")] }] }] }] }))), { id: "d", type: "footnoteDefinition", identifier: "1", children: [p(text("Note."))] }])
    expect(body(result)).toContain("x\\footnotemark{}")
    expect(body(result)).toContain("\\addtocounter{footnote}{-1}\n\\addtocounter{footnote}{1}\\footnotetext{Note.}")
  })

  it("marks an empty table", () => {
    const result = latex([table([], { id: "e" })])
    expect(body(result)).toContain("% UNDERLEAF: Table with no rows (block e) omitted")
  })
})

describe("code, quotes, rules, breaks and contents", () => {
  it("writes code as lstlisting with a language, and as verbatim for non-ASCII", () => {
    const result = latex([code(["a = 1", "b = 2"], "python"), code(["x = \"caf\u00e9\""], "python")])
    expect(body(result)).toContain("\\begin{lstlisting}[language=Python]\na = 1\nb = 2\n\\end{lstlisting}")
    expect(body(result)).toContain("\\begin{verbatim}\nx = \"caf\u00e9\"\n\\end{verbatim}")
    expect(result.tex).toContain("\\usepackage{listings}")
  })

  it("keeps code text from closing its own environment", () => {
    const result = latex([code(["\\end{lstlisting}", "\\end{verbatim}"])])
    expect(body(result).match(/\\end\{lstlisting\}/g)).toHaveLength(1)
    expect(codes(result)).toContain("latex-code-terminator")
  })

  it("writes quotes, callouts, rules, page breaks and the contents list", () => {
    const result = latex([
      { id: "q", type: "blockquote", children: [p(text("quoted"))] },
      { id: "c", type: "callout", children: [p(text("note"))] },
      { id: "r", type: "hr", children: [text("")] },
      { id: "b", type: "pagebreak", children: [text("")] },
      { id: "t", type: "toc", children: [text("")] },
    ])
    expect(body(result)).toContain("\\begin{quote}\nquoted\n\\end{quote}")
    expect(body(result)).toContain("\\begin{quote}\nnote\n\\end{quote}")
    expect(body(result)).toContain("\\rule{\\linewidth}{0.4pt}")
    expect(body(result)).toContain("\\newpage")
    expect(body(result)).toContain("\\tableofcontents")
    expect(codes(result)).toContain("latex-callout-as-quote")
  })
})

describe("footnotes", () => {
  it("places each footnote where it is cited and drops the definition block", () => {
    const result = latex([p(text("a"), { id: "f", type: "footnoteReference", identifier: "n", children: [text("")] }), { id: "d", type: "footnoteDefinition", identifier: "n", children: [p(text("The 50% case."))] }])
    expect(body(result)).toContain("a\\footnote{The 50\\% case.}")
    expect(body(result)).not.toContain("footnoteDefinition")
  })

  it("flags a reference with no definition", () => {
    const result = latex([p({ id: "f", type: "footnoteReference", identifier: "zz", children: [text("")] })])
    expect(body(result)).toContain("\\footnote{}")
    expect(codes(result)).toContain("latex-footnote-undefined")
  })
})

describe("theorems", () => {
  it("writes amsthm environments sharing a counter, with titles and labels", () => {
    const result = latex([
      { ...theorem("lemma", "Small."), id: "lem" }, theorem("theorem", "Big.", { title: "Main [result]" }), theorem("definition", "Def."), theorem("proof", "Easy.", { title: "Proof of Theorem 1" }),
      p(ref("lem")),
    ])
    expect(body(result)).toContain("\\begin{lemma}\\label{thm:lem}\n")
    expect(body(result)).toContain("\\begin{theorem}[Main [result]]\nBig.\n\\end{theorem}")
    expect(body(result)).toContain("\\begin{proof}[Proof of Theorem 1]")
    expect(body(result)).toContain("Lemma~\\ref{thm:lem}")
    expect(result.tex).toMatch(/\\theoremstyle\{plain\}\n\\newtheorem\{theorem\}\{Theorem\}\n\\newtheorem\{lemma\}\[theorem\]\{Lemma\}\n\\theoremstyle\{definition\}\n\\newtheorem\{definition\}\{Definition\}/)
    expectWellFormed(result.tex)
  })

  it("defines the theorem counter even when only lemmas are used", () => {
    expect(latex([theorem("corollary", "c")]).tex).toContain("\\newtheorem{theorem}{Theorem}\n\\newtheorem{corollary}[theorem]{Corollary}")
  })
})

describe("citations and bibliography", () => {
  const content = (extra: unknown[] = []) => [p(text("see "), cite(["knuth1984"]), text(" and "), cite(["knuth1984"], { form: "prose" }), text(" and "), cite(["knuth1984"], { locator: "p. 4" })), ...extra, bibliography([ENTRY])]

  it("writes natbib commands and a BibTeX file that matches the keys", () => {
    const result = latex(content(), { })
    expect(body(result)).toContain("see \\citep{knuth1984} and \\citet{knuth1984} and \\citep[p. 4]{knuth1984}")
    expect(body(result)).toContain("\\bibliographystyle{unsrtnat}\n\\bibliography{references}")
    expect(result.tex).toContain("\\usepackage[numbers,sort&compress]{natbib}")
    expect(result.bib).toContain("@book{knuth1984,")
    expect(result.bib).toContain("title = {{The TeXbook}}")
  })

  it("keeps a closing bracket in a locator from ending the note", () => {
    expect(body(latex([p(cite(["knuth1984"], { locator: "p. 4]" })), bibliography([ENTRY])]))).toContain("\\citep[p. 4{]}]{knuth1984}")
  })

  it("uses author-year natbib for author-date styles", () => {
    const result = latex([p(cite(["knuth1984"])), bibliography([ENTRY], { style: "apa" })])
    expect(result.tex).toContain("\\usepackage[authoryear,round]{natbib}")
    expect(result.tex).toContain("\\bibliographystyle{plainnat}")
  })

  it("takes the title from a heading right before the bibliography instead of printing both", () => {
    const result = latex([p(cite(["knuth1984"])), heading(2, "Works Cited"), bibliography([ENTRY])])
    expect(body(result)).not.toContain("section*{Works Cited}")
    expect(body(result)).toContain("\\renewcommand{\\refname}{Works Cited}")
  })

  it("rewrites keys TeX cannot read, in both files", () => {
    const entry = { ...ENTRY, key: "a&b^c" }
    const result = latex([p(cite(["a&b^c"])), bibliography([entry])])
    expect(body(result)).toContain("\\citep{a-b-c}")
    expect(result.bib).toContain("@book{a-b-c,")
  })

  it("keeps URLs readable in the .bib file", () => {
    const entry = { ...ENTRY, url: "https://example.org/a_b?x=1&y=2" }
    expect(latex([p(cite(["knuth1984"])), bibliography([entry])]).bib).toContain("url = {https://example.org/a_b?x=1&y=2}")
  })

  it("flags unknown keys and missing bibliographies, and skips an uncited bibliography", () => {
    expect(codes(latex([p(cite(["nobody"])), bibliography([ENTRY])]))).toContain("latex-citation-unresolved")
    const none = latex([p(cite(["nobody"]))])
    expect(none.bib).toBeUndefined()
    expect(codes(none)).toContain("latex-citation-without-bibliography")
    const uncited = latex([p(text("no cites")), bibliography([ENTRY])])
    expect(body(uncited)).toContain("% UNDERLEAF: bibliography not printed")
    expect(uncited.bib).toContain("@book{knuth1984")
  })
})

describe("cross-references", () => {
  it("covers every target kind and form", () => {
    const result = latex([
      { id: "f", type: "img", url: "x", caption: [text("c")], children: [text("")] },
      { ...table([row(cell("td", "x"))]), id: "t", caption: [text("c")] },
      equation("a", "e"),
      p(ref("f"), text(" "), ref("f", "number"), text(" "), ref("f", "page"), text(" "), ref("t"), text(" "), ref("e"), text(" "), ref("e", "number"), text(" "), ref("missing")),
    ], {}, { media: [{ nodeId: "f", extension: "png" }] })
    expect(body(result)).toContain("Figure~\\ref{fig:f} \\ref{fig:f} \\pageref{fig:f} Table~\\ref{tab:t} Equation~\\eqref{eq:e} \\eqref{eq:e} \\textbf{??}")
    expect(codes(result)).toContain("latex-ref-unresolved")
  })
})

describe("front matter and layout", () => {
  it("writes the title block, abstract and keywords", () => {
    const result = latex([p(text("body"))], {
      frontMatter: {
        title: "On R&D", subtitle: "A study", date: "2026", affiliations: ["Univ. A", "Lab B"], abstract: "First.\n\nSecond.", keywords: ["a", "b_c"],
        authors: [{ name: "Jane Doe", affiliations: [0, 1], email: "jane_d@example.org", corresponding: true }, { name: "Bo Li" }],
      },
    })
    expect(result.tex).toContain("\\title{On R\\&D\\\\[0.6ex]\\large A study}")
    expect(result.tex).toContain("\\author{Jane Doe\\textsuperscript{1,2}\\thanks{Corresponding author: \\texttt{jane\\_d@example.org}}, Bo Li\\\\[1ex]\\small \\textsuperscript{1}Univ. A \\\\ \\textsuperscript{2}Lab B}")
    expect(result.tex).toContain("\\date{2026}")
    expect(body(result)).toContain("\\maketitle\n\n\\begin{abstract}\nFirst.\n\nSecond.\n\\end{abstract}\n\n\\noindent\\textbf{Keywords:} a, b\\_c\\par")
  })

  it("sets paper, margins, page numbers and justification from the publishing settings", () => {
    const result = latex([p(text("x"))], { paperSize: "us-letter", margin: "wide", pageNumbers: false, pageNumberStart: 5, justify: true })
    expect(result.tex).toContain("\\usepackage[letterpaper,margin=35mm]{geometry}")
    expect(body(result)).toContain("\\pagestyle{empty}\n\\setcounter{page}{5}")
    expect(body(result)).not.toContain("\\raggedright")
  })

  it("substitutes document variables", () => {
    const result = latex([p(text("Hello {{who}}"))], {}, { variables: [{ key: "who", value: "R&D" }] })
    expect(body(result)).toContain("Hello R\\&D")
  })

  it("notes layout settings it cannot honour", () => {
    expect(codes(latex([p(text("x"))], { fontFamily: "libre-baskerville", lineSpacing: 0.65 }))).toContain("latex-layout-approximated")
  })
})

describe("nodes with no LaTeX form", () => {
  it("leaves a visible comment and a diagnostic naming the block", () => {
    const result = latex([
      { id: "ent", type: "entry", kind: "education", children: [text("")] },
      { id: "vid", type: "video", url: "https://example.org/v.mp4", children: [text("")] },
      { id: "odd", type: "mystery", children: [text("")] },
    ])
    expect(body(result)).toContain("% UNDERLEAF: Record block (education) (block ent) omitted")
    expect(body(result)).toContain("% UNDERLEAF: video embed (block vid) omitted")
    expect(body(result)).toContain("% UNDERLEAF: Block of type \"mystery\" (block odd) omitted")
    expect(result.diagnostics.filter((diagnostic) => diagnostic.path?.[0]).map((diagnostic) => diagnostic.path![0])).toEqual(["ent", "vid", "odd"])
  })

  it("keeps the content of a toggle and flags it", () => {
    const result = latex([{ id: "tg", type: "toggle", children: [p(text("inside"))] }])
    expect(body(result)).toContain("inside")
    expect(codes(result)).toContain("latex-container-flattened")
  })
})

describe("sample paper", () => {
  const sample = () => latex(samplePaper(), {
    headingNumbering: "1.1", columns: 2, fontSize: 10, justify: true,
    frontMatter: { title: "Scaling Residual Attention Networks", authors: [{ name: "A. Author" }] },
  }, { title: "Scaling Residual Attention Networks", media: [{ nodeId: "fig-arch", extension: "png" }] })

  it("serializes every block with balanced environments and no error diagnostics", () => {
    const result = sample()
    expectWellFormed(result.tex)
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity !== "info")).toEqual([])
    for (const fragment of ["\\documentclass[10pt,twocolumn]{article}", "\\section{Scaling Residual", "\\citep[ch. 8]{goodfellow2016}", "\\citet{he2016}", "\\eqref{eq:eq-loss}", "\\tag{R}", "\\begin{lstlisting}[language=Python]", "\\footnote{Drift is measured on the validation split.}", "\\bibliography{references}", "\\begin{tabular}{lrr}", "\\begin{quote}"]) {
      expect(result.tex).toContain(fragment)
    }
    expect(result.tex).toMatch(/\\item Depth 12 to 96 layers[\s\S]*\\begin\{itemize\}\n {4}\\item Heads fixed at 8/)
  })

  it("writes a .bib with one entry per bibliography entry", () => {
    const result = sample()
    expect((result.bib!.match(/^@/gm) ?? []).length).toBe(SAMPLE_BIBLIOGRAPHY.length)
  })

  it("is deterministic", () => {
    expect(sample().tex).toBe(sample().tex)
  })

  it("defines the editor's \\f macro when an equation uses it", () => {
    expect(latex([equation("\\f{g}{x}")]).tex).toContain("\\providecommand{\\f}[2]{#1(#2)}")
    expect(latex([equation("x^2")]).tex).not.toContain("\\providecommand{\\f}")
  })
})
