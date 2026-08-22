import { describe, it, expect } from "vitest"
import { renderTemplate, getContentArea } from "./render"
import { ALL_BLOCK_TYPES, TEXT_FONT_BLOCK_TYPES } from "@/types/block"

describe("getContentArea", () => {
  it("returns A4 content area with default margins", () => {
    const area = getContentArea()
    expect(area.width).toBe(160)
    expect(area.height).toBe(247)
  })

  it("handles European comma in custom margins", () => {
    const area = getContentArea({ customMargins: { top: "2,5cm", bottom: "2,5cm", left: "2,5cm", right: "2,5cm" } } as any)
    expect(area.width).toBe(160)
    expect(area.height).toBe(247)
  })

  it("clamps negative custom margins", () => {
    const area = getContentArea({ customMargins: { top: "-1cm", bottom: "-1cm", left: "-1cm", right: "-1cm" } } as any)
    expect(area.width).toBeGreaterThan(0)
    expect(area.height).toBeGreaterThan(0)
  })

  it("handles zero margins", () => {
    const area = getContentArea({ customMargins: { top: "0cm", bottom: "0cm", left: "0cm", right: "0cm" } } as any)
    expect(area.width).toBe(210)
    expect(area.height).toBe(297)
  })

  it("handles empty custom margin strings", () => {
    const area = getContentArea({ customMargins: { top: "", bottom: "", left: "", right: "" } } as any)
    expect(area.width).toBe(160)
    expect(area.height).toBe(247)
  })

  it("handles NaN margin values", () => {
    const area = getContentArea({ customMargins: { top: "abc", bottom: "def", left: "ghi", right: "jkl" } } as any)
    expect(area.width).toBe(160)
    expect(area.height).toBe(247)
  })

  it("returns US letter content area", () => {
    const area = getContentArea({ paperSize: "us-letter" } as any)
    expect(area.width).toBeCloseTo(165.9, 1)
    expect(area.height).toBeCloseTo(229.4, 1)
  })
})

describe("renderTemplate - page setup", () => {
  it("renders empty template with page setup", () => {
    const result = renderTemplate("Untitled", []).source
    expect(result).toContain("#set page(")
    expect(result).toContain("paper: \"a4\"")
    expect(result).toContain("margin: (top: 2.5cm")
  })

  it("renders with compact margin", () => {
    const result = renderTemplate("T", [], { margin: "compact" }).source
    expect(result).toContain("1.5cm")
  })

  it("renders with wide margin", () => {
    const result = renderTemplate("T", [], { margin: "wide" }).source
    expect(result).toContain("3.5cm")
  })

  it("renders with US letter paper", () => {
    const result = renderTemplate("T", [], { paperSize: "us-letter" }).source
    expect(result).toContain("paper: \"us-letter\"")
  })

  it("disables footer when pageNumbers is false", () => {
    const result = renderTemplate("T", [], { pageNumbers: false }).source
    expect(result).toContain("footer: none")
    expect(result).toContain("numbering: none")
  })

  it("disables header when header is false", () => {
    const result = renderTemplate("T", [], { header: false }).source
    expect(result).toContain("header: none")
  })

  it("renders accent color settings", () => {
    const result = renderTemplate("T", [], { accentColor: "#ff0000" }).source
    expect(result).toContain("rgb(\"#ff0000\")")
  })
})

