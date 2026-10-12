import { describe, expect, it } from "vitest"
import { buildImportCandidate } from "./candidate"

const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"))

describe("canonical import candidate conversion", () => {
  it("preserves code language and line boundaries as a native code block", () => {
    const result = buildImportCandidate("code", "example.ts", new TextEncoder().encode("const n = 1\r\n\n"))
    expect(result.candidate.title).toBe("example")
    expect(result.candidate.content[0]).toMatchObject({
      type: "code_block",
      lang: "typescript",
      children: [
        { type: "code_line", children: [{ text: "const n = 1" }] },
        { type: "code_line", children: [{ text: "" }] },
        { type: "code_line", children: [{ text: "" }] },
      ],
    })
  })

  it("imports plain text without a Markdown round trip", () => {
    const result = buildImportCandidate("text", "notes.txt", new TextEncoder().encode("# literal text\nsecond line"))
    expect(result.candidate.content).toEqual([
      { id: expect.any(String), type: "p", children: [{ text: "# literal text\nsecond line" }] },
    ])
  })

  it("turns embedded HTML image bytes into a stable node and byte asset", () => {
    const imageUrl = `data:image/png;base64,${Buffer.from(png).toString("base64")}`
    const result = buildImportCandidate("html", "report.html", new Uint8Array(), {
      title: "Report",
      items: [],
      content: [{ type: "img", id: "html-image", url: imageUrl, children: [{ text: "" }] }],
      diagnostics: [],
      pageCount: 1,
    })
    expect(result.candidate.content[0]).toMatchObject({
      type: "img",
      id: "html-image",
      url: expect.stringMatching(/^underleaf-asset:\/\/import-/),
    })
    expect(result.assets).toHaveLength(1)
    expect(result.assets[0]).toMatchObject({ nodeId: "html-image", mimeType: "image/png", bytes: png })
  })

  it("commits decoded image worker bytes through the same native mapper", () => {
    const result = buildImportCandidate("image", "diagram.png", png, {
      title: "Diagram",
      items: [{
        item: { kind: "image", page: 1, confidence: "high", x: 0, y: 0, width: 1, height: 1, caption: "diagram" },
        image: { fileName: "diagram.png", mimeType: "image/png", bytes: png, width: 1, height: 1 },
      }],
      diagnostics: [],
      pageCount: 1,
    })
    expect(result.candidate.content[0]).toMatchObject({ type: "img", url: expect.stringMatching(/^underleaf-asset:\/\/import-/) })
    expect(result.assets[0]).toMatchObject({ mimeType: "image/png", width: 1, height: 1, bytes: png })
  })
})
