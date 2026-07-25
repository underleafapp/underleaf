import { describe, it, expect, vi, beforeAll } from "vitest"
import { blocksToDocxBlob } from "./export-docx"

// jsdom does not implement File.prototype.arrayBuffer
beforeAll(() => {
  File.prototype.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
})

describe("blocksToDocxBlob", () => {
  it("produces a Blob for empty blocks", async () => {
    const blob = await blocksToDocxBlob("Test", [], [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(0)
  })

  it("produces a Blob for section blocks", async () => {
    const blocks = [
      { id: "1", type: "section", data: { heading: "Hello", content: "World" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles blocks with images (will be skipped)", async () => {
    const blocks = [
      { id: "1", type: "image", data: { _imageId: "img1", _ext: "png", caption: "Pic", width: "100%" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [{ id: "img1", file: new File(["data"], "test.png") }] as any, {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles code blocks", async () => {
    const blocks = [
      { id: "1", type: "code", data: { language: "ts", code: "const x = 1", caption: "" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles table blocks", async () => {
    const blocks = [
      { id: "1", type: "table", data: { caption: "T", headers: ["A", "B"], rows: [["1", "2"]], showHeader: true } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles problem blocks", async () => {
    const blocks = [
      { id: "1", type: "problem", data: { number: 1, question: "Q?", solution: "A." } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles multiple block types together", async () => {
    const blocks = [
      { id: "1", type: "section", data: { heading: "Intro", content: "Text" } },
      { id: "2", type: "code", data: { language: "py", code: "print(1)", caption: "" } },
      { id: "3", type: "hr", data: {} },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for contact block with all fields", async () => {
    const blocks = [
      { id: "1", type: "contact", data: { name: "John Doe", title: "Engineer", email: "john@test.com", phone: "555-0100", location: "SF", links: [{ label: "GitHub", url: "https://github.com/john" }] } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for contact block with empty data", async () => {
    const blocks = [{ id: "1", type: "contact", data: {} }] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for contact block with stacked layout", async () => {
    const blocks = [{ id: "1", type: "contact", data: { name: "Jane", title: "Designer", layout: "stacked" } }] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for experience block with all fields", async () => {
    const blocks = [
      { id: "1", type: "experience", data: { company: "Acme", role: "Dev", location: "Remote", startDate: "2020", endDate: "2023", description: "Did **work**", bullets: ["Built X", "Shipped Y"], technologies: ["React", "Go"] } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for experience block with empty company/role", async () => {
    const blocks = [{ id: "1", type: "experience", data: { description: "text" } }] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for education block with all fields", async () => {
    const blocks = [
      { id: "1", type: "education", data: { school: "MIT", degree: "BS", field: "CS", startDate: "2016", endDate: "2020", gpa: "3.8", honors: "Dean's List", relevantCoursework: "Algorithms, OS" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for education block with empty school", async () => {
    const blocks = [{ id: "1", type: "education", data: {} }] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for project block with all fields", async () => {
    const blocks = [
      { id: "1", type: "project", data: { name: "MyApp", role: "Lead", url: "https://myapp.com", description: "Cool **app**", bullets: ["Feature A", "Feature B"], technologies: ["React", "Node"], startDate: "2021", endDate: "2022" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for project block with empty name", async () => {
    const blocks = [{ id: "1", type: "project", data: {} }] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for definition block with markdown", async () => {
    const blocks = [
      { id: "1", type: "definition", data: { term: "API", definition: "**Application** Programming Interface" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for cover block with accent color", async () => {
    const blocks = [
      { id: "1", type: "cover", data: { title: "My Report", author: "Me", variant: "centered" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], { accentColor: "e11d48" } as any)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("produces a Blob for cover block with all variants", async () => {
    for (const variant of ["centered", "minimal", "academic"] as const) {
      const blocks = [
        { id: "1", type: "cover", data: { title: "Report", author: "A", subject: "S", college: "C", registrationNumber: "123", date: "2024", lines: [{ label: "Course", value: "CS101" }], variant } },
      ] as any
      const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
      expect(blob).toBeInstanceOf(Blob)
    }
  })

  it("renders all resume blocks together", async () => {
    const blocks = [
      { id: "1", type: "contact", data: { name: "John", email: "j@t.com" } },
      { id: "2", type: "experience", data: { company: "Co", role: "Dev" } },
      { id: "3", type: "education", data: { school: "U" } },
      { id: "4", type: "project", data: { name: "P" } },
    ] as any
    const blob = await blocksToDocxBlob("Test", blocks, [], {} as any)
    expect(blob).toBeInstanceOf(Blob)
  })
})
