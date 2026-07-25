import { describe, it, expect } from "vitest"
import { renderTemplate } from "./render"


describe("renderTemplate", () => {
  it("renders empty template with page setup", () => {
    const result = renderTemplate("Untitled", [])
    expect(result).toContain("#set page(")
    expect(result).toContain("paper: \"a4\"")
    expect(result).toContain("margin: (top: 2.5cm")
    expect(result).toContain("Latin Modern Roman")
  })

  it("renders with compact margin", () => {
    const result = renderTemplate("T", [], { margin: "compact" })
    expect(result).toContain("1.5cm")
  })

  it("renders with wide margin", () => {
    const result = renderTemplate("T", [], { margin: "wide" })
    expect(result).toContain("3.5cm")
  })

  it("renders with US letter paper", () => {
    const result = renderTemplate("T", [], { paperSize: "us-letter" })
    expect(result).toContain("paper: \"us-letter\"")
  })

  it("disables footer when pageNumbers is false", () => {
    const result = renderTemplate("T", [], { pageNumbers: false })
    expect(result).toContain("footer: none")
    expect(result).toContain("numbering: none")
  })

  it("disables header when header is false", () => {
    const result = renderTemplate("T", [], { header: false })
    expect(result).toContain("header: none")
  })

  it("renders accent color settings", () => {
    const result = renderTemplate("T", [], { accentColor: "#ff0000" })
    expect(result).toContain("rgb(\"#ff0000\")")
  })

  it("does not add accent for black color", () => {
    const result = renderTemplate("T", [], { accentColor: "#000000" })
    expect(result).not.toContain("show heading: set text(fill:")
  })

  it("renders a section block", () => {
    const result = renderTemplate("T", [{ type: "section", data: { heading: "Intro", content: "Text" } }])
    expect(result).toContain("= Intro")
    expect(result).toContain("Text")
  })

  it("renders a code block", () => {
    const result = renderTemplate("T", [{ type: "code", data: { language: "ts", code: "let x = 1" } }])
    expect(result).toContain("```ts")
    expect(result).toContain("1 │ let x = 1")
  })

  it("renders a problem block", () => {
    const result = renderTemplate("T", [{ type: "problem", data: { number: 1, question: "Q?", solution: "A." } }])
    expect(result).toContain("Problem 1")
  })

  it("renders a table block", () => {
    const result = renderTemplate("T", [{ type: "table", data: { caption: "", headers: ["A"], rows: [["1"]] } }])
    expect(result).toContain("#table(")
  })

  it("renders a TOC block", () => {
    const result = renderTemplate("T", [{ type: "toc", data: { title: "Contents" } }])
    expect(result).toContain("#outline(title: [Contents])")
  })

  it("renders an appendix block", () => {
    const result = renderTemplate("T", [{ type: "appendix", data: { title: "Extra", content: "More info" } }])
    expect(result).toContain("= Appendix: Extra")
    expect(result).toContain("More info")
  })

  it("renders a page break", () => {
    const result = renderTemplate("T", [{ type: "pagebreak", data: {} }])
    expect(result).toContain("#pagebreak()")
  })

  it("renders an HR block", () => {
    const result = renderTemplate("T", [{ type: "hr", data: {} }])
    expect(result).toContain("#line(length: 100%")
  })

  it("renders math block (inline)", () => {
    const result = renderTemplate("T", [{ type: "math", data: { equation: "x^2", isBlock: false, caption: "" } }])
    expect(result).toContain("$")
    expect(result).toContain("x^2")
  })

  it("renders math block (display with caption)", () => {
    const result = renderTemplate("T", [{ type: "math", data: { equation: "\\int", isBlock: true, caption: "Eq" } }])
    expect(result).toContain("#figure(")
    expect(result).toContain("integral")
  })

  it("renders bar chart block", () => {
    const result = renderTemplate("T", [{ type: "barchart", data: { title: "Chart", labels: ["A", "B"], datasets: [{ label: "S", data: [1, 2] }], caption: "" } }])
    expect(result).toContain("stack(dir: ttb")
    expect(result).toContain("Chart")
  })

  it("renders empty bar chart with no data", () => {
    const result = renderTemplate("T", [{ type: "barchart", data: { title: "", labels: [], datasets: [], caption: "" } }])
    expect(result).toBeDefined()
    expect(result).toContain("set page(")
  })

  it("skips unknown block types", () => {
    const result = renderTemplate("T", [{ type: "unknown" as any, data: {} }])
    expect(result).toContain("#set page(")
  })
})

