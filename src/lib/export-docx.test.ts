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
      const blob = await blocksToDocxBlob("Doc", [
        { id: "1", type: "cover", data: { title: "Report", author: "A", subject: "S", college: "C", registrationNumber: "123", date: "2024", lines: [{ label: "Course", value: "CS101" }], variant } },
      ] as any[], [], { accentColor: "e11d48" })
      expect(blob).toBeInstanceOf(Blob)
      sizes.push(blob.size)
    }
    expect(new Set(sizes).size).toBeGreaterThan(1)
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
})