describe("renderTemplate - block types", () => {
  it("renders a section block", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Intro", content: "Text" } }]).source
    expect(result).toContain("= Intro")
    expect(result).toContain("Text")
  })

  it("renders a code block", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "ts", code: "let x = 1" } }]).source
    expect(result).toContain("```ts")
    expect(result).toContain("let x = 1")
  })

  it("renders a problem block", () => {
    const result = renderTemplate("T", [{ type: "problem", id: "1", data: { number: 1, question: "Q?", solution: "A." } }]).source
    expect(result).toContain("Problem 1")
  })

  it("renders a table block", () => {
    const result = renderTemplate("T", [{ type: "table", id: "1", data: { headers: ["A"], rows: [["1"]] } }]).source
    expect(result).toContain("#table(")
  })

  it("renders a TOC block", () => {
    const result = renderTemplate("T", [{ type: "toc", id: "1", data: { title: "Contents" } }]).source
    expect(result).toContain("#outline(title: [Contents])")
  })

  it("renders an appendix block", () => {
    const result = renderTemplate("T", [{ type: "appendix", id: "1", data: { title: "Extra", content: "More info" } }]).source
    expect(result).toContain("= Appendix: Extra")
    expect(result).toContain("More info")
  })

  it("renders a page break", () => {
    const result = renderTemplate("T", [{ type: "pagebreak", id: "1", data: {} }]).source
    expect(result).toContain("#pagebreak()")
  })

  it("renders an HR block (line variant)", () => {
    const result = renderTemplate("T", [{ type: "hr", id: "1", data: { variant: "line" } }]).source
    expect(result).toContain("#line(length: 100%")
  })

  it("renders math block (display with caption)", () => {
    const result = renderTemplate("T", [{ type: "math", id: "1", data: { equation: "\\int", isBlock: true, caption: "Eq" } }]).source
    expect(result).toContain("#figure(")
    expect(result).toContain("integral")
  })

  it("renders bar chart block", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { title: "Chart", labels: ["A", "B"], datasets: [{ label: "S", data: [1, 2] }] } }]).source
    expect(result).toContain("stack(dir: ttb")
    expect(result).toContain("Chart")
  })

  it("renders empty bar chart with no data", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: [], datasets: [] } }]).source
    expect(result).toContain("set page(")
  })

  it("skips unknown block types", () => {
    const result = renderTemplate("T", [{ type: "unknown" as any, id: "99", data: {} }]).source
    expect(result).toContain("#set page(")
  })
})

describe("renderTemplate - fonts", () => {
  it("emits the document font from a catalog id", () => {
    const result = renderTemplate("T", [], { fontFamily: "lora" }).source
    expect(result).toContain('#set text(font: "Lora")')
  })

  it("emits the document font from a legacy family name", () => {
    const result = renderTemplate("T", [], { fontFamily: "Source Serif 4" }).source
    expect(result).toContain('#set text(font: "Source Serif 4")')
  })

  it("defaults to Latin Modern Roman when font is unset", () => {
    const result = renderTemplate("T", []).source
    expect(result).toContain('#set text(font: "Latin Modern Roman")')
  })

  it("falls back to Latin Modern Roman for unknown stored fonts", () => {
    const result = renderTemplate("T", [], { fontFamily: "Comic Sans MS" }).source
    expect(result).toContain('#set text(font: "Latin Modern Roman")')
  })

  it("wraps a text block with a scoped font override", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Intro", content: "Text", fontFamily: "lora" } }]).source
    expect(result).toContain("#block[\n  #set text(font: \"Lora\")\n  = Intro")
  })

  it("applies the scoped font wrapper to every text-font block type", () => {
    // Pins renderTemplate against TEXT_FONT_BLOCK_TYPES (types/block.ts):
    // adding a new text block to the constant without wiring the renderer
    // fails here.
    for (const type of TEXT_FONT_BLOCK_TYPES) {
      const result = renderTemplate("T", [{ type, id: `b-${type}`, data: { fontFamily: "lora" } }]).source
      expect(result, type).toContain('#set text(font: "Lora")')
      expect(result, type).toContain("#block[\n  #set text(font: \"Lora\")")
    }
  })

  it("never applies the scoped font wrapper to non-text blocks", () => {
    for (const type of ALL_BLOCK_TYPES) {
      if (TEXT_FONT_BLOCK_TYPES.includes(type)) continue
      // renderCode reads `data.code` unguarded; every other renderer safely
      // emits nothing for empty data.
      const data = type === "code" ? { fontFamily: "lora", code: "" } : { fontFamily: "lora" }
      const result = renderTemplate("T", [{ type, id: `b-${type}`, data }]).source
      expect(result, type).not.toContain('#set text(font: "Lora")')
    }
  })

  it("wraps the whole block output (heading included), not just body", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Intro", content: "Text", fontFamily: "playfair-display" } }]).source
    const blockStart = result.indexOf("#block[")
    const headingIdx = result.indexOf("= Intro")
    expect(blockStart).toBeGreaterThan(-1)
    expect(headingIdx).toBeGreaterThan(blockStart)
  })

  it("leaves blocks without a font untouched (no block wrapper)", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Intro", content: "Text" } }]).source
    expect(result).toContain("= Intro")
    expect(result).not.toContain("#block[")
  })

  it("does not wrap media/structural blocks even with a font value", () => {
    const result = renderTemplate("T", [
      { type: "code", id: "1", data: { language: "ts", code: "x", fontFamily: "lora" } },
      { type: "image", id: "2", data: { _imageId: "img", _ext: "png", caption: "", width: "100%", fontFamily: "lora" } },
      { type: "pagebreak", id: "3", data: { fontFamily: "lora" } },
    ]).source
    expect(result).not.toContain("#block[")
  })

  it("keeps the source map aligned when wrapping", () => {
    const blocks = [
      { type: "section", id: "a", data: { heading: "One", content: "Text", fontFamily: "lora" } },
      { type: "section", id: "b", data: { heading: "Two", content: "More" } },
    ]
    const { source, sourceMap } = renderTemplate("T", blocks as any)
    expect(sourceMap).toHaveLength(2)
    for (const entry of sourceMap) {
      const lines = source.split("\n").slice(entry.startLine - 1, entry.endLine)
      expect(lines.join("\n").length).toBeGreaterThan(0)
    }
    expect(sourceMap[0].startLine).toBeGreaterThanOrEqual(1)
    expect(sourceMap[1].startLine).toBeGreaterThan(sourceMap[0].endLine)
  })
})

