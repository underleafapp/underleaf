import { describe, expect, it } from "vitest"
import { applyNativeDocumentOperations, type NativeDocumentState } from "@underleaf/document-core/operations"
import { createBlankDocument } from "@underleaf/document-core/create"
import { designIssues } from "@underleaf/document-core/design-policy"
import { expandMarkdownOperations, underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { renderPrintHtml } from "./print/print-document"

/** Failures seen in agent benchmark runs: each used to be silent or to cost the agent a second write. */

function state(markdown: string): NativeDocumentState {
  const blank = createBlankDocument("Untitled document", { id: "doc-1", createdAt: "2026-11-30T00:00:00.000Z" })
  const base: NativeDocumentState = { content: [], title: blank.title, publishing: blank.publishing, variables: [] }
  const expanded = expandMarkdownOperations(base, [{ name: "insertMarkdown", args: { markdown } }], "op-1")
  if (!expanded.ok) throw new Error(expanded.error)
  const applied = applyNativeDocumentOperations(base, expanded.operations as never)
  if (!applied.success) throw new Error(applied.error)
  return applied.state
}

function apply(current: NativeDocumentState, operations: Array<{ name: string; args: Record<string, unknown> }>) {
  const expanded = expandMarkdownOperations(current, operations, "op-2")
  if (!expanded.ok) return { error: expanded.error }
  const applied = applyNativeDocumentOperations(current, expanded.operations as never)
  if (!applied.success) return { error: applied.error }
  return { state: applied.state }
}

describe("figure fence attributes", () => {
  it("takes caption and width from the info string of every figure fence", () => {
    const chart = codec.parse('```chart {#fig-a} caption="Actual availability." width="60%"\n{"chartType":"bar","labels":["A"],"datasets":[{"data":[1]}]}\n```')
    expect(chart.content[0]).toMatchObject({ id: "fig-a", type: "barchart", caption: "Actual availability.", width: "60%" })
    expect(chart.diagnostics).toEqual([])
    const plot = codec.parse('```plot {#fig-p caption="Two curves."}\n{"functions":["1/x"],"xMin":1,"xMax":8}\n```')
    expect(plot.content[0]).toMatchObject({ id: "fig-p", type: "plot", caption: "Two curves." })
    const drawing = codec.parse('```drawing {#fig-d} caption="Flow."\n[{"kind":"rect","id":"a","at":[10,10],"size":[20,10],"label":"A"}]\n```')
    expect(drawing.content[0]).toMatchObject({ id: "fig-d", type: "drawing", caption: "Flow." })
  })

  it("lets the JSON body win over the info string", () => {
    const parsed = codec.parse('```chart {#fig-a} caption="Info."\n{"labels":["A"],"datasets":[{"data":[1]}],"caption":"Body."}\n```')
    expect(parsed.content[0]).toMatchObject({ caption: "Body." })
  })

  it("warns about an info attribute it cannot use instead of dropping it quietly", () => {
    const parsed = codec.parse('```chart {#fig-a} title="Uptime"\n{"labels":["A"],"datasets":[{"data":[1]}]}\n```')
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(["markdown-fence-attribute-ignored"])
    expect(parsed.diagnostics[0]!.message).toContain("title=")
  })
})

describe("cover page in the front matter", () => {
  it("cover: true adds a cover built from the title block in the same write", () => {
    const doc = state("---\ntitle: Platform Reliability Report\nsubtitle: Q3 2026\ncover: true\n---\n\nBody.")
    expect(doc.publishing.coverPage).toEqual({ enabled: true })
    expect(doc.publishing.frontMatter).toMatchObject({ title: "Platform Reliability Report", subtitle: "Q3 2026" })
  })

  it("a cover map sets its fields, with organization as the cover's organisation line", () => {
    const doc = state("---\ntitle: Report\ncover:\n  organization: Northwind Logistics\n  variant: minimal\n  lines:\n    - \"Prepared by: SRE\"\n---\n\nBody.")
    expect(doc.publishing.coverPage).toEqual({ enabled: true, college: "Northwind Logistics", variant: "minimal", lines: [{ label: "Prepared by", value: "SRE" }] })
  })

  it("refuses an unknown cover field and names the ones it takes", () => {
    const parsed = codec.parse("---\ntitle: Report\ncover:\n  colour: red\n---\n\nBody.")
    expect(parsed.diagnostics[0]).toMatchObject({ code: "front-matter-invalid", severity: "error" })
    expect(parsed.diagnostics[0]!.message).toMatch(/unknown field colour.*organization/)
  })
})

describe("replaceText that finds nothing", () => {
  it("refuses an edit to text an earlier operation in the batch changed, and says so (no guessing)", () => {
    const doc = state("# Summary {#sec-sum}\n\nMean time to recover fell from 48 to 31 minutes. {#p-sum}")
    const result = apply(doc, [
      { name: "replaceText", args: { find: "31 minutes", replace: "29 minutes" } },
      { name: "replaceText", args: { find: "fell from 48 to 31 minutes.", replace: "fell from 48 to 29 minutes. Table 2 has the rest." } },
    ])
    expect(result.error).toMatch(/an earlier operation in this batch changed that text/)
  })

  it("points at the closest passage when the text was reworded", () => {
    const doc = state("# Summary {#sec-sum}\n\nMean time to recover fell from 48 to 31 minutes. {#p-sum}")
    const result = apply(doc, [{ name: "replaceText", args: { find: "Mean time to repair fell from 48 to 31 minutes.", replace: "x" } }])
    expect(result.error).toContain('Closest text, in {#p-sum}: "Mean time to recover fell from 48 to 31 minutes."')
  })

  it("reports every failed operation of a batch at once and applies nothing", () => {
    const doc = state("First paragraph. {#p-1}\n\nSecond paragraph. {#p-2}")
    const expanded = expandMarkdownOperations(doc, [
      { name: "replaceText", args: { find: "First", replace: "1st" } },
      { name: "replaceText", args: { find: "Thirdly", replace: "x" } },
      { name: "replaceText", args: { find: "Second", replace: "2nd" } },
      { name: "insertMarkdown", args: { markdown: "New.", afterId: "missing" } },
    ], "op-3")
    expect(expanded.ok).toBe(false)
    if (expanded.ok) return
    expect(expanded.failures?.map((failure) => failure.operationIndex)).toEqual([1, 3])
    expect(expanded.error).toMatch(/^2 of 4 operations failed and nothing was applied/)
  })

  it("adds no guess when nothing is close", () => {
    const doc = state("Mean time to recover fell. {#p-sum}")
    expect(apply(doc, [{ name: "replaceText", args: { find: "quarterly revenue grew", replace: "x" } }]).error).not.toContain("Closest")
  })
})

describe("callout titles", () => {
  it("prints the title the Markdown set", async () => {
    const doc = state('::: {.callout variant="tip" title="Key takeaway"}\nMost downtime came from failovers.\n:::')
    const { html } = await renderPrintHtml({ title: "Callouts", content: doc.content } as never)
    expect(html).toContain("Key takeaway")
    expect(html).toContain("Most downtime came from failovers.")
  })
})

describe("table of contents heading", () => {
  it("flags a Contents heading right before the table of contents", () => {
    const content = [
      { id: "h", type: "h1", children: [{ text: "Contents" }] },
      { id: "t", type: "toc", children: [{ text: "" }] },
      { id: "h2", type: "h1", children: [{ text: "Summary" }] },
      { id: "p", type: "p", children: [{ text: "Text." }] },
    ]
    expect(designIssues(content).map((item) => item.code)).toEqual(["design-toc-heading"])
  })
})

describe("hand-typed numbers", () => {
  it("drops section numbers from headings when the document numbers them", () => {
    const doc = state("---\ntitle: Paper\nnumber-sections: true\n---\n\n# 1 Introduction {#sec-intro}\n\nText.\n\n# 2. Method\n\nText.\n\n## 2.1 Router\n\nText.")
    const headings = doc.content.filter((node) => /^h\d$/.test(String(node.type))).map((node) => (node.children as Array<{ text: string }>)[0]!.text)
    expect(headings).toEqual(["Introduction", "Method", "Router"])
  })

  it("leaves a heading that only starts with a number, and headings when numbering is off", () => {
    expect(state("---\ntitle: P\nnumber-sections: true\n---\n\n# 3 Ways to Ship\n\nText.").content[0]).toMatchObject({ children: [{ text: "3 Ways to Ship" }] })
    expect(state("# 1 Introduction\n\nText.\n\n# 2 Method\n\nText.").content[0]).toMatchObject({ children: [{ text: "1 Introduction" }] })
  })

  it("reports what it fixed as info", () => {
    const blank = createBlankDocument("Untitled document", { id: "doc-1", createdAt: "2026-11-30T00:00:00.000Z" })
    const base: NativeDocumentState = { content: [], title: blank.title, publishing: { ...blank.publishing, headingNumbering: "1" }, variables: [] }
    const expanded = expandMarkdownOperations(base, [{ name: "insertMarkdown", args: { markdown: "# 1 Intro\n\nA.\n\n# 2 Method\n\nB." } }], "op-1")
    expect(expanded.ok && expanded.diagnostics.map((item) => [item.code, item.severity])).toEqual([["heading-number-removed", "info"]])
  })

  it("drops a typed QED mark from a proof, which prints its own", () => {
    const text = state("::: {.proof}\nThe allocation is at most the capacity. ∎\n:::")
    expect(JSON.stringify(text.content)).not.toContain("∎")
    expect(JSON.stringify(text.content)).toContain("The allocation is at most the capacity.")
    const math = state("::: {.proof}\nTrivial. $\\square$\n:::")
    expect(JSON.stringify(math.content)).not.toContain("square")
  })
})

describe("fields a fence does not use", () => {
  it("takes the axis ranges agents write by habit", () => {
    for (const range of ['"x": [1, 8]', '"x": {"min": 1, "max": 8}', '"xRange": [1, 8]', '"domain": [1, 8]']) {
      const parsed = codec.parse(`\`\`\`plot {#fig-c}\n{"functions": [{"fn": "log(x)"}], ${range}}\n\`\`\``)
      expect(parsed.diagnostics.map((item) => [item.code, item.severity])).toEqual([["markdown-fence-fields-renamed", "info"]])
      expect(parsed.content[0]).toMatchObject({ type: "plot", xMin: 1, xMax: 8, functions: [{ expression: "log(x)" }] })
    }
  })

  it("takes Chart.js field names on charts", () => {
    const parsed = codec.parse('```chart {#fig-c}\n{"type": "line", "categories": ["A"], "datasets": [{"data": [1]}], "xLabel": "Month", "legend": false}\n```')
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(["markdown-fence-fields-renamed"])
    expect(parsed.diagnostics[0]!.message).toContain("categories")
    expect(parsed.content[0]).toMatchObject({ type: "barchart", chartType: "line", labels: ["A"], xAxisLabel: "Month", showLegend: false })
  })

  it("still warns and names the field that was meant when it cannot tell", () => {
    const parsed = codec.parse('```plot {#fig-c}\n{"functions": ["log(x)"], "range": "wide"}\n```')
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(["markdown-fence-field-unknown"])
    expect(parsed.diagnostics[0]!.message).toContain("range (use xMin and xMax)")
  })
})

describe("authors with named affiliations", () => {
  it("updatePublishing takes {name, affiliation} like the YAML front matter", () => {
    const doc = state("---\ntitle: Paper\nauthor:\n  - name: Mei Lin\n    affiliation: Halden Institute\n---\n\nText.")
    const result = apply(doc, [{ name: "updatePublishing", args: { frontMatter: { authors: [
      { name: "Mei Lin", affiliation: "Halden Institute" }, { name: "Ana Costa", affiliations: ["Halden Institute", "Norr Lab"] },
    ] } } }])
    expect(result.error).toBeUndefined()
    expect(result.state!.publishing.frontMatter).toMatchObject({
      authors: [{ name: "Mei Lin", affiliations: [0] }, { name: "Ana Costa", affiliations: [0, 1] }],
      affiliations: ["Halden Institute", "Norr Lab"],
    })
  })
})

describe("editing what the agent wrote, without reading it first", () => {
  const report = "---\ntitle: Platform Reliability Report\nsubtitle: Q3 2026\nnumber-sections: true\ncover:\n  organization: Northwind Logistics\n---\n\n# Summary {#sec-sum}\n\n- Reduced AWS spend by $120k a year.\n- Shipped two releases."

  it("finds front-matter lines as the agent wrote them, and as older reads quoted them", () => {
    for (const find of ["subtitle: Q3 2026", 'subtitle: "Q3 2026"']) {
      const result = apply(state(report), [{ name: "replaceText", args: { find, replace: "subtitle: Q3 2026 (final)" } }])
      expect(result.error).toBeUndefined()
      expect(result.state!.publishing.frontMatter).toMatchObject({ title: "Platform Reliability Report", subtitle: "Q3 2026 (final)" })
      expect(result.state!.publishing.coverPage).toMatchObject({ enabled: true, college: "Northwind Logistics" })
      expect(result.state!.publishing.headingNumbering).toBe("1")
    }
  })

  it("turns numbering, the cover and max-pages on and off from their front-matter lines", () => {
    const off = apply(state(report), [{ name: "replaceText", args: { find: "number-sections: true", replace: "number-sections: false\nmax-pages: 2" } }])
    expect(off.error).toBeUndefined()
    expect(off.state!.publishing.headingNumbering).toBeUndefined()
    expect(off.state!.publishing.maxPages).toBe(2)
    const cover = apply(state(report), [{ name: "replaceText", args: { find: "organization: Northwind Logistics", replace: "organization: Northwind Freight" } }])
    expect(cover.state!.publishing.coverPage).toMatchObject({ college: "Northwind Freight", enabled: true })
  })

  it("matches text the read escapes ($, *) as the agent wrote it", () => {
    const result = apply(state(report), [{ name: "replaceText", args: { find: "- Reduced AWS spend by $120k a year.", replace: "- Reduced AWS spend by $120k a year.\n- Cut on-call pages by half." } }])
    expect(result.error).toBeUndefined()
    expect(JSON.stringify(result.state!.content)).toContain("Cut on-call pages by half.")
  })

  it("reads max-pages from the front matter of a write", () => {
    expect(state("---\nmax-pages: 1\n---\n\n# Jordan Alvarez\n\nText.").publishing.maxPages).toBe(1)
    expect(codec.parse("---\nmax-pages: many\n---\n\nText.").diagnostics.map((item) => item.code)).toEqual(["front-matter-invalid"])
  })
})

describe("finding text the write cleaned up", () => {
  const paper = "---\ntitle: Routing\nauthor:\n  - name: Mei Lin\n    affiliation: Halden Institute\n  - name: Tomás Rivera\n    affiliation: Halden Institute\n---\n\n::: {.lemma #lem-cap}\nCapacity suffices.\n:::\n\n::: {.proof}\nEach expert gets $T/N$ tokens. ∎\n:::\n\nFigure 2 compares them; the guarantee follows from Lemma @lem-cap.\n\n**Engineer** · Austin, TX  \n*Jul 2017 – May 2019*"

  it("matches a proof the agent ended with ∎ and a div whose ID the read prints in its braces", () => {
    const result = apply(state(paper), [{ name: "replaceText", args: {
      find: "::: {.proof}\nEach expert gets $T/N$ tokens. ∎\n:::",
      replace: "::: {.proof}\nEach expert gets $T/N$ tokens.\n:::\n\n::: {.corollary #cor-x}\nDoubling capacity halves drops.\n:::",
    } }])
    expect(result.error).toBeUndefined()
    expect(result.state!.content.some((node) => (node as { id?: string }).id === "cor-x")).toBe(true)
  })

  it("never matches a different letter case: that would be a guess", () => {
    const result = apply(state(paper), [{ name: "replaceText", args: { find: "The guarantee follows from @lem-cap.", replace: "x" } }])
    expect(result.error).toMatch(/was not found/)
  })

  it("matches \"Lemma @id\" the write printed as @id, and a two-space hard break", () => {
    const result = apply(state(paper), [
      { name: "replaceText", args: { find: "the guarantee follows from Lemma @lem-cap.", replace: "the guarantee follows from @lem-cap, always." } },
      { name: "replaceText", args: { find: "Austin, TX  \n*Jul 2017 – May 2019*", replace: "Austin, TX  \n*Jul 2017 – Dec 2018*" } },
    ])
    expect(result.error).toBeUndefined()
    const text = JSON.stringify(result.state!.content)
    expect(text).toContain("; the guarantee follows from ")
    expect(text).toContain("Dec 2018")
  })

  it("keeps YAML indentation when a front-matter edit quotes indented lines", () => {
    const result = apply(state(paper), [{ name: "replaceText", args: {
      find: "  - name: Tomás Rivera\n    affiliation: Halden Institute",
      replace: "  - name: Tomás Rivera\n    affiliation: Halden Institute\n  - name: Ana Costa\n    affiliation: Halden Institute",
    } }])
    expect(result.error).toBeUndefined()
    expect((result.state!.publishing.frontMatter as { authors: Array<{ name: string }> }).authors.map((author) => author.name)).toEqual(["Mei Lin", "Tomás Rivera", "Ana Costa"])
  })

  it("warns when the front-matter title and the first heading print the same name twice", () => {
    const blank = state("Text.")
    const expanded = expandMarkdownOperations({ ...blank, content: [] }, [{ name: "insertMarkdown", args: { markdown: "---\ntitle: Jordan Alvarez\nmax-pages: 1\n---\n\n# Jordan Alvarez\n\nEngineer." } }], "op-4")
    expect(expanded.ok && expanded.diagnostics.map((item) => item.code)).toContain("front-matter-title-repeated")
  })
})

describe("agent habits from the paper benchmark", () => {
  it("takes a block ID written on the closing fence line, without swallowing the next block", () => {
    const parsed = codec.parse("```python\nx = 1\n``` {#lst-a}\n\n```mermaid {#fig-b caption=\"Flow.\"}\nflowchart LR\n  A --> B\n```")
    expect(parsed.content.map((node) => [(node as { type: string }).type, (node as { id?: string }).id])).toEqual([["code_block", "lst-a"], ["mermaid", "fig-b"]])
  })

  it("reads a plot's functions written as series", () => {
    const parsed = codec.parse('```plot {#fig-p}\n{"x": {"min": 1, "max": 8}, "series": [{"label": "1/x", "expression": "1/x"}]}\n```')
    expect(parsed.diagnostics.map((item) => item.severity)).toEqual(["info"])
    expect(parsed.content[0]).toMatchObject({ type: "plot", xMin: 1, xMax: 8, functions: [{ expression: "1/x", label: "1/x" }] })
  })

  it("makes [@fig-a] a cross-reference when fig-a is a block and not a reference", () => {
    const doc = state("```mermaid {#fig-a caption=\"Flow.\"}\nflowchart LR\n  A --> B\n```\n\nAs shown in [@fig-a].\n\n```bibtex\n@misc{k1, title={T}, year={2020}}\n```")
    const text = JSON.stringify(doc.content)
    expect(text).toContain('"target":"fig-a"')
    expect(text).not.toContain('"keys":["fig-a"]')
  })

  it("parses a replacement that adds blocks even when the find already had math", () => {
    const doc = state("::: {.lemma #lem-a}\nEach of $N$ experts gets $T/N$ tokens.\n:::")
    const result = apply(doc, [{ name: "replaceText", args: { find: "Each of $N$ experts gets $T/N$ tokens.\n:::", replace: "Each of $N$ experts gets $T/N$ tokens.\n:::\n\n::: {.corollary #cor-a}\nDoubling capacity halves drops.\n:::" } }])
    expect(result.error).toBeUndefined()
    expect(result.state!.content.some((node) => (node as { id?: string }).id === "cor-a")).toBe(true)
    expect(JSON.stringify(result.state!.content)).not.toContain(":::")
  })
})

describe("chart and node shapes from other tools", () => {
  it("reads Chart.js-style series and axis titles", () => {
    const parsed = codec.parse('```chart {#fig-l}\n{"type":"line","labels":["Jul","Aug"],"series":[{"name":"API","values":[210,188]}],"yAxis":{"title":"Latency (ms)"}}\n```')
    expect(parsed.diagnostics.map((item) => item.severity)).toEqual(["info"])
    expect(parsed.diagnostics[0]!.message).toMatch(/series.*name.*values|name.*values/)
    expect(parsed.content[0]).toMatchObject({ type: "barchart", chartType: "line", yAxisLabel: "Latency (ms)", datasets: [{ label: "API", data: [210, 188] }] })
  })

  it("reads plot series with a name", () => {
    const parsed = codec.parse('```plot {#fig-p}\n{"x":{"min":1,"max":8},"series":[{"name":"y = 1/x","expression":"1/x"}]}\n```')
    expect(parsed.diagnostics.map((item) => item.severity)).toEqual(["info"])
    expect(parsed.content[0]).toMatchObject({ functions: [{ expression: "1/x", label: "y = 1/x" }] })
  })

  it("gives an underleaf node written without children its empty children", () => {
    const parsed = codec.parse('```underleaf\n{"type":"entry","kind":"stats","figures":[{"value":"19.1","label":"best perplexity"}]}\n```')
    expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([])
    expect(parsed.content[0]).toMatchObject({ type: "entry", kind: "stats" })
  })
})

describe("drawings as agents write them", () => {
  it("moves shapes placed past the grid back onto it, so none fall off the page", () => {
    const parsed = codec.parse('```drawing {#fig-d}\n{"shapes":[{"kind":"rect","id":"a","at":[0,20],"size":[30,12],"label":"Alert"},{"kind":"rect","id":"z","at":[170,20],"size":[34,12],"label":"Postmortem"},{"kind":"arrow","from":[30,26],"to":[170,26]}]}\n```')
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(["drawing-fitted-to-grid"])
    const shapes = (parsed.content[0] as unknown as { shapes: Array<{ at?: number[]; size?: number[] }> }).shapes
    for (const shape of shapes) if (shape.at && shape.size) expect(shape.at[0] + shape.size[0]).toBeLessThanOrEqual(100)
  })

  it("draws a nodes-and-edges graph as a Mermaid flowchart", () => {
    const parsed = codec.parse('```drawing {#fig-g} caption="Response flow."\n{"nodes":[{"id":"alert","label":"Alert"},{"id":"triage","label":"Triage"}],"edges":[{"from":"alert","to":"triage"}]}\n```')
    expect(parsed.diagnostics.map((item) => item.severity)).toEqual(["info"])
    expect(parsed.content[0]).toMatchObject({ id: "fig-g", type: "mermaid", caption: "Response flow." })
    expect((parsed.content[0] as unknown as { source: string }).source).toContain('["Triage"]')
  })
})

describe("front-matter edits never lose a field", () => {
  it("refuses a YAML edit when the title block has details the YAML cannot show", () => {
    const doc = state("---\ntitle: Paper\nauthor:\n  - name: Mei Lin\n    affiliation: Halden Institute\n---\n\nText.")
    const withSpare = { ...doc, publishing: { ...doc.publishing, frontMatter: { ...(doc.publishing.frontMatter as object), affiliations: ["Halden Institute", "Unused Lab"] } } }
    const result = apply(withSpare as never, [{ name: "replaceText", args: { find: "title: Paper", replace: "title: Paper 2" } }])
    expect(result.error).toMatch(/updatePublishing/)
  })
})

describe("source problems are named at their cause", () => {
  it("puts a pandoc figure div's ID and caption on the fence inside", () => {
    const parsed = codec.parse('::: {.figure #fig-curves caption="Two curves."}\n```plot\n{"functions":["1/x"],"xMin":1,"xMax":8}\n```\n:::\n\nSee @fig-curves.')
    expect(parsed.diagnostics.filter((item) => item.severity !== "info")).toEqual([])
    expect(parsed.content[0]).toMatchObject({ id: "fig-curves", type: "plot", caption: "Two curves." })
    expect(JSON.stringify(parsed.content[1])).toContain('"target":"fig-curves"')
  })

  it("names an unknown div and what to use instead", () => {
    const parsed = codec.parse("::: {.stat-row}\n19.1\n:::")
    expect(parsed.diagnostics.map((item) => item.code)).toContain("markdown-div-unknown")
    expect(parsed.diagnostics.find((item) => item.code === "markdown-div-unknown")!.message).toMatch(/Line 1.*\.stat-row.*entry/)
  })

  it("names escaped fences by line", () => {
    const parsed = codec.parse("Intro.\n\n\\`\\`\\`python\nx = 1\n\\`\\`\\`")
    expect(parsed.diagnostics.find((item) => item.code === "markdown-escaped-fence")?.message).toMatch(/^Line 3/)
  })

  it("leaves divs and backticks inside code alone", () => {
    const parsed = codec.parse("````markdown\n::: {.stat-row}\n\\`\\`\\`\n````")
    expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([])
  })
})

describe("IDs a batch declares", () => {
  it("resolves @id to a block a later operation in the same batch adds", () => {
    const doc = state("::: {.lemma #lem-a}\nCapacity suffices.\n:::\n\n# Conclusion {#sec-c}\n\nWe conclude. {#p-c}")
    const result = apply(doc, [
      { name: "replaceText", args: { find: "We conclude.", replace: "We conclude, by @cor-a." } },
      { name: "insertMarkdown", args: { afterId: "lem-a", markdown: "::: {.corollary #cor-a}\nDoubling capacity halves drops.\n:::" } },
    ])
    expect(result.error).toBeUndefined()
    const text = JSON.stringify(result.state!.content)
    expect(text).toContain('"target":"cor-a"')
    expect(text).not.toContain('"keys":["cor-a"]')
  })
})

describe("updatePublishing with the YAML key", () => {
  it("reads frontMatter.author as authors, and says so", () => {
    const doc = state("---\ntitle: Paper\nauthor:\n  - name: Mei Lin\n    affiliation: Halden Institute\n---\n\nText.")
    const expanded = expandMarkdownOperations(doc, [{ name: "updatePublishing", args: { frontMatter: { author: [{ name: "Mei Lin", affiliation: "Halden Institute" }, { name: "Ana Costa", affiliation: "Halden Institute" }] } } }], "op-5")
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    expect(expanded.diagnostics.map((item) => item.code)).toEqual(["front-matter-author-renamed"])
    const applied = applyNativeDocumentOperations(doc, expanded.operations as never)
    if (!applied.success) throw new Error(applied.error)
    expect((applied.state.publishing.frontMatter as { authors: Array<{ name: string }> }).authors.map((author) => author.name)).toEqual(["Mei Lin", "Ana Costa"])
  })
})
