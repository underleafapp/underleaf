import { describe, expect, it } from "vitest"
import { canonicalBlock } from "./underleaf-md-compare"
import { SAMPLE_BIBLIOGRAPHY, samplePaper } from "./underleaf-md-sample.test-data"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { collectElementIds } from "./underleaf-md-shared"

type Node = Record<string, unknown>
const parse = (markdown: string, context = {}) => codec.parse(markdown, context)
const nodes = (markdown: string, context = {}) => parse(markdown, context).content as unknown as Node[]
const text = (value: string, marks: Record<string, unknown> = {}) => ({ text: value, ...marks })
const para = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const counterFactory = () => { let n = 0; return () => `gen-${++n}` }

function expectRoundTrip(content: unknown[], expectFenced = 0) {
  const blocks = codec.serializeBlocks(content)
  expect(blocks.filter((block) => block.fenced)).toHaveLength(expectFenced)
  const markdown = codec.serialize(content)
  const back = codec.parse(markdown).content as unknown[]
  expect(back).toHaveLength(content.length)
  content.forEach((node, index) => {
    expect(canonicalBlock(back[index])).toBe(canonicalBlock(node))
    expect((back[index] as Node).id).toBe((node as Node).id)
  })
  expect(codec.serialize(content)).toBe(markdown)
  return markdown
}

