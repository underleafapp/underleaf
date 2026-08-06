import { describe, it, expect, vi, beforeEach } from "vitest"
import { getStorage, setCurrentFilePath, getCurrentFilePath } from "./storage-adapter"
import type { Block } from "@/types/block"

const { invokeMock } = vi.hoisted(() => {
  const fn = vi.fn()
  return { invokeMock: fn }
})

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => invokeMock(cmd, args),
  on: vi.fn(),
  openExternal: vi.fn(),
}))

function makeBlock(id: string): Block {
  return { id, type: "section", data: { heading: "H", content: "C" } } as unknown as Block
}

function snapshot(id: string, parent: string | undefined, timestamp: number) {
  return { id, draftId: "doc.underleaf", timestamp, title: "V", blockCount: 0, type: "auto_save", parentSnapshotId: parent, data: { blocks: [], title: "V", selectedId: null, pdfOptions: {} } }
}

describe("desktop storage backend", () => {
  beforeEach(() => {
    invokeMock.mockReset()
    setCurrentFilePath(null)
  })

  it("getStorage returns the desktop backend in desktop env", () => {
    const storage = getStorage()
    expect(storage.save).toBeDefined()
    expect(storage.load).toBeDefined()
    expect(storage.list).toBeDefined()
    expect(storage.delete).toBeDefined()
    expect(storage.saveVersionSnapshot).toBeDefined()
    expect(storage.getSnapshotChain).toBeDefined()
  })

  it("save writes a sanitized path and caches it as the current file", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      return undefined
    })
    const storage = getStorage()

    await storage.save("ignored-id", "My Doc! 2", { pageNumbers: true } as any, [makeBlock("1")], null)

    expect(invokeMock).toHaveBeenCalledWith("get_documents_dir", undefined)
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", expect.objectContaining({ path: "/documents/My_Doc__2.underleaf" }))
    expect(getCurrentFilePath()).toBe("/documents/My_Doc__2.underleaf")

    invokeMock.mockClear()
    await storage.save("ignored-id", "Renamed", { pageNumbers: true } as any, [makeBlock("1")], null)
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", expect.objectContaining({ path: "/documents/My_Doc__2.underleaf" }))
    expect(invokeMock).not.toHaveBeenCalledWith("get_documents_dir", undefined)
  })

  it("load reads the file and returns the parsed draft", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify({
          format: "underleaf",
          version: 3,
          title: "Disk Doc",
          blocks: [{ id: "b1", type: "section", data: { heading: "H", content: "C" } }],
          pdfOptions: { pageNumbers: true },
          images: {},
          metadata: { createdAt: 100, updatedAt: 200 },
        })
      }
      return undefined
    })
    const storage = getStorage()
    const draft = await storage.load("/path/to/file.underleaf")

    expect(draft).not.toBeNull()
    expect(draft?.title).toBe("Disk Doc")
    expect(draft?.blocks).toHaveLength(1)
    expect(draft?.id).toBe("/path/to/file.underleaf")
  })

  it("load returns null on a corrupt file instead of throwing", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return "{not valid json"
      return undefined
    })
    const storage = getStorage()
    await expect(storage.load("/path/to/broken.underleaf")).resolves.toBeNull()
  })

  it("load returns null when the file read fails", async () => {
    invokeMock.mockRejectedValue(new Error("read denied"))
    const storage = getStorage()
    await expect(storage.load("/path/to/denied.underleaf")).resolves.toBeNull()
  })

  it("saveVersionSnapshot prunes to MAX_VERSIONS_PER_DRAFT", async () => {
    const existing = Array.from({ length: 100 }, (_, i) => snapshot(`s${i}`, i > 0 ? `s${i - 1}` : undefined, i + 1))
    let written: string | null = null
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "read_underleaf_file") return JSON.stringify(existing)
      if (cmd === "write_underleaf_file") { written = args?.data as string; return undefined }
      return undefined
    })
    const storage = getStorage()
    await storage.saveVersionSnapshot("doc.underleaf", "Title", [makeBlock("1")], null, {} as any, [])

    expect(written).not.toBeNull()
    const parsed = JSON.parse(written!) as { id: string }[]
    expect(parsed).toHaveLength(100)
    expect(parsed[0].id).toBeTruthy()
    expect(parsed.map((s) => s.id)).not.toContain("s0")
  })

  it("getSnapshotChain terminates on cyclic parent links", async () => {
    const cyclic = [
      snapshot("s1", undefined, 100),
      snapshot("s2", "s1", 200),
      snapshot("s3", "s2", 300),
      snapshot("s1", "s3", 400),
    ]
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return JSON.stringify(cyclic)
      return undefined
    })
    const storage = getStorage()
    const chain = await storage.getSnapshotChain("doc.underleaf")

    expect(chain.map((s) => s.id)).toEqual(["s1", "s2", "s3"])
  })

  it("getSnapshotChain returns an empty chain when a cycle has no root", async () => {
    const cycleWithoutRoot = [
      snapshot("a", "c", 100),
      snapshot("b", "a", 200),
      snapshot("c", "b", 300),
    ]
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return JSON.stringify(cycleWithoutRoot)
      return undefined
    })
    const storage = getStorage()
    const chain = await storage.getSnapshotChain("doc.underleaf")
    expect(chain).toEqual([])
  })
})