describe("renderTemplate - cover page", () => {
  const coverBase = { enabled: true as const, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] }

  it("renders centered cover with all fields", () => {
    const result = renderTemplate("T", [], {
      coverPage: { ...coverBase, title: "My Paper", author: "Alice", subject: "Physics", date: "2026", college: "MIT", registrationNumber: "42", lines: [{ label: "Course", value: "CS101" }], variant: "centered" },
    }).source
    expect(result).toContain("center + top")
    expect(result).toContain("My Paper")
    expect(result).toContain("Alice")
    expect(result).toContain("Course: CS101")
    // The cover renders as page one: its content ends with its own page break.
    expect(result).toContain("#pagebreak()")
  })

  it("renders the cover page before all blocks", () => {
    const result = renderTemplate("T", [{ type: "section", id: "s1", data: { heading: "Intro", content: "Body", level: 1 } }], {
      coverPage: { ...coverBase, title: "First Page" },
    }).source
    expect(result.indexOf("First Page")).toBeLessThan(result.indexOf("= Intro"))
  })

  it("renders academic cover with college", () => {
    const result = renderTemplate("T", [], { coverPage: { ...coverBase, title: "Thesis", author: "Bob", subject: "CS", date: "2026", college: "Harvard", variant: "academic" } }).source
    expect(result).toContain("Harvard")
    expect(result).toContain("Thesis")
  })

  it("renders minimal cover", () => {
    const result = renderTemplate("T", [], { coverPage: { ...coverBase, title: "Report", author: "Charlie", date: "2026", lines: [{ label: "Course", value: "CS101" }], variant: "minimal" } }).source
    expect(result).toContain("Report")
    expect(result).toContain("Charlie")
    expect(result).toContain("Course: CS101")
  })

  it("emits nothing for a disabled or missing cover page", () => {
    const disabled = renderTemplate("T", [], { coverPage: { ...coverBase, enabled: false, title: "Hidden" } }).source
    expect(disabled).not.toContain("Hidden")
    const absent = renderTemplate("T", []).source
    expect(absent).not.toContain("#pagebreak()")
  })

  it("applies the per-cover font override in a scoped wrapper", () => {
    const result = renderTemplate("T", [], { coverPage: { ...coverBase, title: "Fancy", fontFamily: "lora" } }).source
    expect(result).toMatch(/#block\[\n\s*#set text\(font: /)
  })
})

describe("renderTemplate - code variants", () => {
  it("renders terminal code variant", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "bash", code: "echo hi", variant: "terminal", caption: "" } }]).source
    expect(result).toContain("bash")
  })

  it("renders minimal code variant", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "py", code: "x = 1", variant: "minimal", caption: "" } }]).source
    expect(result).toContain("```py")
    expect(result).toContain("x = 1")
  })
})