describe("Underleaf Markdown grammar", () => {
  it("reads a {pagebreak} line as a page break between blocks", () => {
    const content = nodes("Para one.\n\n{pagebreak}\n\n## Second {#sec2}\n\nText after.")
    expect(content.map((node) => node.type)).toEqual(["p", "pagebreak", "h2", "p"])
    expect(content[2]!.id).toBe("sec2")
    expect(nodes("Before.\n\n\\newpage\n\nAfter.").map((node) => node.type)).toEqual(["p", "pagebreak", "p"])
  })

  it("assigns stable IDs from {#id} on headings, math, images, tables, code and hr", () => {
    const content = nodes([
      "# Title {#title}",
      "Intro paragraph {#p1}",
      "$$\nE = mc^2 \\tag{1}\n$$ {#eq-1}",
      "$$\na+b\n$$\n{#eq-2}",
      "$$c+d$$ {#eq-3}",
      "![A caption](https://x.test/a.png) {#fig-1}",
      "![Next](https://x.test/b.png)\n{#fig-2}",
      "Table: Results {#tab-1}\n\n| a | b |\n|---|:-:|\n| 1 | 2 |",
      "```ts {#code-1}\nlet x = 1\n```",
      "---\n{#rule}",
      "- one {#li-1}\n- two {#li-2}\n    - deep {#li-3}",
      "1. first {#n1}\n2. second {#n2}",
      "- [x] done {#t1}\n- [ ] open {#t2}",
      "> quoted {#q}",
      "Note[^a].\n\n[^a]: The note. {#fn}",
    ].join("\n\n"))
    expect(content.map((node) => node.id)).toEqual([
      "title", "p1", "eq-1", "eq-2", "eq-3", "fig-1", "fig-2", "tab-1", "code-1", "rule",
      "li-1", "li-2", "li-3", "n1", "n2", "t1", "t2", "q", expect.any(String), "fn",
    ])
    expect(content[2]).toMatchObject({ type: "equation", texExpression: "E = mc^2 \\tag{1}" })
    expect(content[4]).toMatchObject({ type: "equation", texExpression: "c+d" })
    expect(content[5]).toMatchObject({ type: "img", url: "https://x.test/a.png", caption: [{ text: "A caption" }] })
    expect(content[5]).not.toHaveProperty("preview")
    expect(content[7]).toMatchObject({ type: "table", caption: [{ text: "Results" }] })
    expect(content[8]).toMatchObject({ type: "code_block", lang: "ts" })
    expect(content[8]).not.toHaveProperty("meta")
    expect(content[12]).toMatchObject({ listStyleType: "disc", indent: 2 })
    expect(content[15]).toMatchObject({ listStyleType: "todo", checked: true })
    expect(collectElementIds(content).size).toBeGreaterThan(content.length)
  })

  it("parses citations, locators, multi-key, braced keys and cross references", () => {
    const [paragraph] = nodes("See [@a], [@b, p. 4], [@c; @d], [@{x;y/z}], @e and @sec-intro, -@sec-intro plus [@f]{.prose}.\n\n## Intro {#sec-intro}")
    const kinds = (paragraph!.children as Node[]).filter((child) => child.type)
    expect(kinds.map((child) => {
      const { id: _id, children: _children, ...rest } = child
      return rest
    })).toEqual([
      { type: "cite", keys: ["a"] },
      { type: "cite", keys: ["b"], locator: "p. 4" },
      { type: "cite", keys: ["c", "d"] },
      { type: "cite", keys: ["x;y/z"] },
      { type: "cite", keys: ["e"], form: "prose" },
      { type: "ref", target: "sec-intro" },
      { type: "ref", target: "sec-intro", form: "number" },
      { type: "cite", keys: ["f"], form: "prose" },
    ])
  })

  it("resolves bare @key against IDs of the destination document too", () => {
    const [paragraph] = nodes("Compare @fig-old and @fig-new.\n\n![n](http://x/y.png) {#fig-new}", { existingIds: ["fig-old"] })
    expect((paragraph!.children as Node[]).filter((child) => child.type).map((child) => child.type)).toEqual(["ref", "ref"])
  })

  it("leaves @ inside code, URLs, emails and escapes alone", () => {
    const [paragraph] = nodes("Mail me@example.com, see https://x.test/@user, `@code`, \\@literal and ![alt @x](http://y/z.png)")
    const value = JSON.stringify(paragraph)
    expect(value).not.toContain('"type":"cite"')
    expect(value).toContain("me@example.com")
    expect(value).toContain("@user")
    expect(value).toContain("@literal")
  })

  it("only treats unknown bare @key as a citation when pasting with known keys", () => {
    const text = (markdown: string) => JSON.stringify(nodes(markdown, { knownBareCitationsOnly: true, citationKeys: ["known"] }))
    expect(text("Thanks @alice and @known.")).toContain('"keys":["known"]')
    expect(text("Thanks @alice and @known.")).toContain("@alice")
  })

  it("turns bibtex fences into the bibliography and merges into an existing one", () => {
    const markdown = "Intro.\n\n```bibtex {#refs} style=apa\n@article{a2020, author={Doe, Jane}, title={One}, journal={J}, year={2020}}\n```\n\n```bibtex\n@article{a2020, title={Dup}}\n@book{b2021, title={Two}, author={Roe, Rich}, year={2021}}\n```"
    const result = parse(markdown)
    const bibliography = result.content.find((node) => (node as Node).type === "bibliography") as Node
    expect(bibliography).toMatchObject({ id: "refs", style: "apa" })
    expect((bibliography.entries as Node[]).map((entry) => entry.key)).toEqual(["a2020", "b2021"])
    expect(result.diagnostics.some((item) => item.code === "bibtex-key-conflict")).toBe(true)
    const merged = parse("```bibtex\n@article{z, title={Z}}\n```", { hasBibliography: true })
    expect(merged.content).toHaveLength(0)
    expect(merged.bibtexImports).toHaveLength(1)
  })

  it("accepts underleaf fences and reports malformed ones", () => {
    const callout = { id: "call-1", type: "callout", icon: "💡", children: [{ id: "c-p", type: "p", children: [text("Careful")] }] }
    const ok = parse(`\`\`\`underleaf\n${JSON.stringify(callout)}\n\`\`\``)
    expect(ok.content).toEqual([callout])
    const bad = parse("```underleaf\n{not json\n```")
    expect(bad.diagnostics[0]).toMatchObject({ code: "markdown-fence-invalid", severity: "error", path: [expect.any(String)] })
    expect((bad.content[0] as Node).type).toBe("code_block")
    const noType = parse("```underleaf\n{\"hello\":1}\n```")
    expect(noType.diagnostics[0]!.code).toBe("markdown-fence-invalid")
  })

  it("still accepts the legacy underleaf-* tags", () => {
    const encoded = btoa(JSON.stringify({ type: "pagebreak", id: "legacy-break", children: [{ text: "" }] }))
    const content = nodes(`Before\n\n<underleaf-pagebreak data-underleaf="${encoded}" />\n\nAfter`)
    expect(content.map((node) => node.type)).toEqual(["p", "pagebreak", "p"])
    expect(content[1]!.id).toBe("legacy-break")
  })

  it("generates deterministic IDs from the supplied factory and reports collisions", () => {
    const markdown = "# A {#a}\n\nText with [@k]\n\n| x | y |\n|---|---|\n| 1 | 2 |"
    const first = parse(markdown, { idFactory: counterFactory() })
    const second = parse(markdown, { idFactory: counterFactory() })
    expect(first.content).toEqual(second.content)
    expect(JSON.stringify(first.content)).toContain("gen-1")
    const conflict = parse(markdown, { existingIds: ["a"] })
    expect(conflict.idConflicts).toEqual(["a"])
    const regenerated = parse(markdown, { existingIds: ["a"], onIdConflict: "regenerate" })
    expect(regenerated.idConflicts).toEqual([])
    expect((regenerated.content[0] as Node).id).not.toBe("a")
    const duplicate = parse("One {#x}\n\nTwo {#x}")
    expect(duplicate.diagnostics.some((item) => item.code === "markdown-duplicate-id")).toBe(true)
    expect(new Set(duplicate.content.map((node) => (node as Node).id)).size).toBe(2)
  })

  it("returns an empty fragment for blank Markdown and reports an orphan id", () => {
    expect(parse("  \n").content).toEqual([])
    expect(parse("{#only}").diagnostics[0]!.code).toBe("markdown-orphan-id")
  })
})

