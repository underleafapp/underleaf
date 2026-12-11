import { describe, expect, it } from "vitest"
import { canonicalBlock } from "./underleaf-md-compare"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"

type Node = Record<string, unknown>

const problem: Node = { id: "q1", type: "entry", kind: "problem", question: "Show $x^2 \\ge 0$.", solution: "Trivial.", children: [{ text: "" }] }
const stats: Node = { id: "kpi", type: "entry", kind: "stats", variant: "cards", figures: [{ value: "42%", label: "Growth" }, { value: "18", label: "Countries" }], children: [{ text: "" }] }
const timeline: Node = { id: "plan", type: "entry", kind: "timeline", milestones: [{ date: "Q1", event: "Beta" }, { date: "Q3", event: "Launch" }], children: [{ text: "" }] }
const memo: Node = { id: "memo", type: "entry", kind: "memo", title: "Memorandum", to: "All staff", from: "Jane", date: "1 May", subject: "Move", children: [{ text: "" }] }
const signature: Node = { id: "sign", type: "entry", kind: "signature", signers: [{ name: "Jane Doe", role: "CEO" }], dateLine: true, children: [{ text: "" }] }


describe("entry (record block) fences", () => {
  it("round-trips every kind through an ```entry fence", () => {
    const content = [problem, stats, timeline, memo, signature]
    expect(codec.serializeBlocks(content).filter((block) => block.fenced)).toHaveLength(0)
    const markdown = codec.serialize(content)
    expect(markdown).toContain("```entry {#q1}\n{\n  \"kind\": \"problem\"")
    const back = codec.parse(markdown).content as unknown as Node[]
    content.forEach((node, index) => expect(canonicalBlock(back[index])).toBe(canonicalBlock(node)))
  })

  it("accepts a copied node shape and takes the id from the body", () => {
    const parsed = codec.parse('```entry\n{"type": "entry", "id": "m1", "kind": "memo", "subject": "Move"}\n```')
    expect(parsed.content[0]).toMatchObject({ id: "m1", type: "entry", kind: "memo", subject: "Move", children: [{ text: "" }] })
  })

  it("rejects a component row with a field its kind does not store", () => {
    const parsed = codec.parse('```entry {#kpi}\n{"kind": "stats", "figures": [{"value": "1", "colour": "red"}]}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
  })

  it("no longer reads the removed resume records", () => {
    const parsed = codec.parse('```entry {#job}\n{"kind": "experience", "role": "Engineer"}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
  })

  it("keeps an invalid entry as a code block with a diagnostic", () => {
    const parsed = codec.parse('```entry {#bad}\n{"kind": "spaceship"}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
    expect(parsed.diagnostics[0]).toMatchObject({ code: "markdown-fence-invalid" })
  })
})