describe("renderTemplate - HR variants", () => {
  it("renders dashed HR", () => {
    const result = renderTemplate("T", [{ type: "hr", id: "1", data: { variant: "dashed" } }]).source
    expect(result).toContain("dash: \"dashed\"")
  })

  it("renders dotted HR", () => {
    const result = renderTemplate("T", [{ type: "hr", id: "1", data: { variant: "dotted" } }]).source
    expect(result).toContain("dash: \"dotted\"")
  })

  it("renders thick HR", () => {
    const result = renderTemplate("T", [{ type: "hr", id: "1", data: { variant: "thick" } }]).source
    expect(result).toContain("stroke: 3pt +")
  })

  it("renders spacer HR", () => {
    const result = renderTemplate("T", [{ type: "hr", id: "1", data: { variant: "spacer" } }]).source
    expect(result).toContain("v(1em)")
  })
})

describe("renderTemplate - problem variants", () => {
  it("renders compact problem variant", () => {
    const result = renderTemplate("T", [{ type: "problem", id: "1", data: { number: 1, question: "Q?", solution: "A.", variant: "compact" } }]).source
    expect(result).toContain("Problem 1")
  })

  it("renders boxed problem variant", () => {
    const result = renderTemplate("T", [{ type: "problem", id: "1", data: { number: 1, question: "Q?", solution: "A.", variant: "boxed" } }]).source
    expect(result).toContain("block(stroke:")
  })

  it("renders standard problem variant", () => {
    const result = renderTemplate("T", [{ type: "problem", id: "1", data: { number: 1, question: "Q?", solution: "A.", variant: "standard" } }]).source
    expect(result).toContain("1.")
  })
})

describe("renderTemplate - callout variants", () => {
  it("renders info callout", () => {
    const result = renderTemplate("T", [{ type: "callout", id: "1", data: { content: "**Note**: important", variant: "info" } }]).source
    expect(result).toContain("strong[Note]")
    expect(result).toContain("important")
  })

  it("renders warning callout", () => {
    const result = renderTemplate("T", [{ type: "callout", id: "1", data: { content: "Warning text", variant: "warning" } }]).source
    expect(result).toContain("Warning")
  })

  it("renders danger callout", () => {
    const result = renderTemplate("T", [{ type: "callout", id: "1", data: { content: "Danger!", variant: "danger" } }]).source
    expect(result).toContain("Danger!")
  })
})

describe("renderTemplate - table variants", () => {
  it("renders table with minimal variant", () => {
    const result = renderTemplate("T", [{ type: "table", id: "1", data: { headers: ["A", "B"], rows: [["1", "2"]], variant: "minimal" } }]).source
    expect(result).toContain("#table(")
  })

  it("renders table without headers", () => {
    const result = renderTemplate("T", [{ type: "table", id: "1", data: { headers: ["A"], rows: [["1"]], showHeader: false } }]).source
    expect(result).toContain("#table(")
  })
})

describe("renderTemplate - section variants", () => {
  it("renders decorative section variant", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Decorated", content: "Content", variant: "decorative", level: 2 } }]).source
    expect(result).toContain("Decorated")
    expect(result).toContain("Content")
  })

  it("themes decorative section accent with global accent color", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Decorated", content: "Content", variant: "decorative" } }], { accentColor: "#ff0000" }).source
    expect(result).toContain('rect(width: 3pt, height: 1em, fill: rgb("#ff0000"))')
  })

  it("prefers per-block accent color over global accent color", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Decorated", content: "Content", variant: "decorative", accentColor: "#123456" } }], { accentColor: "#ff0000" }).source
    expect(result).toContain('rect(width: 3pt, height: 1em, fill: rgb("#123456"))')
    expect(result).not.toContain('rect(width: 3pt, height: 1em, fill: rgb("#ff0000"))')
  })

  it("keeps indigo accent for decorative section without any accent color", () => {
    const result = renderTemplate("T", [{ type: "section", id: "1", data: { heading: "Decorated", content: "Content", variant: "decorative" } }]).source
    expect(result).toContain('rect(width: 3pt, height: 1em, fill: rgb("#4f46e5"))')
  })
})

describe("renderTemplate - image with sizing", () => {
  it("caps width to prevent vertical overflow for tall images", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "tall", _ext: "png", caption: "", width: "100%", naturalWidth: 100, naturalHeight: 300 } }]).source
    expect(result).toMatch(/width: (?:[0-4]?\d|5[0-1])\.\d%/)
  })

  it("does not cap width for images that fit the page", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "wide", _ext: "png", caption: "", width: "100%", naturalWidth: 300, naturalHeight: 100 } }]).source
    expect(result).toContain("width: 100%")
    expect(result).not.toContain("min(")
  })

  it("renders image with borderRadius and clip", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "i", _ext: "jpg", caption: "", width: "100%", borderRadius: 5 } }]).source
    expect(result).toContain("radius: 5pt")
    expect(result).toContain("clip: true")
  })
})

