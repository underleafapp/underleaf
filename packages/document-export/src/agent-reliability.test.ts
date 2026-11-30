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
  it("points at the closest passage, which an earlier operation in the batch may have changed", () => {
    const doc = state("# Summary {#sec-sum}\n\nMean time to recover fell from 48 to 31 minutes. {#p-sum}")
    const result = apply(doc, [
      { name: "replaceText", args: { find: "31 minutes", replace: "29 minutes" } },
      { name: "replaceText", args: { find: "Mean time to recover fell from 48 to 31 minutes.", replace: "x" } },
    ])
    expect(result.error).toMatch(/earlier operations in this batch/)
    expect(result.error).toContain('Closest text, in {#p-sum}: "Mean time to recover fell from 48 to 29 minutes."')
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
  it("warns and names the field that was meant", () => {
    const parsed = codec.parse('```plot {#fig-c}\n{"functions": ["log(x)"], "x": [1, 8]}\n```')
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(["markdown-fence-field-unknown"])
    expect(parsed.diagnostics[0]!.message).toContain("x (use xMin and xMax)")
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
