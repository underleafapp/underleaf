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
  "::: {.theorem #thm-main title=\"Main\"}\nStatement with $x$ and @eq-main. {#thm-p}\n:::",
  "::: {.proof #prf-main}\nBy @thm-main.\n:::",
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
  it("gives different operation IDs different generated IDs without ever colliding with the document", () => {
    const run = (operationId: string, state: NativeDocumentState) => expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "One\n\nTwo" } }], operationId)
    let state = stateOf([{ id: "start", type: "p", children: [{ text: "Existing" }] }])
    const seen = new Set<string>(["start"])
    for (const operationId of ["a", "b", "c", "a-retry"]) {
      const expanded = run(operationId, state)
      expect(expanded.ok).toBe(true)
      if (!expanded.ok) return
      const applied = applyNativeDocumentOperations(state, expanded.operations)
      expect(applied.success).toBe(true)
      if (!applied.success) return
      const ids = applied.state.content.map((node) => node.id as string)
      expect(new Set(ids).size).toBe(ids.length)
      for (const id of ids.filter((value) => !seen.has(value))) seen.add(id)
      state = applied.state
    }
    // A pre-existing node that already uses the next generated ID is skipped over, deterministically.
    const first = run("x", stateOf([]))
    const taken = first.ok ? (JSON.stringify(first.operations).match(/md-[0-9a-f]{8}-1/) ?? [])[0]! : ""
    const occupied = stateOf([{ id: taken, type: "p", children: [{ text: "squatter" }] }])
    const again = run("x", occupied)
    expect(again.ok && applyNativeDocumentOperations(occupied, again.operations)).toMatchObject({ success: true })
    expect(JSON.stringify(again)).toEqual(JSON.stringify(run("x", occupied)))
  })

  it("rejects replaceWithMarkdown targets that are missing, nested or duplicated with a clear error", () => {
    const state = stateOf([
      { id: "a", type: "p", children: [{ text: "A" }] },
      { id: "quote", type: "blockquote", children: [{ id: "inner", type: "p", children: [{ text: "B" }] }] },
    ])
    const replace = (nodeIds: string[]) => expandMarkdownOperations(state, [{ name: "replaceWithMarkdown", args: { nodeIds, markdown: "x" } }], "replace")
    expect(replace(["nope"])).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining('"nope" was not found') })
    expect(replace(["inner"])).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining('"inner" was not found') })
    expect(replace(["a", "a"])).toMatchObject({ ok: false, error: expect.stringContaining("duplicate") })
    expect(replace([])).toMatchObject({ ok: false })
  })

  it("refuses an underleaf fence whose nested IDs are already in the document", () => {
    const state = stateOf([{ id: "taken", type: "p", children: [{ text: "Existing" }] }])
    const fence = "```underleaf\n" + JSON.stringify({ type: "blockquote", children: [{ id: "taken", type: "p", children: [{ text: "x" }] }] }) + "\n```"
    expect(expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: fence } }], "nested")).toMatchObject({ ok: false, error: expect.stringContaining("{#taken}") })
    const pasted = PlateMarkdownCodec.pasteMarkdown(fence, ["taken"], { explicit: true })
    expect(JSON.stringify(pasted?.nodes)).not.toContain('"id":"taken"')
  })

  it("bounds the cost of a hostile Markdown write before and during parsing", () => {
    const state = stateOf([{ id: "start", type: "p", children: [{ text: "x" }] }])
    const many = expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "- a\n".repeat(12_001) } }], "many")
    expect(many).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining("12000 lines") })
    const deep = expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "> ".repeat(20_000) + "x" } }], "deep")
    expect(deep).toMatchObject({ ok: false, operationIndex: 0, error: expect.stringContaining("nested quote levels") })
    const started = performance.now()
    const dollars = expandMarkdownOperations(state, [{ name: "insertMarkdown", args: { markdown: "$5 and $10 ".repeat(5_000) } }], "dollars")
    expect(dollars.ok).toBe(true)
    expect(performance.now() - started).toBeLessThan(10_000)
  })
})
