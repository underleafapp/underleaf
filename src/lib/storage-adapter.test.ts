import { describe, it, expect, vi } from "vitest"
import {
  parseUnderleafFile,
  fileToBase64,
  exportToUnderleafBlob,
  buildUnderleafDraftData,
  downloadBlob,
} from "./storage-adapter"
import type { Block } from "@/types/block"

if (typeof URL.createObjectURL === "undefined") {
  let counter = 0
  const blobMap = new Map<string, Blob>()
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:mock/${counter++}`
    blobMap.set(url, blob)
    return url
  }
  URL.revokeObjectURL = (url: string) => {
    blobMap.delete(url)
  }
}

function makeBlock(id: string, type: string = "section"): Block {
  return { id, type: type as any, data: { heading: "H", content: "C" } } as unknown as Block
}

function makeImageBlock(id: string): Block {
  return {
    id,
    type: "image",
    data: { file: null, preview: "", caption: "", width: "100%" },
  } as unknown as Block
}

describe("parseUnderleafFile", () => {
  it("parses a valid .underleaf JSON structure", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 3,
      title: "My Document",
      blocks: [
        { id: "1", type: "section", data: { heading: "Intro", content: "Hello" } },
        { id: "2", type: "code", data: { language: "python", code: "print(1)" } },
      ],
      pdfOptions: { pageNumbers: true },
      images: {},
      metadata: { createdAt: 1000, updatedAt: 2000 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
    if ("error" in result) return
    expect(result.title).toBe("My Document")
    expect(result.blocks).toHaveLength(2)
    expect(result.blocks[0].type).toBe("section")
    expect(result.blocks[1].type).toBe("code")
  })

  it("returns error for invalid JSON", () => {
    const result = parseUnderleafFile("{invalid")
    expect(result).toHaveProperty("error")
    expect("error" in result && result.error).toContain("Invalid JSON")
  })

  it("returns error for non-object JSON", () => {
    const result = parseUnderleafFile('"string"')
    expect(result).toHaveProperty("error")
  })

  it("returns error for missing required fields", () => {
    const result = parseUnderleafFile(JSON.stringify({ format: "underleaf" }))
    expect(result).toHaveProperty("error")
  })

  it("migrates version 1 to current version", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 1,
      title: "Legacy",
      blocks: [{ id: "1", type: "section", data: {} }],
      pdfOptions: {},
      images: {},
      metadata: { createdAt: 100, updatedAt: 200 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
  })

  it("migrates version 2 to current version", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 2,
      title: "V2 Document",
      blocks: [{ id: "1", type: "section", data: {} }],
      pdfOptions: {},
      images: {},
      metadata: { createdAt: 100, updatedAt: 200 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
  })

  it("rejects unsupported version", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 99,
      title: "Too new",
      blocks: [],
      pdfOptions: {},
      images: {},
      metadata: { createdAt: 0, updatedAt: 0 },
    })
    const result = parseUnderleafFile(json)
    expect(result).toHaveProperty("error")
    expect("error" in result && result.error).toContain("Unsupported")
  })

  it("handles image blocks without blob data", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 3,
      title: "With Images",
      blocks: [
        { id: "img1", type: "image", data: { caption: "A photo" } },
        { id: "s1", type: "section", data: {} },
      ],
      pdfOptions: {},
      images: {},
      metadata: { createdAt: 0, updatedAt: 0 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
    if ("error" in result) return
    expect(result.blocks[0].type).toBe("image")
  })

  it("does not crash on corrupted base64 in image data", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 3,
      title: "Corrupted Image",
      blocks: [
        { id: "img1", type: "image", data: { caption: "Bad image" } },
      ],
      pdfOptions: {},
      images: { img1: "not-valid-base64!!!\n\t" },
      metadata: { createdAt: 0, updatedAt: 0 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
    if ("error" in result) return
    expect(result.blocks[0].type).toBe("image")
  })

  it("parses template and agentSessionId from file", () => {
    const json = JSON.stringify({
      format: "underleaf",
      version: 3,
      title: "Templated",
      blocks: [],
      pdfOptions: {},
      images: {},
      agentSessionId: "session-xyz",
      metadata: { createdAt: 0, updatedAt: 0, template: "lab-report" },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
    if ("error" in result) return
    expect(result.template).toBe("lab-report")
    expect(result.agentSessionId).toBe("session-xyz")
  })
})

describe("fileToBase64", () => {
  it("converts a text file to base64", async () => {
    const file = new File(["Hello World"], "test.txt", { type: "text/plain" })
    const b64 = await fileToBase64(file)
    expect(b64).toBe("SGVsbG8gV29ybGQ=")
  })

  it("converts an empty file", async () => {
    const file = new File([], "empty.txt", { type: "text/plain" })
    const b64 = await fileToBase64(file)
    expect(b64).toBe("")
  })

  it("converts binary content", async () => {
    const bytes = new Uint8Array([0, 1, 255, 128])
    const file = new File([bytes], "binary.bin", { type: "application/octet-stream" })
    const b64 = await fileToBase64(file)
    expect(b64).toBe("AAH/gA==")
  })
})

describe("exportToUnderleafBlob", () => {
  it("creates a valid JSON blob from blocks", async () => {
    const blocks = [makeBlock("1"), makeBlock("2")]
    const blob = await exportToUnderleafBlob(blocks, "Export Test", {} as any, "blank")
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe("application/json")

    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error("Failed to read blob"))
      reader.readAsText(blob)
    })
    const parsed = JSON.parse(text)
    expect(parsed.title).toBe("Export Test")
    expect(parsed.version).toBe(3)
    expect(parsed.format).toBe("underleaf")
    expect(parsed.blocks).toHaveLength(2)
    expect(parsed.metadata.template).toBe("blank")
  })

  it("exports empty blocks array", async () => {
    const blob = await exportToUnderleafBlob([], "Empty", {} as any)
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error("Failed to read blob"))
      reader.readAsText(blob)
    })
    const parsed = JSON.parse(text)
    expect(parsed.blocks).toEqual([])
  })

  it("exports image blocks (without file data)", async () => {
    const img = makeImageBlock("img1")
    const blob = await exportToUnderleafBlob([img], "Img Export", {} as any)
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error("Failed to read blob"))
      reader.readAsText(blob)
    })
    const parsed = JSON.parse(text)
    expect(parsed.blocks).toHaveLength(1)
    expect(parsed.blocks[0].type).toBe("image")
    // _hasImage is omitted when no file is present
    expect(parsed.blocks[0]._hasImage).toBeUndefined()
  })
})

describe("buildUnderleafDraftData", () => {
  it("builds valid draft data structure", async () => {
    const blocks = [makeBlock("1")]
    const data = await buildUnderleafDraftData(blocks, "Test", {} as any, "blank")
    expect(data.format).toBe("underleaf")
    expect(data.version).toBe(3)
    expect(data.title).toBe("Test")
    expect(data.images).toEqual({})
    expect(data.metadata.template).toBe("blank")
    expect(data.metadata.createdAt).toBeGreaterThan(0)
    expect(data.metadata.updatedAt).toBeGreaterThan(0)
  })
})

describe("downloadBlob", () => {
  it("creates and removes an anchor element", () => {
    const blob = new Blob(["test"], { type: "text/plain" })
    const appendChild = vi.spyOn(document.body, "appendChild")
    const removeChild = vi.spyOn(document.body, "removeChild")

    downloadBlob(blob, "test.txt")

    expect(appendChild).toHaveBeenCalledOnce()
    expect(removeChild).toHaveBeenCalledOnce()

    appendChild.mockRestore()
    removeChild.mockRestore()
  })
})

describe("parseUnderleafFile edge cases", () => {
  it("handles missing metadata gracefully", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [], pdfOptions: {}, images: {},
    })
    const result = parseUnderleafFile(json)
    expect(result).toHaveProperty("error")
  })

  it("handles null metadata fields", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [], pdfOptions: {},
      images: {}, metadata: { createdAt: null, updatedAt: null },
    })
    const result = parseUnderleafFile(json)
    expect(result).toHaveProperty("error")
  })

  it("handles extra unknown fields without error", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [{ id: "1", type: "section", data: { heading: "H", content: "C" } }],
      pdfOptions: { pageNumbers: true },
      images: {},
      metadata: { createdAt: 100, updatedAt: 200, extraField: "ignored" },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
  })

  it("handles empty blocks array", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [], pdfOptions: {},
      images: {}, metadata: { createdAt: 100, updatedAt: 200 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
    if (!("error" in result)) {
      expect(result.blocks).toEqual([])
    }
  })

  it("handles empty images object", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [], pdfOptions: {},
      images: {}, metadata: { createdAt: 100, updatedAt: 200 },
    })
    const result = parseUnderleafFile(json)
    expect(result).not.toHaveProperty("error")
  })

  it("handles missing pdfOptions", () => {
    const json = JSON.stringify({
      format: "underleaf", version: 3, title: "T",
      blocks: [], images: {},
      metadata: { createdAt: 100, updatedAt: 200 },
    })
    const result = parseUnderleafFile(json)
    expect(result).toHaveProperty("error")
  })
})

describe("buildUnderleafDraftData with images", () => {
  it("builds draft data with image blob", async () => {
    const file = new File(["fake-png"], "photo.png", { type: "image/png" })
    const imgBlock = {
      id: "img1", type: "image",
      data: { file, preview: "", caption: "A photo", width: "100%" },
    } as unknown as Block
    const data = await buildUnderleafDraftData([imgBlock], "Img Test", {} as any)
    expect(data.images).toHaveProperty("img1")
    expect(data.images.img1).toBeTruthy()
    expect(typeof data.images.img1).toBe("string")
  })

  it("builds draft data with text blocks only", async () => {
    const blocks = [
      makeBlock("1", "section"),
      makeBlock("2", "code"),
    ]
    const data = await buildUnderleafDraftData(blocks, "Text Only", {} as any)
    expect(data.blocks).toHaveLength(2)
    expect(Object.keys(data.images)).toHaveLength(0)
  })

  it("uses title for filename in export", async () => {
    const data = await buildUnderleafDraftData([], "Report 2024", {} as any)
    expect(data.title).toBe("Report 2024")
  })
})

async function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error("Failed to read blob"))
    reader.readAsText(blob)
  })
}

describe("exportToUnderleafBlob edge cases", () => {
  it("exports with special characters in title", async () => {
    const blob = await exportToUnderleafBlob([], "My <Doc> & \"File\"", {} as any)
    const text = await readBlobText(blob)
    const parsed = JSON.parse(text)
    expect(parsed.title).toBe('My <Doc> & "File"')
  })

  it("exports with many blocks", async () => {
    const blocks = Array.from({ length: 100 }, (_, i) => makeBlock(`b${i}`))
    const blob = await exportToUnderleafBlob(blocks, "Large", {} as any)
    const text = await readBlobText(blob)
    const parsed = JSON.parse(text)
    expect(parsed.blocks).toHaveLength(100)
  })
})
