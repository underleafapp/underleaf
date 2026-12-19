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
})

describe("record blocks as text", () => {
  it("keeps the text a record block stores in its fields", () => {
    const problem = { type: "entry", kind: "problem", title: "Squares", question: "Show that $x^2 \\ge 0$.", solution: "Both signs give a non-negative product.", children: [{ text: "" }] }
    expect(fragmentToText([problem])).toBe("Squares\n\nShow that $x^2 \\ge 0$.\n\nBoth signs give a non-negative product.")
    const invoice = { type: "entry", kind: "invoice", number: "INV-1", currency: "$", items: [{ description: "Design", quantity: "1", price: "2400" }], children: [{ text: "" }] }
    expect(fragmentToText([invoice])).toBe("INV-1\n\nDesign — 1 — 2400")
    const resume = { type: "entry", kind: "resume", name: "Jane", sections: [{ title: "Experience", entries: [{ title: "Engineer", titleRight: "2024", bullets: ["Shipped it"] }] }], children: [{ text: "" }] }
    expect(fragmentToText([resume])).toBe("Jane\n\nExperience\nEngineer — 2024\nShipped it")
  })
})