describe("renderTemplate - syntax highlighting", () => {
  it("enables syntax highlighting by default", () => {
    const result = renderTemplate("T", [])
    expect(result).toContain("show raw.where(block: true)")
  })

  it("adds line numbers to code blocks by default", () => {
    const result = renderTemplate("T", [{ type: "code", data: { language: "ts", code: "let x = 1\nlet y = 2" } }])
    expect(result).toContain("1 │ let x = 1")
    expect(result).toContain("2 │ let y = 2")
  })

  it("disables line numbers when false", () => {
    const result = renderTemplate("T", [{ type: "code", data: { language: "ts", code: "let x = 1\nlet y = 2" } }], { lineNumbers: false })
    expect(result).not.toContain("1 │ let x = 1")
    expect(result).toContain("let x = 1\nlet y = 2")
  })

  it("disables syntax highlighting", () => {
    const result = renderTemplate("T", [{ type: "code", data: { language: "python", code: "x = 1" } }], { syntaxHighlighting: false, lineNumbers: false })
    expect(result).not.toContain("```python")
    expect(result).toContain("```\nx = 1")
  })
})

describe("renderTemplate - image", () => {
  it("renders image with _imageId and caption", () => {
    const result = renderTemplate("T", [{ type: "image", data: { _imageId: "img1", _ext: "png", caption: "Figure 1", width: "50%", alignment: "center" } }])
    expect(result).toContain("image(\"/images/img1.png\"")
    expect(result).toContain("Figure 1")
  })

  it("renders image without _imageId as empty", () => {
    const result = renderTemplate("T", [{ type: "image", data: { _imageId: undefined, caption: "", width: "100%" } }])
    expect(result).not.toContain("image(")
  })

  it("renders image with borderRadius", () => {
    const result = renderTemplate("T", [{ type: "image", data: { _imageId: "i", _ext: "jpg", caption: "", width: "100%", borderRadius: 5 } }])
    expect(result).toContain("radius: 5pt")
    expect(result).toContain("clip: true")
  })
})

describe("renderTemplate - page setup header", () => {
  it("shows title in header when enabled", () => {
    const result = renderTemplate("My Document", [], { header: true })
    expect(result).toContain("My Document")
  })
})

describe("renderTemplate - variable resolution", () => {
  it("resolves cover field variables in block content", () => {
    const blocks = [
      { id: "c1", type: "cover" as const, data: { title: "My Paper", author: "Alice", subject: "Physics", date: "2026", college: "MIT", registrationNumber: "42" } },
      { id: "s1", type: "section" as const, data: { heading: "{{title}}", content: "Authored by {{author}} at {{college}}" } },
    ]
    const result = renderTemplate("T", blocks as any)
    expect(result).toContain("= My Paper")
    expect(result).toContain("Authored by Alice at MIT")
  })

  it("resolves cover field variables in the title/header", () => {
    const blocks = [
      { id: "c1", type: "cover" as const, data: { title: "Doc Title", author: "Bob", subject: "CS", date: "2026", college: "Harvard", registrationNumber: "1" } },
    ]
    const result = renderTemplate("{{title}}", blocks as any, { header: true })
    expect(result).toContain("Doc Title")
  })

  it("resolves user-defined variables", () => {
    const blocks = [
      { id: "s1", type: "section" as const, data: { heading: "Report", content: "Course: {{courseCode}}" } },
    ]
    const result = renderTemplate("T", blocks as any, undefined, [{ key: "courseCode", value: "CS101" }])
    expect(result).toContain("Course: CS101")
  })

  it("resolves built-in date variables", () => {
    const blocks = [
      { id: "s1", type: "section" as const, data: { heading: "Report", content: "Generated {{currentDate}}" } },
    ]
    const result = renderTemplate("T", blocks as any)
    expect(result).toContain("Generated")
    expect(result).toContain(new Date().getFullYear().toString())
  })

  it("resolves variables in appendix content", () => {
    const blocks = [
      { id: "c1", type: "cover" as const, data: { title: "Doc", author: "Alice", subject: "", date: "", college: "", registrationNumber: "" } },
      { id: "a1", type: "appendix" as const, data: { title: "Appendix", content: "See {{author}}'s notes" } },
    ]
    const result = renderTemplate("T", blocks as any)
    expect(result).toContain("See Alice's notes")
  })

  it("resolves variables in callout content", () => {
    const blocks = [
      { id: "c1", type: "cover" as const, data: { title: "Doc", author: "Bob", subject: "", date: "", college: "", registrationNumber: "" } },
      { id: "cl1", type: "callout" as const, data: { content: "Note from {{author}}", variant: "info" } },
    ]
    const result = renderTemplate("T", blocks as any)
    expect(result).toContain("Note from Bob")
  })

  it("resolves variables in blockquote text", () => {
    const blocks = [
      { id: "c1", type: "cover" as const, data: { title: "Doc", author: "Bob", subject: "", date: "", college: "", registrationNumber: "" } },
      { id: "bq1", type: "blockquote" as const, data: { quote: "Said by {{author}}", citation: "{{title}}" } },
    ]
    const result = renderTemplate("T", blocks as any)
    expect(result).toContain("Said by Bob")
    expect(result).toContain("Doc")
  })
})