describe("renderTemplate - syntax highlighting", () => {
  it("enables syntax highlighting by default", () => {
    const result = renderTemplate("T", []).source
    expect(result).toContain("show raw.where(block: true)")
  })

  it("does not add line numbers by default", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "ts", code: "let x = 1\nlet y = 2" } }]).source
    expect(result).not.toContain("1 │ let x = 1")
    expect(result).not.toContain("2 │ let y = 2")
    expect(result).toContain("let x = 1\nlet y = 2")
  })

  it("adds line numbers when explicitly enabled", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "ts", code: "let x = 1\nlet y = 2" } }], { lineNumbers: true }).source
    expect(result).toContain("1 │ let x = 1")
    expect(result).toContain("2 │ let y = 2")
  })

  it("disables line numbers when false", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "ts", code: "let x = 1\nlet y = 2" } }], { lineNumbers: false }).source
    expect(result).not.toContain("1 │ let x = 1")
    expect(result).toContain("let x = 1\nlet y = 2")
  })

  it("disables syntax highlighting", () => {
    const result = renderTemplate("T", [{ type: "code", id: "1", data: { language: "python", code: "x = 1" } }], { syntaxHighlighting: false, lineNumbers: false }).source
    expect(result).not.toContain("```python")
    expect(result).toContain("```\nx = 1")
  })
})

describe("renderTemplate - variable resolution", () => {
  it("resolves cover field variables in block content", () => {
    const blocks = [
      { id: "s1", type: "section" as const, data: { heading: "{{title}}", content: "Authored by {{author}} at {{college}}" } },
    ]
    const result = renderTemplate("T", blocks as any, {
      coverPage: { enabled: true, title: "My Paper", author: "Alice", subject: "Physics", date: "2026", college: "MIT", registrationNumber: "42", lines: [] },
    }).source
    expect(result).toContain("= My Paper")
    expect(result).toContain("Authored by Alice at MIT")
  })

  it("resolves cover variables even when the cover page is disabled", () => {
    const blocks = [{ id: "s1", type: "section" as const, data: { heading: "{{title}}", content: "" } }]
    const result = renderTemplate("T", blocks as any, {
      coverPage: { enabled: false, title: "Still Resolved", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    }).source
    expect(result).toContain("= Still Resolved")
  })

  it("resolves user-defined variables", () => {
    const blocks = [{ id: "s1", type: "section" as const, data: { heading: "Report", content: "Course: {{courseCode}}" } }]
    const result = renderTemplate("T", blocks as any, undefined, [{ key: "courseCode", value: "CS101" }]).source
    expect(result).toContain("Course: CS101")
  })

  it("resolves built-in date variables", () => {
    const blocks = [{ id: "s1", type: "section" as const, data: { heading: "Report", content: "Generated {{currentDate}}" } }]
    const result = renderTemplate("T", blocks as any).source
    expect(result).toContain("Generated")
    expect(result).toContain(new Date().getFullYear().toString())
  })
})

describe("renderBarChart", () => {
  it("renders single series with correct structure", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { title: "Test", labels: ["A", "B"], datasets: [{ label: "S", data: [1, 2] }] } }]).source
    expect(result).toContain("stack(dir: ttb")
    expect(result).toContain("rect(fill:")
    expect(result).toContain("Test")
  })

  it("renders multi-series with legend", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: ["A", "B"], datasets: [{ label: "S1", data: [1, 2] }, { label: "S2", data: [3, 4] }] } }]).source
    expect(result).toContain("S1")
    expect(result).toContain("S2")
  })

  it("renders empty dataset gracefully", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: [], datasets: [] } }]).source
    expect(result).toContain("#set page(")
  })

  it("handles NaN values without crashing", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: ["A"], datasets: [{ label: "S", data: [NaN] }] } }]).source
    expect(result).toContain("rect(fill:")
  })

  it("renders custom colors", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: ["A"], datasets: [{ label: "S", data: [1] }], colors: ["#ff0000"] } }]).source
    expect(result).toContain("ff0000")
  })

  it("renders showValues for tall enough bars", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: ["A"], datasets: [{ label: "S", data: [100] }], showValues: true } }]).source
    expect(result).toContain("6pt")
  })

  it("renders custom barBorderRadius", () => {
    const result = renderTemplate("T", [{ type: "barchart", id: "1", data: { labels: ["A"], datasets: [{ label: "S", data: [1] }], barBorderRadius: 5 } }]).source
    expect(result).toContain("radius: 5pt")
  })
})