describe("Underleaf Markdown round trip", () => {
  it("preserves the sample paper block for block, with every node ID", () => {
    const content = samplePaper()
    const markdown = expectRoundTrip(content)
    expect(markdown).toContain("```bibtex")
    expect(markdown).toContain("$$\n\\mathcal{L}")
    expect(markdown).toContain("Table: Accuracy and drift by depth. {#tab-results}")
    const back = codec.parse(markdown).content as unknown[]
    const original = (content.find((node) => (node as Node).type === "bibliography") as Node).entries
    expect((back.find((node) => (node as Node).type === "bibliography") as Node).entries).toEqual(original)
    expect((original as unknown[]).length).toBe(SAMPLE_BIBLIOGRAPHY.length)
  })

  it("escapes characters that would otherwise become syntax", () => {
    const tricky = [
      "Costs $5 and $10 *not* emphasis_here_ [brackets] <tags> {#fake} @mention a_b_c ~strike~ `tick` \\ back",
      "# not a heading", "- not a list", "1. not ordered", "> not a quote", "Table: not a caption", "&amp; entity",
    ]
    expectRoundTrip(tricky.map((value, index) => para(`t${index}`, text(value))))
  })

  it("keeps adjacent differently-marked text intact", () => {
    expectRoundTrip([
      para("m1", text("a "), text("bold", { bold: true }), text(" b "), text("both", { bold: true, italic: true }), text(" c "), text("it", { italic: true }), text("x", { italic: true, strikethrough: true })),
      para("m2", text("pre "), text("bold", { bold: true }), text(" "), text("code", { code: true }), text(" post")),
      para("m3", text("link "), { id: "lnk", type: "a", url: "https://x.test/a b", title: "T", children: [text("click "), text("here", { bold: true })] }, text(" end")),
    ])
    // Whitespace inside a mark cannot be written in Markdown, so the codec keeps that block exact as a fence.
    expectRoundTrip([para("sp", text("pre "), text("bold ", { bold: true }), text("code", { code: true }))], 1)
  })

  it("uses braces around a bare @key only when the following text would extend it", () => {
    const ref = (target: string) => ({ id: `r-${target}`, type: "ref", target, children: [text("")] })
    const heading = (id: string) => ({ id, type: "h2", children: [text(id)] })
    const markdown = expectRoundTrip([
      heading("fig-x"), heading("tab-y"), heading("eq-z"),
      para("p1", text("see "), ref("fig-x"), text(". Then "), ref("tab-y"), text("s and "), ref("eq-z"), text("-like")),
    ])
    expect(markdown).toContain("see @fig-x. Then @{tab-y}s and @{eq-z}-like")
  })

  it("keeps blocks without a Markdown spelling as readable underleaf fences", () => {
    const unsupported = [
      { id: "co", type: "callout", icon: "💡", children: [{ id: "co-p", type: "p", children: [text("Note")] }] },
      { id: "mm", type: "mermaid", source: "graph TD; A-->B", children: [text("")] },
      { id: "dr", type: "drawing", strokes: [], children: [text("")] },
      { id: "tg", type: "toggle", children: [{ id: "tg-p", type: "p", children: [text("Hidden")] }] },
      { id: "pb", type: "pagebreak", children: [text("")] },
      { id: "toc", type: "toc", children: [text("")] },
      { id: "bc", type: "barchart", labels: ["a"], datasets: [{ data: [1] }], children: [text("")] },
      { id: "cg", type: "column_group", children: [{ id: "c1", type: "column", width: "50%", children: [{ id: "c1p", type: "p", children: [text("L")] }] }] },
      para("styled", text("red", { color: "#f00" })),
      { id: "empty", type: "p", children: [text("")] },
      { id: "aligned", type: "p", align: "center", children: [text("centered")] },
      { id: "sized", type: "img", url: "https://x.test/i.png", width: 300, children: [text("")] },
    ]
    // Mermaid and charts have their own fences, callouts and columns their own divs; a stroke-only drawing still needs JSON.
    const markdown = expectRoundTrip(unsupported, unsupported.length - 4)
    expect(markdown).toContain('::: {.callout #co icon="💡"}')
    expect(markdown).toContain('```underleaf\n{"id":"tg","type":"toggle"')
  })

  it("falls back to a fence when a table, list or bibliography is not exactly representable", () => {
    const cell = (kind: string, value: string, extra = {}) => ({ id: `${kind}-${value}`, type: kind, ...extra, children: [{ id: `p-${value}`, type: "p", children: [text(value)] }] })
    const headerless = { id: "t-body", type: "table", children: [{ id: "r1", type: "tr", children: [cell("td", "a"), cell("td", "b")] }] }
    const spanning = { id: "t-span", type: "table", children: [{ id: "r2", type: "tr", children: [cell("th", "a", { colSpan: 2 })] }] }
    const jump = { id: "jump", type: "p", listStyleType: "disc", indent: 3, children: [text("skipped levels")] }
    const dotted = { id: "bib", type: "bibliography", style: "ieee", entries: [{ key: "k", type: "misc", title: "Back\\slash -- dash" }], children: [text("")] }
    expectRoundTrip([headerless, spanning, jump, dotted], 4)
  })

  it("round-trips lists of every kind", () => {
    expectRoundTrip([
      { id: "l1", type: "p", listStyleType: "disc", indent: 1, children: [text("a")] },
      { id: "l2", type: "p", listStyleType: "decimal", indent: 2, listStart: 1, children: [text("b")] },
      { id: "l3", type: "p", listStyleType: "decimal", indent: 2, listStart: 2, children: [text("c")] },
      { id: "l4", type: "p", listStyleType: "todo", indent: 1, checked: true, children: [text("d")] },
      { id: "l5", type: "p", listStyleType: "todo", indent: 1, children: [text("e")] },
      para("after", text("tail")),
    ])
  })

  it("is deterministic and ignores nested IDs only", () => {
    const content = samplePaper()
    expect(codec.serialize(content)).toBe(codec.serialize(structuredClone(content)))
    const mutated = structuredClone(content) as Node[]
    mutated[1]!.id = "different-top-level"
    expect(codec.serialize(mutated)).not.toBe(codec.serialize(content))
  })
  describe("ordinary prose pasted into the editor", () => {
    const paste = (markdown: string) => codec.pasteMarkdown(markdown, ["a"], {})!.nodes as unknown as Node[]
    const flat = (value: unknown): string => JSON.stringify(value)

    it("keeps prices, handles and e-mail addresses as text", () => {
      const nodes = paste("# Notes\n\nIt costs $5 and $10 in total, or $5 and later $10.50 each.\n\nPing @bob, @alice_smith or mail me@example.com, see @jack.")
      const body = flat(nodes)
      expect(body).not.toContain("inline_equation")
      expect(body).not.toContain('"type":"cite"')
      expect(body).not.toContain('"type":"ref"')
      expect(body).toContain("It costs $5 and $10 in total, or $5 and later $10.50 each.")
      expect(body).toContain("@bob")
      expect(body).toContain("mailto:me@example.com")
    })

    it("still reads real inline math, including math that starts with a digit", () => {
      const nodes = paste("# Math\n\nWe have $x^2$ and $2x + 1$ and `$5 and $10` in code and \\$5 and \\$10 escaped.")
      expect(flat(nodes).match(/inline_equation/g)).toHaveLength(2)
      expect(flat(nodes)).toContain('"code":true')
    })

    it("treats {#...} that is not a trailing ID, or not a valid ID, as literal text", () => {
      const nodes = paste("# Style\n\nUse the {#main} selector here.\n\nA line {#bad id}\n\nEscaped \\{#nope}")
      expect(nodes.map((node) => typeof node.id)).toEqual(["string", "string", "string", "string"])
      expect(flat(nodes)).toContain("Use the {#main} selector here.")
      expect(flat(nodes)).toContain("{#bad id}")
      expect(flat(nodes)).toContain("{#nope}")
      expect(nodes.map((node) => node.id)).not.toContain("main")
    })

    it("never takes IDs, citations or refs from text that merely looks like them in code", () => {
      const nodes = paste("# Code\n\n```\n$5 and $10 {#id} @user [@key]\n```")
      expect(flat(nodes)).not.toContain('"type":"cite"')
      expect(flat(nodes)).toContain("$5 and $10 {#id} @user [@key]")
    })
  })

  it("serializes in roughly linear time", () => {
    const build = (count: number) => Array.from({ length: count }, (_value, index) => ({
      id: `n-${index}`, type: "p", children: [text("Some "), text("bold", { bold: true }), text(" prose with "), { type: "cite", keys: ["key"], children: [text("")] }, text(` number ${index}.`)],
    }))
    const time = (count: number) => { const started = performance.now(); codec.serializeBlocks(build(count)); return performance.now() - started }
    time(50)
    const small = time(200)
    const large = time(1_000)
    expect(large).toBeLessThan(15_000)
    expect(large / Math.max(small, 1)).toBeLessThan(5 * 4)
  })
})

