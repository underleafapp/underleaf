import { describe, expect, it } from "vitest"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { splitFrontMatter } from "./underleaf-md-front-matter"

const generated = "1c4d6754-3356-4747-b405-9ff80fc75079"
const content = [
  { id: "intro", type: "h1", children: [{ text: "Introduction" }] },
  {
    id: generated, type: "p", children: [
      { text: "As shown in " }, { id: "r1", type: "ref", target: "fig-a", children: [{ text: "" }] },
      { text: " and by " }, { id: "c1", type: "cite", keys: ["knuth1984"], children: [{ text: "" }] }, { text: ", {{venue}}." },
    ],
  },
  { id: "fig-a", type: "img", url: "https://example.com/a.png", caption: [{ text: "A figure" }], children: [{ text: "" }] },
]

describe("exportDocument", () => {
  it("keeps citations, references and their targets but drops unused generated IDs", () => {
    const markdown = codec.exportDocument(content, { variables: [{ key: "venue", value: "ACL" }] })
    expect(markdown).toContain("As shown in @fig-a and by [@knuth1984], ACL.")
    expect(markdown).toContain("{#fig-a}")
    expect(markdown).not.toContain(generated)
  })

  it("writes the title block as front matter that reads back", () => {
    const frontMatter = {
      title: "Routed: \"Sparse\" Attention", subtitle: "A study", date: "2026-11-20", keywords: ["a", "b, c"], abstract: "Line one.\n\nLine two.",
      affiliations: ["Northfield University"], authors: [{ name: "Maya Chen", affiliations: [0], email: "maya@example.org", corresponding: true }],
    }
    const markdown = codec.exportDocument(content, { frontMatter })
    expect(markdown.startsWith("---\ntitle:")).toBe(true)
    const split = splitFrontMatter(markdown)
    expect(split.kind === "ok" && split.frontMatter).toEqual(frontMatter)
  })
})
