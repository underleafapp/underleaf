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
})
