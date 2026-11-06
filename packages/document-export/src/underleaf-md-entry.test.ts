import { describe, expect, it } from "vitest"
import { canonicalBlock } from "./underleaf-md-compare"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { renderEntry, entryRichText } from "./typst/render-entry"
import type { TElement, TypstRenderContext } from "./typst/types"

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

const render = (node: Node) => renderEntry(node as unknown as TElement, {} as TypstRenderContext)

describe("entry (record block) fences", () => {
  it("round-trips every kind through an ```entry fence", () => {
    const content = [contact, experience, problem]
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

  it("keeps an invalid entry as a code block with a diagnostic", () => {
    const parsed = codec.parse('```entry {#bad}\n{"kind": "spaceship"}\n```')
    expect(parsed.content[0]).toMatchObject({ type: "code_block" })
    expect(parsed.diagnostics[0]).toMatchObject({ code: "markdown-fence-invalid" })
  })
})

describe("entry Typst rendering", () => {
  it("escapes field text and shows the date range", () => {
    const typst = render(experience)
    expect(typst).toContain("*Engineer*")
    expect(typst).toContain("2024 – Present")
    expect(typst).toContain("\\#fast")
  })

  it("links contact details with string URLs", () => {
    const typst = render(contact)
    expect(typst).toContain('#link("https://github.com/jane")[GitHub]')
    expect(typst).toContain('#link("mailto:jane@example.com")')
  })

  it("numbers problems and converts inline math", () => {
    const typst = render(problem)
    expect(typst).toContain("ul-problem.step()")
    expect(typst).toMatch(/\$x\^2 .*0\$/)
    expect(entryRichText("costs \\$5")).toBe("costs \\$5")
  })
})