describe("renderImage", () => {
  it("renders image with percent width", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "test", _ext: "png", caption: "", width: "100%", naturalWidth: 100, naturalHeight: 100 } }]).source
    expect(result).toContain('image("/images/test.png"')
    expect(result).toContain("width: 100%")
  })

  it("renders image with non-percent width (auto)", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "test", _ext: "png", caption: "", width: "auto", naturalWidth: 100, naturalHeight: 100 } }]).source
    expect(result).toContain('image("/images/test.png"')
    expect(result).toContain("width: auto")
  })

  it("renders image with pt width", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "test", _ext: "png", caption: "", width: "300pt", naturalWidth: 100, naturalHeight: 100 } }]).source
    expect(result).toContain("width: 300pt")
  })

  it("renders image with borderRadius", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "test", _ext: "png", caption: "", width: "100%", borderRadius: 8 } }]).source
    expect(result).toContain("radius: 8pt")
    expect(result).toContain("clip: true")
  })

  it("renders image with border", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { _imageId: "test", _ext: "png", caption: "", width: "100%", borderColor: "#ff0000", borderWidth: 2 } }]).source
    expect(result).toContain("rgb")
    expect(result).toContain("stroke: 2pt")
  })

  it("returns empty for missing _imageId", () => {
    const result = renderTemplate("T", [{ type: "image", id: "1", data: { caption: "", width: "100%" } }]).source
    expect(result).not.toContain('image("')
  })
})

describe("renderMermaidBlock", () => {
  it("renders an svg image with a figure caption", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", caption: "Flow", width: "100%", naturalWidth: 100, naturalHeight: 50 } }]).source
    expect(result).toContain('image("/images/d1.svg"')
    expect(result).toContain("width: 100%")
    expect(result).toContain("Flow")
    expect(result).toContain("supplement: [Figure]")
  })

  it("honours a rasterized png fallback via _ext", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", _ext: "png", caption: "", width: "100%", naturalWidth: 100, naturalHeight: 50 } }]).source
    expect(result).toContain('image("/images/d1.png"')
  })

  it("omits figure numbering when figureLabels are disabled", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", caption: "Flow", width: "100%" } }], { figureLabels: false }).source
    expect(result).toContain("numbering: none")
    expect(result).not.toContain("supplement: [Figure]")
  })

  it("preserves the source as a comment when _imageId is missing", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { source: "flowchart LR\n  A --> B", caption: "" } }]).source
    expect(result).not.toContain('image("')
    expect(result).toContain("/* Mermaid diagram source (not rendered in this view): */")
    expect(result).toContain("// flowchart LR")
    expect(result).toContain("//   A --> B")
  })

  it("returns empty when the source is also missing", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { source: "   ", caption: "" } }]).source
    expect(result).not.toContain('image("')
    expect(result).not.toContain("Mermaid diagram source")
  })

  it("wraps the diagram in the requested alignment", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", caption: "", width: "100%", alignment: "center" } }]).source
    expect(result).toContain("#align(center)")
  })

  it("constrains diagrams taller than the content area", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", caption: "", width: "100%", naturalWidth: 100, naturalHeight: 500 } }]).source
    expect(result).toContain("width: 30.9%")
  })

  it("honours an explicit pt width without auto-fitting", () => {
    const result = renderTemplate("T", [{ type: "mermaid", id: "1", data: { _imageId: "d1", caption: "", width: "300pt", naturalWidth: 100, naturalHeight: 500 } }]).source
    expect(result).toContain("width: 300pt")
  })
})

