import { describe, it, expect, vi, beforeAll } from "vitest"
import { blocksToDocxBlob } from "./export-docx"

beforeAll(() => {
  File.prototype.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(42))
})

describe("blocksToDocxBlob", () => {
  it("produces a valid Blob for empty blocks", async () => {
    const blob = await blocksToDocxBlob("Test", [], [], {})
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(44)
  })

  it("blob size scales with content complexity", async () => {
    const small = await blocksToDocxBlob("T", [
      { id: "1", type: "section", data: { heading: "Hi", content: "short" } },
    ], [], {})
    const large = await blocksToDocxBlob("T", [
      { id: "1", type: "section", data: { heading: "Longer Heading Here", content: "a".repeat(2000) } },
    ], [], {})
    expect(large.size).toBeGreaterThan(small.size)
  })

  it("renders all core block types without error", async () => {
    const blocks = [
      { id: "1", type: "cover", data: { title: "Doc", author: "Me", variant: "centered" } },
      { id: "2", type: "section", data: { heading: "Section", content: "Content" } },
      { id: "3", type: "code", data: { language: "ts", code: "let x = 1", variant: "default" } },
      { id: "4", type: "table", data: { headers: ["A"], rows: [["1"]], showHeader: true } },
      { id: "5", type: "problem", data: { number: 1, question: "Q?", solution: "A." } },
      { id: "6", type: "hr", data: { variant: "line" } },
      { id: "7", type: "math", data: { equation: "x^2", isBlock: true, caption: "" } },
      { id: "8", type: "callout", data: { content: "Note text", variant: "info" } },
      { id: "9", type: "blockquote", data: { quote: "Quote", citation: "Source" } },
      { id: "10", type: "definition", data: { term: "API", definition: "Application Interface" } },
      { id: "11", type: "list", data: { ordered: false, items: ["A", "B"] } },
      { id: "12", type: "toc", data: { title: "Contents" } },
      { id: "13", type: "appendix", data: { title: "Extra", content: "More" } },
      { id: "14", type: "barchart", data: { title: "Chart" } },
      { id: "15", type: "footnote", data: { content: "A note" } },
      { id: "16", type: "pagebreak", data: {} },
    ] as any[]
    const blob = await blocksToDocxBlob("Doc", blocks, [], {})
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(2000)
  })

  it("renders all cover variants with different sizes", async () => {
    const sizes: number[] = []
    for (const variant of ["centered", "minimal", "academic"] as const) {
      const blob = await blocksToDocxBlob("Doc", [], [], {
        accentColor: "e11d48",
        coverPage: { enabled: true, title: "Report", author: "A", subject: "S", college: "C", registrationNumber: "123", date: "2024", lines: [{ label: "Course", value: "CS101" }], variant },
      })
      expect(blob).toBeInstanceOf(Blob)
      sizes.push(blob.size)
    }
    expect(new Set(sizes).size).toBeGreaterThan(1)
  })

  it("omits the cover page when disabled or absent", async () => {
    const withCover = await blocksToDocxBlob("Doc", [], [], {
      coverPage: { enabled: true, title: "Report", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    })
    const withoutCover = await blocksToDocxBlob("Doc", [], [], {})
    expect(withoutCover.size).toBeLessThan(withCover.size)
  })

  it("renders all HR variants", async () => {
    for (const variant of ["line", "dashed", "dotted", "thick", "spacer"] as const) {
      const blob = await blocksToDocxBlob("T", [
        { id: "1", type: "hr", data: { variant } },
      ] as any[], [], {})
      expect(blob).toBeInstanceOf(Blob)
      expect(blob.size).toBeGreaterThan(0)
    }
  })

  it("renders code variants (default, terminal, minimal)", async () => {
    for (const variant of ["default", "terminal", "minimal"] as const) {
      const blob = await blocksToDocxBlob("T", [
        { id: "1", type: "code", data: { language: "py", code: "print(1)", variant } },
      ] as any[], [], {})
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("renders table with and without header", async () => {
    const withHeader = await blocksToDocxBlob("T", [
      { id: "1", type: "table", data: { headers: ["A", "B"], rows: [["1", "2"], ["3", "4"]], showHeader: true } },
    ] as any[], [], {})
    const withoutHeader = await blocksToDocxBlob("T", [
      { id: "1", type: "table", data: { headers: ["A", "B"], rows: [["1", "2"], ["3", "4"]], showHeader: false } },
    ] as any[], [], {})
    expect(withHeader).toBeInstanceOf(Blob)
    expect(withoutHeader).toBeInstanceOf(Blob)
    expect(withHeader.size).not.toBe(withoutHeader.size)
  })

  it("renders problem variants (standard, compact, boxed)", async () => {
    for (const variant of ["standard", "compact", "boxed"] as const) {
      const blob = await blocksToDocxBlob("T", [
        { id: "1", type: "problem", data: { number: 1, question: "Q?", solution: "A.", variant } },
      ] as any[], [], {})
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("renders callout variants (info, warning, tip, danger, note)", async () => {
    for (const variant of ["info", "warning", "tip", "danger", "note"] as const) {
      const blob = await blocksToDocxBlob("T", [
        { id: "1", type: "callout", data: { content: `${variant} callout body`, variant } },
      ] as any[], [], {})
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("renders image block with placeholder data", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "image", data: { _imageId: "img1", _ext: "png", caption: "Pic", width: "100%", alignment: "center" } },
    ] as any[], [{ id: "img1", file: new File(["data"], "test.png") }], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders image block without _imageId as no-op", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "image", data: { caption: "No image", width: "100%" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders mermaid block through the image pipeline", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "mermaid", data: { _imageId: "m1", _ext: "png", caption: "Diagram", width: "100%", alignment: "center", naturalWidth: 100, naturalHeight: 50 } },
    ] as any[], [{ id: "m1", file: new File(["data"], "diagram.png") }], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders mermaid block without an image as no-op", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "mermaid", data: { source: "flowchart LR", caption: "" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders drawing block through the image pipeline", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "drawing", data: { _imageId: "d1", _ext: "png", caption: "Sketch", width: "100%", alignment: "center", naturalWidth: 800, naturalHeight: 600 } },
    ] as any[], [{ id: "d1", file: new File(["data"], "drawing.png") }], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders drawing block without an image as no-op", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "drawing", data: { strokes: [], caption: "" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles empty data for all resume block types", async () => {
    const blocks = [
      { id: "1", type: "contact", data: {} },
      { id: "2", type: "experience", data: {} },
      { id: "3", type: "education", data: {} },
      { id: "4", type: "project", data: {} },
      { id: "5", type: "definition", data: {} },
      { id: "6", type: "list", data: {} },
    ] as any[]
    const blob = await blocksToDocxBlob("Resume", blocks, [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders section with decorative variant", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "section", data: { heading: "Decorative Section", content: "Body text", level: 2, variant: "decorative" } },
    ] as any[], [], { accentColor: "ff0000" })
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders decorative section with per-block accent color overriding global", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "section", data: { heading: "Decorative Section", content: "Body text", level: 2, variant: "decorative", accentColor: "00ff00" } },
    ] as any[], [], { accentColor: "ff0000" })
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders table with minimal variant", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "table", data: { headers: ["H1"], rows: [["c1"]], variant: "minimal" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles contact stacked layout", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "contact", data: { name: "Jane", title: "Designer", email: "j@t.com", phone: "555", location: "SF", layout: "stacked" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles contact with links", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "contact", data: { name: "Jane", links: [{ label: "GitHub", url: "https://github.com/j" }] } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles experience with location and bullets", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "experience", data: { company: "Acme", role: "Dev", location: "Remote", startDate: "2020", endDate: "2023", bullets: ["Built X", "Shipped Y"], technologies: ["React", "Go"] } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles project with URL", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "project", data: { name: "MyApp", url: "https://myapp.com", description: "Cool app", technologies: ["React"] } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("enables/disables page numbers and header", async () => {
    const withPageNums = await blocksToDocxBlob("T", [{ id: "1", type: "section", data: { heading: "H", content: "C" } }] as any[], [], { pageNumbers: true, header: true })
    const withoutPageNums = await blocksToDocxBlob("T", [{ id: "1", type: "section", data: { heading: "H", content: "C" } }] as any[], [], { pageNumbers: false, header: false })
    expect(withPageNums).toBeInstanceOf(Blob)
    expect(withoutPageNums).toBeInstanceOf(Blob)
    expect(withPageNums.size).not.toBe(withoutPageNums.size)
  })

  it("renders paper sizes", async () => {
    for (const size of ["us-letter", "a4", "legal", "a3", "a5", "b5"] as const) {
      const blob = await blocksToDocxBlob("T", [], [], { paperSize: size })
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("handles margin settings", async () => {
    for (const margin of ["compact", "normal", "wide"] as const) {
      const blob = await blocksToDocxBlob("T", [{ id: "1", type: "section", data: { heading: "H", content: "C" } }] as any[], [], { margin })
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("renders shape and ref blocks as empty", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "shape", data: {} },
      { id: "2", type: "ref", data: {} },
      { id: "3", type: "bibliography", data: {} },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles table with caption (label enabled/disabled)", async () => {
    const withLabel = await blocksToDocxBlob("T", [
      { id: "1", type: "table", data: { headers: ["A"], rows: [["1"]], caption: "My Table" } },
    ] as any[], [], { tableLabels: true, tableLabelPrefix: "Table" })
    const withoutLabel = await blocksToDocxBlob("T", [
      { id: "1", type: "table", data: { headers: ["A"], rows: [["1"]], caption: "My Table" } },
    ] as any[], [], { tableLabels: false })
    expect(withLabel).toBeInstanceOf(Blob)
    expect(withoutLabel).toBeInstanceOf(Blob)
  })

  it("renders rich markdown formatting inside a section", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "section", data: {
          heading: "Formats",
          content: [
            "# Big heading",
            "",
            "**bold**, *italic*, `inline code`, [a link](https://example.com), ~~struck~~",
            "",
            "- unordered one",
            "- unordered two",
            "",
            "1. ordered one",
            "2. ordered two",
            "",
            "> a blockquote line",
            "",
            "---",
            "",
            "```",
            "const x = 1",
            "```",
          ].join("\n"),
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders callout blocks with headings and lists inside", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "callout", data: {
          variant: "warning",
          content: "# Heads up\n\n**Important:** back up your work.\n\n- item one\n- item two",
        },
      },
      { id: "2", type: "callout", data: { variant: "unknown-variant", content: "" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders blockquote blocks with a citation", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "blockquote", data: {
          quote: "To be or not to be.\n\nA second paragraph with *emphasis*.",
          citation: "Hamlet",
        },
      },
      { id: "2", type: "blockquote", data: { quote: "" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders definition blocks", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "definition", data: { term: "Typst", definition: "A typesetting language." } },
      { id: "2", type: "definition", data: {} },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders experience with a markdown description and current role", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "experience", data: {
          company: "Acme",
          role: "Lead",
          isCurrent: true,
          startDate: "2021",
          description: "Owned the **platform** and mentored juniors.",
        },
      },
      { id: "2", type: "experience", data: {} },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders education with degree, GPA, honors, and coursework", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "education", data: {
          school: "State University",
          degree: "BSc",
          field: "Computer Science",
          startDate: "2015",
          endDate: "2019",
          gpa: "3.9",
          honors: "Summa Cum Laude",
          relevantCoursework: ["Algorithms", "Databases"],
        },
      },
      { id: "2", type: "education", data: { school: "" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders contact with title, phone, location, and links", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "contact", data: {
          name: "Jane",
          title: "Engineer",
          email: "jane@example.com",
          phone: "+1-555-0100",
          location: "NYC",
          links: [{ url: "https://github.com/jane" }],
          layout: "horizontal",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders ordered list, footnote, and appendix blocks", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "list", data: { ordered: true, items: ["first", "second"] } },
      { id: "2", type: "list", data: { ordered: false, items: ["a", "b"] } },
      { id: "3", type: "footnote", data: { content: "A side note." } },
      { id: "4", type: "appendix", data: { heading: "Extra", content: "Details." } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders a table of contents block", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "toc", data: { title: "Contents" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders bar chart blocks with title and caption", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "barchart", data: { title: "Sales", caption: "Quarterly" } },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders project with dates, bullets, and links", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "project", data: {
          name: "MyApp",
          startDate: "2022",
          endDate: "2023",
          description: "Built with **care**.",
          bullets: ["Feature A"],
          links: [{ label: "Repo", url: "https://github.com/x" }],
          technologies: ["React", "Go"],
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders image blocks with figure labels enabled", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "image", data: { _imageId: "img1", caption: "A diagram", width: "100%" } },
    ] as any[], [{ id: "img1", file: new File([new Uint8Array([137, 80, 78, 71])], "d.png", { type: "image/png" }) }], { figureLabels: true, figureLabelPrefix: "Figure" })
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders math blocks inline and block, with labels on and off", async () => {
    const withLabel = await blocksToDocxBlob("T", [
      { id: "1", type: "math", data: { equation: "E = mc^2", caption: "Energy", isBlock: true } },
      { id: "2", type: "math", data: { equation: "a + b", isBlock: false } },
      { id: "3", type: "math", data: { equation: "  ", isBlock: true } },
    ] as any[], [], { mathLabels: true, mathLabelPrefix: "Equation" })
    const withoutLabel = await blocksToDocxBlob("T", [
      { id: "1", type: "math", data: { equation: "E = mc^2", caption: "Energy", isBlock: true } },
    ] as any[], [], { mathLabels: false })
    expect(withLabel).toBeInstanceOf(Blob)
    expect(withoutLabel).toBeInstanceOf(Blob)
  })

  it("applies custom margins", async () => {
    const blob = await blocksToDocxBlob("T", [{ id: "1", type: "section", data: { heading: "H", content: "C" } }] as any[], [], {
      customMargins: { top: "2cm", bottom: "1cm" },
    })
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders formatted links inside bold, italic, and strikethrough", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "section", data: {
          heading: "H",
          content: "**[bold link](https://a.com)** *[italic link](https://b.com)* ~~[struck link](https://c.com)~~",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders markdown images and hard line breaks inline", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "section", data: {
          heading: "H",
          content: "Before the image ![alt text](https://example.com/pic.png) and after.\n\nLine one  \nline two.",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders image width in points and as a number, and figure labels off", async () => {
    const blob = await blocksToDocxBlob("T", [
      { id: "1", type: "image", data: { _imageId: "pt", caption: "In points", width: "300pt" } },
      { id: "2", type: "image", data: { _imageId: "num", width: 200 } },
      { id: "3", type: "image", data: { _imageId: "nofig", caption: "Plain", width: "50%" } },
    ] as any[], [
      { id: "pt", file: new File([new Uint8Array([137, 80, 78, 71])], "pt.png", { type: "image/png" }) },
      { id: "num", file: new File([new Uint8Array([137, 80, 78, 71])], "num.png", { type: "image/png" }) },
      { id: "nofig", file: new File([new Uint8Array([137, 80, 78, 71])], "nofig.png", { type: "image/png" }) },
    ], { figureLabels: false })
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders a blockquote containing a heading and list", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "blockquote", data: {
          quote: "# Deep quote\n\n- item one\n- item two",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders a stacked contact layout with links", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "contact", data: {
          name: "Jane",
          title: "Designer",
          email: "j@t.com",
          layout: "stacked",
          links: [{ label: "Portfolio", url: "https://jane.dev" }],
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("renders a project with a role", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "project", data: {
          name: "MyApp",
          role: "Creator",
          url: "https://myapp.com",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("tolerates raw HTML inside section markdown", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "section", data: {
          heading: "H",
          content: "Before.\n\n<div>raw html block</div>\n\nAfter.",
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles heading-style bullets in experience via inline markdown", async () => {
    const blob = await blocksToDocxBlob("T", [
      {
        id: "1", type: "experience", data: {
          company: "Acme",
          role: "Dev",
          bullets: ["## A heading-style bullet", "plain bullet"],
        },
      },
    ] as any[], [], {})
    expect(blob).toBeInstanceOf(Blob)
  })
})
