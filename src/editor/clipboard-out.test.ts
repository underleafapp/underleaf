import { describe, expect, it } from "vitest"
import { fragmentToHtml, fragmentToText } from "./clipboard-out"

const fragment = [
  { type: "h2", children: [{ text: "Results" }] },
  { type: "p", children: [{ text: "Energy " }, { type: "inline_equation", texExpression: "E=mc^2", children: [{ text: "" }] }, { text: " holds" }, { type: "footnoteReference", identifier: "1", children: [{ text: "" }] }, { text: ", see " }, { type: "a", url: "https://example.com", children: [{ text: "docs", bold: true }] }, { text: "." }] },
  { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "one" }] },
  { type: "p", listStyleType: "disc", indent: 2, children: [{ text: "nested" }] },
  { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "two" }] },
  { type: "equation", texExpression: "\\int_0^1 x\\,dx", children: [{ text: "" }] },
  { type: "mermaid", source: "graph TD\n A --> B", children: [{ text: "" }] },
  { type: "table", children: [{ type: "tr", children: [{ type: "td", children: [{ type: "p", children: [{ type: "inline_equation", texExpression: "x", children: [{ text: "" }] }] }] }, { type: "td", children: [{ type: "p", children: [{ text: "b" }] }] }] }] },
  { type: "footnoteDefinition", identifier: "1", children: [{ type: "p", children: [{ text: "A note." }] }] },
]

describe("what a copy gives other apps", () => {
  it("writes math once as TeX and keeps display math, diagrams and tables", () => {
    const text = fragmentToText(fragment)
    expect(text).toContain("## Results")
    expect(text).toContain("Energy $E=mc^2$ holds[^1], see docs.")
    expect(text.match(/E=mc\^2/g)).toHaveLength(1)
    expect(text).toContain("- one\n  - nested\n- two")
    expect(text).toContain("$$\n\\int_0^1 x\\,dx\n$$")
    expect(text).toContain("```mermaid\ngraph TD")
    expect(text).toContain("$x$\tb")
    expect(text).toContain("[^1]: A note.")
  })

  it("writes semantic HTML with separate blocks, nested lists and footnotes", () => {
    const html = fragmentToHtml(fragment)
    expect(html).toContain("<h2>Results</h2><p>Energy")
    expect(html).toContain('<a href="https://example.com"><strong>docs</strong></a>')
    expect(html).toContain("<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul>")
    expect(html).toContain('<section class="footnotes">')
    expect(html).toContain('<li id="fn-1">A note.')
    expect(html).not.toContain("data-slate")
  })

  it("never writes an unsafe link", () => {
    expect(fragmentToHtml([{ type: "p", children: [{ type: "a", url: "javascript:alert(1)", children: [{ text: "x" }] }] }])).not.toContain("javascript")
  })

  it("keeps an ordered list restart in both clipboard formats", () => {
    const list = ["first", "restart", "next"].map((text, index) => ({
      type: "p", listStyleType: "decimal", ...(index === 1 ? { listRestart: 7 } : {}), children: [{ text }],
    }))
    expect(fragmentToText(list)).toBe("1. first\n7. restart\n8. next")
    expect(fragmentToHtml(list)).toContain('<ol><li>first</li><li value="7">restart</li><li>next</li></ol>')
  })

  it("uses the editor's normalized numbering when a polite restart was ignored", () => {
    const list = [1, 2, 3].map((listStart) => ({
      type: "p", listStyleType: "decimal", listStart, ...(listStart === 2 ? { listRestartPolite: 7 } : {}),
      children: [{ text: "item" }],
    }))
    expect(fragmentToText(list)).toBe("1. item\n2. item\n3. item")
    expect(fragmentToHtml(list)).not.toContain('value="7"')
  })
})

describe("record blocks as text", () => {
  it("keeps timeline, signature, and cover text while omitting settings and images", () => {
    const timeline = { type: "entry", kind: "timeline", title: "Roadmap", milestones: [{ date: "Q1", event: "Launch" }], children: [{ text: "" }] }
    expect(fragmentToText([timeline])).toBe("Roadmap\n\nQ1 — Launch")
    const signature = { type: "entry", kind: "signature", title: "Agreed", signers: [{ name: "Jane", role: "CEO", image: "data:image/png;base64,abc" }], dateLine: true, children: [{ text: "" }] }
    expect(fragmentToText([signature])).toBe("Agreed\n\nJane — CEO")
    const cover = { type: "entry", kind: "cover", title: "Plan", subject: "Strategy", author: "Jane", date: "2027", logo: "data:image/png;base64,abc", children: [{ text: "" }] }
    expect(fragmentToText([cover])).toBe("Plan\n\nStrategy\n\nJane\n\n2027")
  })
})