describe("renderDrawingBlock", () => {
  it("renders an svg image with a figure caption", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "Sketch", width: "100%", naturalWidth: 800, naturalHeight: 600 } }]).source
    expect(result).toContain('image("/images/d1.svg"')
    expect(result).toContain("width: 100%")
    expect(result).toContain("Sketch")
    expect(result).toContain("supplement: [Figure]")
  })

  it("omits figure numbering when figureLabels are disabled", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "Sketch", width: "100%" } }], { figureLabels: false }).source
    expect(result).toContain("numbering: none")
    expect(result).not.toContain("supplement: [Figure]")
  })

  it("notes the stroke count as a comment when _imageId is missing", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { strokes: [{}, {}, {}], caption: "" } }]).source
    expect(result).not.toContain('image("')
    expect(result).toContain("/* Drawing block (3 strokes, not rendered in this view): */")
  })

  it("returns empty when _imageId is missing and there are no strokes", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { strokes: [], caption: "" } }]).source
    expect(result).not.toContain('image("')
    expect(result).not.toContain("Drawing block")
  })

  it("wraps the drawing in the requested alignment", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "", width: "100%", alignment: "center" } }]).source
    expect(result).toContain("#align(center)")
  })

  it("constrains drawings taller than the content area", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "", width: "100%", naturalWidth: 100, naturalHeight: 500 } }]).source
    expect(result).toContain("width: 30.9%")
  })

  it("honours an explicit pt width without auto-fitting", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "", width: "300pt", naturalWidth: 100, naturalHeight: 500 } }]).source
    expect(result).toContain("width: 300pt")
  })

  it("applies a label as a cross-reference wrapper", () => {
    const result = renderTemplate("T", [{ type: "drawing", id: "1", data: { _imageId: "d1", caption: "", width: "100%", label: "fig:sketch" } }]).source
    expect(result).toContain("<fig:sketch>")
    expect(result.indexOf("<fig:sketch>")).toBeGreaterThan(result.indexOf("image("))
  })
})

describe("renderTemplate - cross-references", () => {
  it("attaches a section label to its heading even when preceded by a pagebreak", () => {
    const blocks = [
      { id: "pb", type: "pagebreak", data: {} },
      { id: "s1", type: "section", data: { heading: "Intro", content: "Hello", label: "sec:intro" } },
      { id: "r1", type: "ref", data: { target: "sec:intro" } },
    ] as any
    const result = renderTemplate("T", blocks)
    expect(result.source).toContain("#pagebreak()")
    expect(result.source).toContain("= Intro <sec:intro>")
    expect(result.source).toContain("#ref(<sec:intro>)")
    expect(result.source.indexOf("<sec:intro>")).toBeGreaterThan(result.source.indexOf("#pagebreak()"))
  })

  it("wraps a labeled code block in a figure so it is referenceable", () => {
    const result = renderTemplate("T", [{ id: "c1", type: "code", data: { language: "ts", code: "const x = 1", label: "code:x" } }] as any).source
    expect(result).toContain("#figure(\n  ```ts")
    expect(result).toContain("caption: none")
    expect(result).toContain(")\n<code:x>")
  })

  it("wraps a labeled table in a figure so it is referenceable", () => {
    const result = renderTemplate("T", [{ id: "t1", type: "table", data: { caption: "", headers: ["A"], rows: [["1"]], label: "tab:x" } }] as any).source
    expect(result).toContain("#figure(")
    expect(result).toContain("caption: none")
    expect(result).toContain(")\n<tab:x>")
  })

  it("wraps a labeled block equation in a figure so it is referenceable", () => {
    const result = renderTemplate("T", [{ id: "m1", type: "math", data: { equation: "x^2", isBlock: true, caption: "", label: "eq:x" } }] as any).source
    expect(result).toContain("#figure(")
    expect(result).toContain("supplement: [Equation]")
    expect(result).toContain(")\n<eq:x>")
  })

  it("attaches a figure label to the figure element", () => {
    const result = renderTemplate("T", [{ id: "i1", type: "image", data: { _imageId: "img1", caption: "A cat", label: "fig:cat" } }] as any).source
    expect(result).toContain(") <fig:cat>")
  })

  it("wraps a labeled image without caption in a figure so it is referenceable", () => {
    const result = renderTemplate("T", [{ id: "i1", type: "image", data: { _imageId: "img1", caption: "", label: "fig:dog" } }] as any).source
    expect(result).toContain("#figure(")
    expect(result).toContain("caption: none")
    expect(result).toContain(") <fig:dog>")
  })

  it("keeps the label attached to the figure inside the alignment box", () => {
    const result = renderTemplate("T", [{ id: "i1", type: "image", data: { _imageId: "img1", caption: "", label: "fig:dog", alignment: "center" } }] as any).source
    expect(result).toContain("#align(center)")
    expect(result).toContain(") <fig:dog>")
    expect(result).toContain(") <fig:dog>\n]")
  })

  it("drops figure numbering for labeled blocks when figureLabels are disabled", () => {
    const result = renderTemplate("T", [{ id: "i1", type: "image", data: { _imageId: "img1", caption: "", label: "fig:dog" } }], { figureLabels: false } as any).source
    expect(result).toContain("numbering: none")
    expect(result).not.toContain("supplement: [Figure]")
  })

  it("drops the label when the block renders no real content", () => {
    const mermaid = renderTemplate("T", [{ id: "m1", type: "mermaid", data: { source: "graph LR\nA-->B", label: "diag:src" } }] as any).source
    expect(mermaid).not.toContain("<diag:src>")
    const image = renderTemplate("T", [{ id: "i1", type: "image", data: { label: "fig:none" } }] as any).source
    expect(image).not.toContain("<fig:none>")
  })
})

