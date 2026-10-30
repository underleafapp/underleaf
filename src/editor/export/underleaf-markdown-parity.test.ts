import { describe, expect, it } from "vitest"
import { applyNativeDocumentOperations, type NativeDocumentState } from "@underleaf/document-core/operations"
import { expandMarkdownOperations } from "@underleaf/document-export/headless-underleaf-markdown"
import { PlateMarkdownCodec } from "@/editor/export/markdown"

/**
 * One grammar, two entry points: the editor's paste handler and the agent
 * `insertMarkdown` operation must turn the same Markdown into the same blocks.
 */
const MARKDOWN = [
  "# Parity paper {#title}",
  "A paragraph with **bold**, *italic*, `code`, $x^2$ and a [link](https://example.test \"T\").[^n]",
  "## Method {#sec-method}",
  "We follow [@smith2020, p. 4] and [@smith2020; @doe2019], as in @doe2019 and @sec-method, see -@eq-main and @tab-main.",
  "$$\n\\frac{a}{b} \\tag{A}\n$$ {#eq-main}",
  "![Setup diagram](https://example.test/setup.png) {#fig-setup}",
  "Table: Main results {#tab-main}\n\n| a | b |\n|:--|--:|\n| 1 | 2 |",
  "- one\n- two\n    - nested\n\n1. first\n2. second",
  "- [x] done\n- [ ] todo",
  "> quoted text",
  "```ts\nconst x = 1\n```",
  "---",
  "[^n]: A footnote.",
  "```underleaf\n{\"id\":\"call-1\",\"type\":\"callout\",\"icon\":\"💡\",\"children\":[{\"type\":\"p\",\"children\":[{\"text\":\"Heads up\"}]}]}\n```",
  "```bibtex {#refs} style=apa\n@article{smith2020, author={Smith, Jane}, title={A study}, journal={Things}, year={2020}}\n@book{doe2019, author={Doe, John}, title={A book}, publisher={Press}, year={2019}}\n```",
].join("\n\n")

const stateOf = (content: unknown[]): NativeDocumentState => ({ content: content as NativeDocumentState["content"], title: "T", publishing: {}, variables: [] })

function stripUndeclaredIds(value: unknown, declared: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => stripUndeclaredIds(item, declared))
  if (!value || typeof value !== "object") return value
  const { id, ...rest } = value as Record<string, unknown>
  const next: Record<string, unknown> = Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, stripUndeclaredIds(item, declared)]))
  return typeof id === "string" && declared.has(id) ? { id, ...next } : next
}

describe("Underleaf Markdown parity", () => {
  it("produces identical content from web paste and from insertMarkdown", () => {
    const start = [{ id: "start", type: "p", children: [{ text: "Existing" }] }]
    const pasted = PlateMarkdownCodec.pasteMarkdown(MARKDOWN, ["start"], { explicit: true })
    expect(pasted).not.toBeNull()

    const expanded = expandMarkdownOperations(stateOf(start), [{ name: "insertMarkdown", args: { markdown: MARKDOWN, afterId: "start" } }], "parity-op")
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    const applied = applyNativeDocumentOperations(stateOf(start), expanded.operations)
    expect(applied.success).toBe(true)
    if (!applied.success) return

    const declared = new Set(["title", "sec-method", "eq-main", "fig-setup", "tab-main", "refs", "call-1"])
    const viaOperation = stripUndeclaredIds(applied.state.content.slice(1), declared)
    expect(stripUndeclaredIds(pasted!.nodes, declared)).toEqual(viaOperation)
    expect(pasted!.bibtexImports).toEqual([])
    const types = (pasted!.nodes as unknown as Array<{ type: string }>).map((node) => node.type)
    expect(types).toEqual(expect.arrayContaining(["h1", "equation", "img", "table", "code_block", "hr", "footnoteDefinition", "callout", "bibliography"]))
    expect(JSON.stringify(pasted!.nodes)).toContain('"type":"ref"')
    expect(JSON.stringify(pasted!.nodes)).toContain('"locator":"p. 4"')
  })

  it("derives generated IDs from the operationId so a retry is byte-identical", () => {
    const state = stateOf([{ id: "start", type: "p", children: [{ text: "Existing" }] }])
    const run = (operationId: string) => expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "# Heading\n\nBody with [@a]" } }], operationId)
    expect(run("same")).toEqual(run("same"))
    expect(JSON.stringify(run("same"))).toMatch(/md-[0-9a-f]{8}-\d+/)
    expect(JSON.stringify(run("same"))).not.toEqual(JSON.stringify(run("other")))
  })

  it("replaces a contiguous run, may reuse the replaced IDs, and merges bibtex into an existing bibliography", () => {
    const state = stateOf([
      { id: "a", type: "p", children: [{ text: "A" }] },
      { id: "b", type: "p", children: [{ text: "B" }] },
      { id: "c", type: "p", children: [{ text: "C" }] },
      { id: "bib", type: "bibliography", style: "ieee", entries: [{ key: "old", type: "misc", title: "Old" }], children: [{ text: "" }] },
    ])
    const expanded = expandMarkdownOperations(state, [{ name: "replaceWithMarkdown", args: { nodeIds: ["b", "a"], markdown: "Revised {#a}\n\n```bibtex\n@misc{fresh, title={Fresh}}\n```" } }], "replace-op")
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    const applied = applyNativeDocumentOperations(state, expanded.operations)
    expect(applied.success).toBe(true)
    if (!applied.success) return
    expect(applied.state.content.map((node) => node.id)).toEqual(["a", "c", "bib"])
    expect(JSON.stringify(applied.state.content[2])).toContain("fresh")

    const gap = expandMarkdownOperations(state, [{ name: "replaceWithMarkdown", args: { nodeIds: ["a", "c"], markdown: "x" } }], "gap")
    expect(gap).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining("contiguous") })
    const whole = expandMarkdownOperations(stateOf([{ id: "only", type: "p", children: [{ text: "x" }] }]), [{ name: "replaceWithMarkdown", args: { nodeIds: ["only"], markdown: "Replacement {#only}" } }], "whole")
    expect(whole.ok && applyNativeDocumentOperations(stateOf([{ id: "only", type: "p", children: [{ text: "x" }] }]), whole.operations)).toMatchObject({ success: true })
  })

  it("rejects an {#id} that collides with an existing node and names it", () => {
    const state = stateOf([{ id: "taken", type: "p", children: [{ text: "Existing" }] }])
    const result = expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "Another {#taken}" } }], "collide")
    expect(result).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining("{#taken}") })
    expect(expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "x", afterId: "missing" } }], "anchor")).toMatchObject({ ok: false })
  })
})
