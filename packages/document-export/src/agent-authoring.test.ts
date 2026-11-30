import { describe, expect, it } from "vitest"
import { applyNativeDocumentOperations, type NativeDocumentState } from "@underleaf/document-core/operations"
import { createBlankDocument } from "@underleaf/document-core/create"
import { expandMarkdownOperations, underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { splitFrontMatter } from "./underleaf-md-front-matter"
import { equationConversionProblem } from "./validation"
import { buildReferenceIndex } from "@underleaf/document-core/references"
import { frontMatterYaml } from "@underleaf/document-core/front-matter"
import { elideDataUrls, isOmittedDataMarker } from "@underleaf/document-core/omitted-data"

type Node = Record<string, unknown>

function state(markdown: string): NativeDocumentState {
  const blank = createBlankDocument("Paper", { id: "doc-1", createdAt: "2026-11-06T00:00:00.000Z" })
  const base: NativeDocumentState = { content: [], title: blank.title, publishing: blank.publishing, variables: [] }
  const expanded = expandMarkdownOperations(base, [{ name: "insertMarkdown", args: { markdown } }], "op-1")
  if (!expanded.ok) throw new Error(expanded.error)
  const applied = applyNativeDocumentOperations(base, expanded.operations as never)
  if (!applied.success) throw new Error(applied.error)
  return applied.state
}

function apply(current: NativeDocumentState, name: string, args: Record<string, unknown>) {
  const expanded = expandMarkdownOperations(current, [{ name, args }], "op-2")
  if (!expanded.ok) return { error: expanded.error }
  const applied = applyNativeDocumentOperations(current, expanded.operations as never)
  if (!applied.success) return { error: applied.error }
  return { state: applied.state }
}

const PAPER = `---
title: Routed Sparse Attention
author:
  - name: Maya Chen
    affiliation: Northfield University
  - name: Arjun Rao
    affiliation: Northfield University
abstract: |
  RSA is 3.1x faster.
keywords: [attention, sparsity]
number-sections: true
---

# Results {#sec-results}

As Figure @tab-main shows, latency fell to 133 ms.

| Model | Latency |
|---|---|
| RSA | 133 |

Table: Latency on LongBench. {#tab-main}
`

describe("agent authoring shortcuts", () => {
  it("reads pandoc YAML front matter into publishing.frontMatter", () => {
    const paper = state(PAPER)
    expect(paper.publishing.frontMatter).toEqual({
      title: "Routed Sparse Attention",
      authors: [{ name: "Maya Chen", affiliations: [0] }, { name: "Arjun Rao", affiliations: [0] }],
      affiliations: ["Northfield University"],
      abstract: "RSA is 3.1x faster.",
      keywords: ["attention", "sparsity"],
    })
    expect(paper.publishing.headingNumbering).toBe("1")
    expect((paper.content[0] as Node).type).toBe("h1")
  })

  it("reads pandoc attributes inside fence braces and IDs inside one-line math", () => {
    const parsed = codec.parse('See @fig-arch and @eq-a.\n\n```mermaid {#fig-arch caption="RSA architecture." width="60%"}\nflowchart LR\n  A --> B\n```\n\n$$x = y \\quad {#eq-a}$$')
    expect(parsed.diagnostics).toEqual([])
    expect(parsed.content[1]).toMatchObject({ id: "fig-arch", type: "mermaid", caption: "RSA architecture.", width: "60%" })
    expect(parsed.content[2]).toMatchObject({ id: "eq-a", type: "equation", texExpression: "x = y" })
    expect(JSON.stringify(parsed.content[0]).match(/"type":"ref"/g)).toHaveLength(2)
  })

  it("a References heading before the bibliography replaces its built-in title", () => {
    const paper = state("Cites [@a].\n\n# References {#sec-refs}\n\n```bibtex\n@misc{a, title={A}, year={2020}}\n```")
    expect(buildReferenceIndex(paper.content).bibliographyHeaded).toBe(true)
  })

  it("updatePublishing merges settings and front matter fields", () => {
    const updated = apply(state(PAPER), "updatePublishing", { headingNumbering: "1.1", frontMatter: { abstract: "New." } }).state!
    expect(updated.publishing.headingNumbering).toBe("1.1")
    expect(updated.publishing.frontMatter).toMatchObject({ title: "Routed Sparse Attention", abstract: "New." })
    // null and empty values remove a field instead of leaving one that fails to render.
    const removed = apply(updated, "updatePublishing", { frontMatter: { abstract: null, affiliations: [], keywords: [] } }).state!
    expect(removed.publishing.frontMatter).toMatchObject({ title: "Routed Sparse Attention" })
    expect(removed.publishing.frontMatter).not.toHaveProperty("abstract")
    expect(removed.publishing.frontMatter).not.toHaveProperty("affiliations")
    // Removing an author's affiliation drops it from the printed list too.
    const affiliated = apply(updated, "updatePublishing", { frontMatter: { authors: [{ name: "A", affiliations: [0] }, { name: "B", affiliations: [1] }], affiliations: ["X", "Y"] } }).state!
    const dropped = apply(affiliated, "updatePublishing", { frontMatter: { authors: [{ name: "A" }, { name: "B", affiliations: [1] }] } }).state!
    expect(dropped.publishing.frontMatter).toMatchObject({ authors: [{ name: "A" }, { name: "B", affiliations: [0] }], affiliations: ["Y"] })
  })

  it("names an Untitled document after the H1 a Markdown write starts it with", () => {
    const blank = createBlankDocument("Untitled", { id: "doc-2", createdAt: "2026-11-06T00:00:00.000Z" })
    const base: NativeDocumentState = { content: blank.content, title: "Untitled", publishing: blank.publishing, variables: [] }
    const ids = (blank.content as Array<{ id: string }>).map((node) => node.id)
    const named = apply(base, "replaceWithMarkdown", { nodeIds: ids, markdown: "# Trig *Guide*\n\nBody." }).state!
    expect(named.title).toBe("Trig Guide")
    const kept = apply({ ...base, title: "My notes" }, "replaceWithMarkdown", { nodeIds: ids, markdown: "# Trig\n\nBody." }).state!
    expect(kept.title).toBe("My notes")
    const later = apply(named, "insertMarkdown", { markdown: "# Appendix" }).state!
    expect(later.title).toBe("Trig Guide")
  })

  it("updatePublishing keeps a cover logo when a compact read's marker is echoed back", () => {
    const logo = `data:image/png;base64,${"A".repeat(4096)}`
    const withLogo = apply(state(PAPER), "updatePublishing", { coverPage: { title: "Report", logo } }).state!
    const marker = (elideDataUrls(withLogo.publishing) as { coverPage: { logo: string } }).coverPage.logo
    expect(marker).toMatch(/^\[omitted image\/png, 4 KB;/)
    expect(isOmittedDataMarker(marker)).toBe(true)
    const echoed = apply(withLogo, "updatePublishing", { coverPage: { title: "Final", logo: marker } }).state!
    expect(echoed.publishing.coverPage).toEqual({ title: "Final", logo, enabled: true })
  })

  it("updatePublishing adds, merges and validates a cover page", () => {
    const added = apply(state(PAPER), "updatePublishing", { coverPage: { title: "Report", college: "Some College" } }).state!
    expect(added.publishing.coverPage).toEqual({ title: "Report", college: "Some College", enabled: true })
    const merged = apply(added, "updatePublishing", { coverPage: { variant: "academic", college: null } }).state!
    expect(merged.publishing.coverPage).toEqual({ title: "Report", variant: "academic", enabled: true })
    const hidden = apply(merged, "updatePublishing", { coverPage: { enabled: false } }).state!
    expect(hidden.publishing.coverPage).toMatchObject({ title: "Report", enabled: false })
    const removed = apply(hidden, "updatePublishing", { coverPage: null }).state!
    expect(removed.publishing).not.toHaveProperty("coverPage")
    expect(apply(state(PAPER), "updatePublishing", { coverPage: { heading: "X" } }).error).toMatch(/Unknown coverPage field "heading"/)
    expect(apply(state(PAPER), "updatePublishing", { coverPage: { variant: "fancy" } }).error).toMatch(/variant/)
    const logo = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="
    expect(apply(state(PAPER), "updatePublishing", { coverPage: { logo } }).state!.publishing.coverPage).toEqual({ logo, enabled: true })
    expect(apply(state(PAPER), "updatePublishing", { coverPage: { logo: "https://example.com/logo.png" } }).error).toMatch(/coverPage.logo must be/)
  })

  it("equations with a negative thin space still convert", () => {
    expect(equationConversionProblem("\\mathrm{softmax}\\!\\left(x\\right)", true)).toBeUndefined()
  })

  it("leaves a thematic break followed by prose alone", () => {
    expect(splitFrontMatter("---\n\nJust prose.\n\n---\n")).toEqual({ kind: "none" })
  })

  it("reports invalid front matter instead of applying it", () => {
    const parsed = codec.parse("---\ntitle: X\nauthor:\n  - name: Jane\n    email: not-an-email\n---\n\nBody.")
    expect(parsed.frontMatter).toBeUndefined()
    expect(parsed.diagnostics.map((item) => item.code)).toContain("front-matter-invalid")
  })

  it("takes a table caption written after the table", () => {
    const table = state(PAPER).content.find((node) => (node as Node).type === "table") as Node
    expect(table).toMatchObject({ id: "tab-main", caption: [{ text: "Latency on LongBench." }] })
  })

  it("drops the kind word typed before a cross-reference", () => {
    const paragraph = JSON.stringify(state(PAPER).content[1])
    expect(paragraph).toContain('"text":"As "')
    expect(paragraph).not.toContain("Figure")
  })

  it("replaceText edits body text and front matter, and refuses ambiguous matches", () => {
    const paper = state(PAPER)
    expect(apply(paper, "replaceText", { find: "133", replace: "128" }).error).toMatch(/matches 2 times/)
    const all = apply(paper, "replaceText", { find: "133", replace: "128", all: true }).state!
    expect(JSON.stringify(all.content)).not.toContain("133")
    const abstract = apply(paper, "replaceText", { find: "3.1x", replace: "3.2x" }).state!
    expect(abstract.publishing.frontMatter?.abstract).toBe("RSA is 3.2x faster.")
    expect(apply(paper, "replaceText", { find: "nowhere", replace: "x" }).error).toMatch(/was not found/)
  })

  it("replaceText also matches the compact Markdown an agent read (table rows, refs)", () => {
    const paper = state(PAPER)
    const row = apply(paper, "replaceText", { find: "| RSA | 133 |", replace: "| RSA | 128 |\n| Reformer | 158 |" }).state!
    const table = row.content.find((node) => (node as Node).type === "table") as Node
    expect(table).toMatchObject({ id: "tab-main", caption: [{ text: "Latency on LongBench." }] })
    expect(JSON.stringify(table)).toContain("Reformer")
    expect(JSON.stringify(table)).not.toContain("133")
    const ref = apply(paper, "replaceText", { find: "As @tab-main shows", replace: "As @tab-main and @sec-results show" }).state!
    expect(JSON.stringify(ref.content[1]).match(/"type":"ref"/g)).toHaveLength(2)
  })

  it("replaceText tolerates spacing differences and keeps the IDs it skipped", () => {
    const paper = state('::: {.lemma #lem-a}\nRows are sparse.\n:::\n\nSee @lem-a.\n\n```chart {#fig-a}\n{"labels": ["A", "B"], "datasets": [{"label": "Acc", "data": [1, 2]}]}\n```')
    const chart = apply(paper, "replaceText", { find: '"labels": ["A", "B"], "datasets": [{"label": "Acc", "data": [1, 2]}]', replace: '"labels": ["A", "B", "C"], "datasets": [{"label": "Acc", "data": [1, 2, 3]}]' }).state!
    expect(chart.content.find((node) => (node as Node).id === "fig-a")).toMatchObject({ labels: ["A", "B", "C"] })
    const added = apply(paper, "replaceText", { find: "Rows are sparse.\n:::", replace: "Rows are sparse.\n:::\n\n::: {.corollary #cor-a}\nSo is M.\n:::" }).state!
    const ids = added.content.map((node) => (node as Node).id)
    expect(ids.slice(0, 2)).toEqual(["lem-a", "cor-a"])
    expect(JSON.stringify(added.content)).toContain('"target":"lem-a"')
  })

  it("replaceText explains a match that crosses formatting", () => {
    expect(apply(state("A **fast** model."), "replaceText", { find: "fast model", replace: "x" }).error).toMatch(/spans formatting, a citation or a reference/)
  })

  it("leaves out an image that points at a figure ID and says how to refer to it", () => {
    const parsed = codec.parse('![Architecture.](#fig-arch)\n\n```mermaid {#fig-arch} caption="Architecture."\ngraph LR\n  A --> B\n```')
    expect(parsed.content).toHaveLength(1)
    expect(parsed.content[0]).toMatchObject({ id: "fig-arch", type: "mermaid" })
    expect(parsed.diagnostics).toEqual([expect.objectContaining({ code: "markdown-image-anchor", severity: "warning" })])
  })

  it("replaceText parses Markdown it writes: a citation becomes a cite node, a new block a block", () => {
    const paper = state(PAPER + "\n```bibtex\n@article{tay2022, title={Efficient}, author={Tay, Yi}, journal={CSUR}, year={2022}}\n```\n")
    const cited = apply(paper, "replaceText", { find: "latency fell to 133 ms.", replace: "latency fell to 133 ms [@tay2022].\n\nA second paragraph." }).state!
    const text = JSON.stringify(cited.content)
    expect(text).toContain('"type":"cite"')
    expect(text).not.toContain("[@tay2022]")
    expect(cited.content.filter((node) => (node as Node).type === "p")).toHaveLength(2)
    expect(JSON.stringify(cited.content)).toContain('"target":"tab-main"')
  })

  it("prints front matter as YAML that reads back to the same title block", () => {
    const paper = state(PAPER)
    const yaml = frontMatterYaml(paper.publishing.frontMatter as never, true)
    expect(yaml).toContain('affiliation: "Northfield University"')
    const back = splitFrontMatter(`${yaml}\n\nBody.`)
    expect(back.kind).toBe("ok")
    if (back.kind === "ok") {
      expect(back.frontMatter).toEqual(paper.publishing.frontMatter)
      expect(back.numberSections).toBe(true)
    }
  })

  it("replaceWithMarkdown keeps the ID of a block it rewrites, so a later insert in the batch finds it", () => {
    const paper = state("Intro.\n\n::: {.proof}\nOld proof.\n:::\n")
    const proof = paper.content[1] as Node
    const expanded = expandMarkdownOperations(paper, [
      { name: "replaceWithMarkdown", args: { nodeIds: [proof.id], markdown: "::: {.proof}\nNew proof.\n:::" } },
      { name: "insertMarkdown", args: { afterId: proof.id, markdown: "::: {.corollary #cor-a}\nA corollary.\n:::" } },
    ], "op-3")
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    const applied = applyNativeDocumentOperations(paper, expanded.operations as never)
    expect(applied.success).toBe(true)
    if (!applied.success) return
    expect(applied.state.content.map((node) => (node as Node).id)).toEqual([(paper.content[0] as Node).id, proof.id, "cor-a"])
  })

  it("replaceText that extends a paragraph keeps the paragraph's ID at its end", () => {
    const paper = state(PAPER + "\n```bibtex\n@article{tay2022, title={Efficient}, author={Tay, Yi}, journal={CSUR}, year={2022}}\n```\n")
    const paragraph = paper.content[1] as Node
    const next = apply(paper, "replaceText", { find: "latency fell to 133 ms.", replace: "latency fell to 133 ms. Surveys agree [@tay2022]." }).state!
    const text = JSON.stringify(next.content)
    expect(text).not.toContain("{#")
    expect((next.content[1] as Node).id).toBe(paragraph.id)
    expect(text).toContain("Surveys agree")
  })

  it("replaceText finds a fence by the pandoc info string the agent wrote", () => {
    const paper = state('```mermaid {#fig-arch caption="Arch."}\nflowchart LR\n  A --> B\n```\n')
    const next = apply(paper, "replaceText", { find: '```mermaid {#fig-arch caption="Arch."}\nflowchart LR\n  A --> B', replace: '```mermaid {#fig-arch caption="Arch."}\nflowchart LR\n  A --> C' }).state!
    expect(next.content[0]).toMatchObject({ id: "fig-arch", type: "mermaid", caption: "Arch." })
    expect((next.content[0] as Node).source).toContain("A --> C")
  })
})

describe("every block an agent can write", () => {
  const BLOCKS = `## Plan {#sec-plan}

::: {.callout #tip variant="warning" icon="⚠️" title="Before you start"}
Back up the **data** first.
:::

::: {.columns #row}
::: {.column width="66.67%"}
### Before

- Manual review
- Two days
:::

::: {.column width="33.33%"}
::: {.callout variant="success"}
An hour.
:::
:::
:::

> A quoted line.

---

\`\`\`underleaf
{"id":"contents","type":"toc","children":[{"text":""}]}
\`\`\`

\`\`\`underleaf
{"id":"break","type":"pagebreak","children":[{"text":""}]}
\`\`\`

\`\`\`underleaf
{"id":"dated","type":"p","children":[{"text":"Due "},{"type":"date","date":"2026-12-01","children":[{"text":""}]},{"text":"."}]}
\`\`\`
`

  it("writes callouts, columns, quotes, dividers, contents, page breaks and dates from Markdown, and reads them back the same", () => {
    const written = state(BLOCKS)
    const types = (written.content as Node[]).map((node) => node.type)
    expect(types).toEqual(["h2", "callout", "column_group", "blockquote", "hr", "toc", "pagebreak", "p"])
    const [, callout, row] = written.content as Node[]
    expect(callout).toMatchObject({ id: "tip", variant: "warning", icon: "⚠️", title: "Before you start", children: [{ text: "Back up the " }, { text: "data", bold: true }, { text: " first." }] })
    expect(row).toMatchObject({ id: "row", children: [{ type: "column", width: "66.67%" }, { type: "column", width: "33.33%", children: [{ type: "callout", variant: "success" }] }] })
    const compact = codec.serialize(written.content as unknown[])
    expect(compact).toContain('::: {.callout #tip variant="warning" icon="⚠️" title="Before you start"}')
    expect(compact).toContain("::: {.columns #row}")
    const again = state(compact)
    expect(again.content.map((node) => codec.serialize([node]))).toEqual(written.content.map((node) => codec.serialize([node])))
  })

  it("edits a callout's style and a date through setElementProperties", () => {
    const written = state(BLOCKS)
    const dateId = ((written.content as Node[])[7]!.children as Node[])[1]!.id as string
    const restyled = apply(written, "setElementProperties", { nodeId: "tip", properties: { variant: "error" } })
    expect(restyled.error).toBeUndefined()
    expect(apply(written, "setElementProperties", { nodeId: "tip", properties: { variant: "purple" } }).error).toBeDefined()
    const redated = apply(written, "setElementProperties", { nodeId: dateId, properties: { date: "2027-01-15" } })
    expect(redated.error).toBeUndefined()
    expect(apply(written, "setElementProperties", { nodeId: dateId, properties: { date: "next week" } }).error).toBeDefined()
  })
})