describe("renderTemplate - source map", () => {
  it("returns sourceMap with correct block entries", () => {
    const blocks = [
      { id: "b1", type: "section", data: { heading: "First", content: "Content A" } },
      { id: "b2", type: "section", data: { heading: "Second", content: "Content B" } },
    ] as any
    const result = renderTemplate("T", blocks)
    expect(Array.isArray(result.sourceMap)).toBe(true)
    expect(result.sourceMap).toHaveLength(2)
    expect(result.sourceMap[0].blockId).toBe("b1")
    expect(result.sourceMap[1].blockId).toBe("b2")
    expect(result.sourceMap[0].startLine).toBeLessThan(result.sourceMap[0].endLine)
  })

  it("claimed line ranges contain the actual block content", () => {
    const blocks = [
      { id: "b0", type: "section", data: { heading: "First", content: "Content A" } },
      { id: "b1", type: "image", data: { _imageId: "x", _ext: "png", caption: "", width: "100%" } },
      { id: "b2", type: "code", data: { language: "ts", code: "let y = 1" } },
    ] as any
    const { source, sourceMap } = renderTemplate("T", blocks)
    const lines = source.split("\n")
    const markers: Record<string, string> = {
      b0: "= First",
      b1: 'image("/images/x.png"',
      b2: "let y = 1",
    }
    for (const entry of sourceMap) {
      const slice = lines.slice(entry.startLine - 1, entry.endLine).join("\n")
      expect(slice).toContain(markers[entry.blockId])
    }
  })

  it("does not overlap with the previous block's content", () => {
    const blocks = [
      { id: "b1", type: "section", data: { heading: "First", content: "Content A" } },
      { id: "b2", type: "code", data: { language: "ts", code: "let x = 1" } },
    ] as any
    const { source, sourceMap } = renderTemplate("T", blocks)
    const lines = source.split("\n")
    expect(sourceMap[1].startLine).toBeGreaterThan(sourceMap[0].endLine)
    expect(lines.slice(sourceMap[1].startLine - 1, sourceMap[1].endLine).join("\n")).toContain("let x = 1")
    expect(lines.slice(sourceMap[0].startLine - 1, sourceMap[0].endLine).join("\n")).toContain("Content A")
  })

  it("skips empty block outputs in the map", () => {
    const blocks = [
      { id: "empty", type: "image", data: { caption: "", width: "100%" } },
      { id: "real", type: "section", data: { heading: "H", content: "Body" } },
    ] as any
    const { sourceMap } = renderTemplate("T", blocks)
    expect(sourceMap.map((e) => e.blockId)).toEqual(["real"])
  })

  it("handles duplicate identical block outputs", () => {
    const blocks = [
      { id: "a", type: "hr", data: { variant: "line" } },
      { id: "b", type: "hr", data: { variant: "line" } },
    ] as any
    const { source, sourceMap } = renderTemplate("T", blocks)
    const lines = source.split("\n")
    expect(sourceMap).toHaveLength(2)
    for (const entry of sourceMap) {
      expect(lines[entry.startLine - 1]).toContain("#line(")
    }
  })
})
