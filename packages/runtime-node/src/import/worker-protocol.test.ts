import { describe, expect, it } from "vitest"
import { IMPORT_WORKER_RESULT_SCHEMA } from "./worker-protocol"

describe("import worker protocol", () => {
  it("validates parser output while retaining stable source metadata", () => {
    const result = IMPORT_WORKER_RESULT_SCHEMA.parse({
      title: "Imported report",
      pageCount: 2,
      diagnostics: [],
      items: [{
        item: { id: "item-1", kind: "paragraph", page: 2, confidence: "high", source: "docx", y: 12, text: "A paragraph" },
      }],
    })

    expect(result.items[0]?.item).toMatchObject({
      id: "item-1",
      kind: "paragraph",
      page: 2,
      source: "docx",
      y: 12,
      text: "A paragraph",
    })
  })

  it("rejects malformed image payloads and bytes attached to non-image items", () => {
    const invalidImage = IMPORT_WORKER_RESULT_SCHEMA.safeParse({
      title: "Images",
      pageCount: 1,
      diagnostics: [],
      items: [{
        item: { kind: "image", page: 1, confidence: "high", x: 0, y: 0, width: 10, height: 10 },
        image: { fileName: "image.svg", mimeType: "text/html", bytes: new Uint8Array([1]) },
      }],
    })
    expect(invalidImage.success).toBe(false)

    const mismatched = IMPORT_WORKER_RESULT_SCHEMA.safeParse({
      title: "Text",
      pageCount: 1,
      diagnostics: [],
      items: [{
        item: { kind: "paragraph", page: 1, confidence: "high", text: "No image node" },
        image: { fileName: "image.png", mimeType: "image/png", bytes: new Uint8Array([1]) },
      }],
    })
    expect(mismatched.success).toBe(false)
  })
})
