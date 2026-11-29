import { describe, expect, it } from "vitest"
import { canonicalBlock } from "./underleaf-md-compare"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"

type Node = Record<string, unknown>

const experience: Node = {
  id: "job1", type: "entry", kind: "experience", role: "Engineer", organization: "Acme", startDate: "2024", current: true,
  bullets: ["Cut build time by 40% #fast"], technologies: ["TypeScript"], children: [{ text: "" }],
}
const contact: Node = {
  id: "me", type: "entry", kind: "contact", variant: "split", name: "Jane Doe", email: "jane@example.com",
  links: [{ label: "GitHub", url: "https://github.com/jane" }], children: [{ text: "" }],
}
const problem: Node = { id: "q1", type: "entry", kind: "problem", question: "Show $x^2 \\ge 0$.", solution: "Trivial.", children: [{ text: "" }] }
const stats: Node = { id: "kpi", type: "entry", kind: "stats", variant: "cards", figures: [{ value: "42%", label: "Growth" }, { value: "18", label: "Countries" }], children: [{ text: "" }] }
const timeline: Node = { id: "plan", type: "entry", kind: "timeline", milestones: [{ date: "Q1", event: "Beta" }, { date: "Q3", event: "Launch" }], children: [{ text: "" }] }
const memo: Node = { id: "memo", type: "entry", kind: "memo", title: "Memorandum", to: "All staff", from: "Jane", date: "1 May", subject: "Move", children: [{ text: "" }] }
const signature: Node = { id: "sign", type: "entry", kind: "signature", signers: [{ name: "Jane Doe", role: "CEO" }], dateLine: true, children: [{ text: "" }] }


describe("entry (record block) fences", () => {
  it("round-trips every kind through an ```entry fence", () => {
    const content = [contact, experience, problem, stats, timeline, memo, signature]
    expect(codec.serializeBlocks(content).filter((block) => block.fenced)).toHaveLength(0)
    const markdown = codec.serialize(content)
    expect(markdown).toContain("```entry {#job1}\n{\n  \"kind\": \"experience\"")
    const back = codec.parse(markdown).content as unknown as Node[]
    content.forEach((node, index) => expect(canonicalBlock(back[index])).toBe(canonicalBlock(node)))
  })

  it("accepts a copied node shape and takes the id from the body", () => {
    const parsed = codec.parse('```entry\n{"type": "entry", "id": "ed1", "kind": "education", "school": "MIT"}\n```')
    expect(parsed.content[0]).toMatchObject({ id: "ed1", type: "entry", kind: "education", school: "MIT", children: [{ text: "" }] })
  })

  it("rejects a component row with a field its kind does not store", () => {
    const parsed = codec.parse('```entry {#kpi}\n{"kind": "stats", "figures": [{"value": "1", "colour": "red"}]}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
  })

  it("keeps an invalid entry as a code block with a diagnostic", () => {
    const parsed = codec.parse('```entry {#bad}\n{"kind": "spaceship"}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
    expect(parsed.diagnostics[0]).toMatchObject({ code: "markdown-fence-invalid" })
  })
})