describe("theorem-like blocks", () => {
  const theoremMarkdown = [
    "::: {.theorem #thm-main title=\"Main result\"}",
    "Every bounded sequence $x_n$ has a limit point, see @eq-bw {#thm-p1}",
    "",
    "$$",
    "a = b",
    "$$ {#eq-bw}",
    ":::",
    "",
    "::: {.proof #prf-main}",
    "By Bolzano. {#prf-p1}",
    "",
    "- one {#prf-l1}",
    "- two {#prf-l2}",
    ":::",
  ].join("\n")

  it("parses fenced divs into theorem containers with block children and nested IDs", () => {
    const content = nodes(theoremMarkdown)
    expect(content).toHaveLength(2)
    expect(content[0]).toMatchObject({ id: "thm-main", type: "theorem", kind: "theorem", title: "Main result" })
    const children = content[0]!.children as Node[]
    expect(children.map((child) => [child.type, child.id])).toEqual([["p", "thm-p1"], ["equation", "eq-bw"]])
    expect(JSON.stringify(children[0])).toContain('"target":"eq-bw"')
    expect(content[1]).toMatchObject({ id: "prf-main", type: "theorem", kind: "proof" })
    expect(content[1]).not.toHaveProperty("title")
    expect((content[1]!.children as Node[]).map((child) => child.id)).toEqual(["prf-p1", "prf-l1", "prf-l2"])
  })

  it("round-trips without fencing, keeping nested IDs", () => {
    const content = nodes(theoremMarkdown)
    const markdown = expectRoundTrip(content)
    expect(markdown).toContain("::: {.theorem #thm-main title=\"Main result\"}")
    expect(markdown).toContain(":::\n\n::: {.proof #prf-main}")
    const back = codec.parse(markdown).content as unknown as Node[]
    const explicit = (value: unknown[]) => [...collectElementIds(value)].filter((id) => !/^[0-9a-f]{8}-/.test(id)).sort()
    expect(explicit(back)).toEqual(explicit(content))
    expect(explicit(back)).toEqual(["eq-bw", "prf-l1", "prf-l2", "prf-main", "prf-p1", "thm-main", "thm-p1"])
  })

  it("writes a fresh editor block (one empty paragraph) as an empty div and a childless id-less child without ids", () => {
    const fresh = [{ id: "t1", type: "theorem", kind: "lemma", children: [{ type: "p", children: [{ text: "" }] }] }]
    expect(expectRoundTrip(fresh)).toBe("::: {.lemma #t1}\n:::")
    const noIds = [{ id: "t2", type: "theorem", kind: "remark", children: [{ type: "p", children: [{ text: "Plain" }] }, { type: "hr", children: [{ text: "" }] }] }]
    expect(expectRoundTrip(noIds)).toBe("::: {.remark #t2}\nPlain\n\n---\n:::")
  })

  it("keeps blocks it cannot spell as JSON fences", () => {
    const nested = { id: "outer", type: "theorem", kind: "theorem", children: [{ id: "inner", type: "theorem", kind: "lemma", children: [{ id: "x", type: "p", children: [{ text: "x" }] }] }] }
    const colons = { id: "c", type: "theorem", kind: "theorem", children: [{ id: "cp", type: "p", children: [{ text: "::: sneaky" }] }] }
    const odd = { id: "o", type: "theorem", kind: "theorem", title: "", children: [{ id: "op", type: "p", children: [{ text: "x" }] }] }
    const extra = { id: "e", type: "theorem", kind: "theorem", numbered: false, children: [{ id: "ep", type: "p", children: [{ text: "x" }] }] }
    const empty = { id: "m", type: "theorem", kind: "theorem", children: [] }
    const unsupported = { id: "u", type: "theorem", kind: "theorem", children: [{ id: "up", type: "column_group", children: [{ id: "uc", type: "column", children: [{ id: "uq", type: "p", children: [{ text: "x" }] }] }] }] }
    const noId = { type: "theorem", kind: "theorem", children: [{ id: "np", type: "p", children: [{ text: "x" }] }] }
    expect(codec.serializeBlocks([nested, odd, extra, empty, unsupported]).map((block) => block.fenced)).toEqual([true, true, true, true, true])
    expect(codec.serializeBlocks([noId]).map((block) => block.fenced)).toEqual([true])
    expectRoundTrip([nested], 1)
    // A line that starts with colons is escaped, so it no longer needs a fence.
    expect(expectRoundTrip([colons])).toBe("::: {.theorem #c}\n\\::: sneaky {#cp}\n:::")
  })

  it("treats anything but the exact attribute spelling as plain text", () => {
    for (const opener of ["::: {.unknown}", "::: {.theorem .lemma}", "::: {.theorem #a #b}", "::: {.theorem title=\"x\" title=\"y\"}", "::: {.theorem title=\"\"}", "::: {.theorem title=\"bad\\q\"}", "::: {#only-id}", "::: {.theorem extra=1}", "::: {.theorem"]) {
      const content = nodes(`${opener}\nbody\n:::`)
      expect(content.some((node) => node.type === "theorem"), opener).toBe(false)
    }
    // Unclosed, indented and fenced openers are text or code.
    expect(nodes("::: {.theorem #open}\nbody").some((node) => node.type === "theorem")).toBe(false)
    expect(nodes("    ::: {.theorem #in}\n    x\n    :::").some((node) => node.type === "theorem")).toBe(false)
    expect(nodes("```\n::: {.theorem #in}\nx\n:::\n```").map((node) => node.type)).toEqual(["code_block"])
  })

  it("handles nesting, code fences in the body, long colon runs and empty bodies", () => {
    const content = nodes([
      "::::: {.example #outer}",
      "Before",
      "",
      "::: {.remark #inner}",
      "Inside",
      ":::",
      "",
      "```",
      ":::",
      "```",
      ":::::",
      "",
      "::: {.definition #empty}",
      ":::",
    ].join("\n"))
    expect(content.map((node) => [node.type, node.kind, node.id])).toEqual([["theorem", "example", "outer"], ["theorem", "definition", "empty"]])
    const children = content[0]!.children as Node[]
    expect(children.map((child) => child.type)).toEqual(["p", "theorem", "code_block"])
    expect((children[1] as Node).id).toBe("inner")
    expect(content[1]!.children).toEqual([{ id: expect.any(String), type: "p", children: [{ text: "" }] }])
  })

  it("reports ID collisions and diagnostics from nested content", () => {
    const result = parse("::: {.theorem #dup}\nUnknown cite [@nobody] {#dup-p}\n:::", { existingIds: ["dup-p"] })
    expect(result.idConflicts).toEqual(["dup-p"])
    const regenerated = parse("::: {.theorem #fresh}\n```underleaf\n{\"type\":\"nope\"}\n```\n:::", { idFactory: counterFactory() })
    expect(regenerated.content).toHaveLength(1)
    expect(regenerated.diagnostics.some((item) => item.code === "markdown-fence-invalid")).toBe(true)
  })
})
