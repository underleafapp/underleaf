import { describe, it, expect, vi, beforeEach } from "vitest"
import { getStorage, setCurrentFilePath, getCurrentFilePath, desktopOpenFile, desktopSaveAs, openInBrowser } from "./storage-adapter"
import type { Block } from "@/types/block"

const { invokeMock, openExternalMock } = vi.hoisted(() => {
  const fn = vi.fn()
  return { invokeMock: fn, openExternalMock: vi.fn() }
})

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => invokeMock(cmd, args),
  on: vi.fn(),
  openExternal: openExternalMock,
}))

function makeBlock(id: string): Block {
  return { id, type: "section", data: { heading: "H", content: "C" } } as unknown as Block
}

function snapshot(id: string, parent: string | undefined, timestamp: number) {
  return { id, draftId: "doc.underleaf", timestamp, title: "V", blockCount: 0, type: "auto_save", parentSnapshotId: parent, data: { blocks: [], title: "V", selectedId: null, pdfOptions: {} } }
}

function snapshotForDraft(id: string, draftId: string, timestamp: number) {
  return { ...snapshot(id, undefined, timestamp), draftId }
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

  it("list reads every .underleaf file and sorts by updatedAt desc", async () => {
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/old.underleaf", "/documents/new.underleaf"]
      if (cmd === "read_underleaf_file") {
        if (String(args?.path).includes("old")) {
          return JSON.stringify({ title: "Old", metadata: { updatedAt: 100 }, blocks: [{ id: "a" }] })
        }
        return JSON.stringify({ title: "New", metadata: { updatedAt: 200 }, blocks: [{ id: "b" }, { id: "c" }] })
      }
      return undefined
    })
    const storage = getStorage()
    const metas = await storage.list()
    expect(metas).toEqual([
      { id: "/documents/new.underleaf", title: "New", updatedAt: 200, blockCount: 2 },
      { id: "/documents/old.underleaf", title: "Old", updatedAt: 100, blockCount: 1 },
    ])
  })

  it("list skips corrupt files and returns [] when listing fails", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/corrupt.underleaf"]
      if (cmd === "read_underleaf_file") return "{not json"
      return undefined
    })
    const storage = getStorage()
    await expect(storage.list()).resolves.toEqual([])

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return Promise.reject(new Error("ENOENT"))
      return undefined
    })
    await expect(storage.list()).resolves.toEqual([])
  })

  it("delete removes the file via delete_file", async () => {
    const storage = getStorage()
    await storage.delete("/documents/a.underleaf")
    expect(invokeMock).toHaveBeenCalledWith("delete_file", { path: "/documents/a.underleaf" })
  })

  it("getVersionSnapshots returns all snapshots in the versions file, newest first", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify([
          snapshot("s1", undefined, 100),
          snapshotForDraft("other-draft", "other.underleaf", 500),
          snapshot("s2", "s1", 300),
        ])
      }
      return undefined
    })
    setCurrentFilePath("/documents/doc.underleaf")
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots("doc.underleaf")
    expect(snaps.map((s) => s.id)).toEqual(["other-draft", "s2", "s1"])
  })

  it("getVersionSnapshots ignores the in-memory draft id when it differs from the file path", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify([snapshot("s1", undefined, 100), snapshot("s2", "s1", 300)])
      }
      return undefined
    })
    setCurrentFilePath("/documents/doc.underleaf")
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots("recreated-uuid")
    expect(snaps.map((s) => s.id)).toEqual(["s2", "s1"])
  })

  it("deleteVersionSnapshot removes the snapshot from the versions file", async () => {
    const snapshots = [snapshot("s1", undefined, 100), snapshot("s2", "s1", 200)]
    let written: string | null = null
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/doc.underleaf.versions"]
      if (cmd === "read_underleaf_file") return JSON.stringify(snapshots)
      if (cmd === "write_underleaf_file") { written = args?.data as string; return undefined }
      return undefined
    })
    const storage = getStorage()
    await storage.deleteVersionSnapshot("s1")
    expect(written).not.toBeNull()
    expect(JSON.parse(written!).map((s: { id: string }) => s.id)).toEqual(["s2"])
  })

  it("deleteVersionSnapshot is a no-op when the snapshot is not found", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/doc.underleaf.versions"]
      if (cmd === "read_underleaf_file") return JSON.stringify([snapshot("s1", undefined, 100)])
      return undefined
    })
    const storage = getStorage()
    await storage.deleteVersionSnapshot("nope")
    expect(invokeMock).not.toHaveBeenCalledWith("write_underleaf_file", expect.anything())
  })

  it("desktopOpenFile invokes the dialog and caches the picked path", async () => {
    invokeMock.mockResolvedValue("/picked/doc.underleaf")
    const path = await desktopOpenFile()
    expect(invokeMock).toHaveBeenCalledWith("open_file_dialog", undefined)
    expect(path).toBe("/picked/doc.underleaf")
    expect(getCurrentFilePath()).toBe("/picked/doc.underleaf")
  })

  it("desktopOpenFile returns null on cancel without touching the current path", async () => {
    setCurrentFilePath("/keep/me.underleaf")
    invokeMock.mockResolvedValue(null)
    expect(await desktopOpenFile()).toBeNull()
    expect(getCurrentFilePath()).toBe("/keep/me.underleaf")
  })

  it("desktopSaveAs passes a sanitized default name and caches the path", async () => {
    invokeMock.mockResolvedValue("/saved/My_Doc_.underleaf")
    const path = await desktopSaveAs("My Doc!")
    expect(invokeMock).toHaveBeenCalledWith("save_file_dialog", { defaultName: "My_Doc_.underleaf" })
    expect(path).toBe("/saved/My_Doc_.underleaf")
    expect(getCurrentFilePath()).toBe("/saved/My_Doc_.underleaf")
  })

  it("openInBrowser delegates to the bridge openExternal", async () => {
    await openInBrowser("https://example.com")
    expect(openExternalMock).toHaveBeenCalledWith("https://example.com")
  })

  it("desktopSaveAs keeps the current path when the dialog is cancelled", async () => {
    invokeMock.mockResolvedValue(null)
    setCurrentFilePath("/keep/me.underleaf")
    const path = await desktopSaveAs("My Doc!")
    expect(path).toBeNull()
    expect(getCurrentFilePath()).toBe("/keep/me.underleaf")
  })

  it("desktopSaveAs returns null and warns when the dialog fails", async () => {
    invokeMock.mockRejectedValue(new Error("dialog error"))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const path = await desktopSaveAs("My Doc!")
    expect(path).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("desktop save as failed"))
    warnSpy.mockRestore()
  })

  it("openInBrowser warns when the bridge call fails", async () => {
    openExternalMock.mockRejectedValue(new Error("no browser"))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    await openInBrowser("https://example.com")
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("open in browser failed"))
    warnSpy.mockRestore()
  })

  it("save serializes image blocks as base64 in the images map", async () => {
    const file = new File(["img"], "pic.png", { type: "image/png" })
    const imgBlock = { id: "img1", type: "image", name: "Pic", data: { file, preview: "blob:x", caption: "Cap" } }
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      return undefined
    })
    const storage = getStorage()
    await storage.save("id", "With Image", {} as any, [imgBlock as unknown as Block], null)
    const writeCall = invokeMock.mock.calls.find(([cmd]) => cmd === "write_underleaf_file")!
    const data = JSON.parse(writeCall[1].data)
    expect(data.blocks[0].data.file).toBeUndefined()
    expect(data.blocks[0].data.preview).toBeUndefined()
    expect(data.blocks[0].data.caption).toBe("Cap")
    expect(data.images).toEqual({ img1: "aW1n" })
  })

  it("saveVersionSnapshot saves the draft first when nothing is on disk yet", async () => {
    setCurrentFilePath(null)
    const written: string[] = []
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "read_underleaf_file") return Promise.reject(new Error("ENOENT"))
      if (cmd === "write_underleaf_file") { written.push(args?.path as string); return undefined }
      return undefined
    })
    const storage = getStorage()
    const id = await storage.saveVersionSnapshot("uuid-draft", "Fresh Doc", [makeBlock("1")], null, {} as any)
    expect(written).toEqual(["/documents/Fresh_Doc.underleaf", "/documents/Fresh_Doc.underleaf.versions"])
    expect(id).toBeTruthy()
    expect(getCurrentFilePath()).toBe("/documents/Fresh_Doc.underleaf")
  })

  it("snapshotBasePath derives the versions file from the cached file path", () => {
    setCurrentFilePath("/documents/a.underleaf")
    const storage = getStorage() as unknown as { snapshotBasePath: (id: string) => string }
    expect(storage.snapshotBasePath("anything")).toBe("/documents/a.underleaf.versions")
  })

  it("snapshotBasePath appends .versions again for an already-suffixed path", () => {
    setCurrentFilePath("/documents/a.underleaf.versions")
    const storage = getStorage() as unknown as { snapshotBasePath: (id: string) => string }
    expect(storage.snapshotBasePath("anything")).toBe("/documents/a.underleaf.versions.underleaf.versions")
  })

  it("save writes a dotfile path for a title that sanitizes to empty", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      return undefined
    })
    const storage = getStorage()
    await storage.save("ignored", "", {} as any, [makeBlock("1")], null)
    expect(invokeMock).toHaveBeenCalledWith(
      "write_underleaf_file",
      expect.objectContaining({ path: "/documents/.underleaf" }),
    )
  })

  it("save propagates write failures to the caller", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "write_underleaf_file") return Promise.reject(new Error("Access denied"))
      return undefined
    })
    const storage = getStorage()
    await expect(storage.save("ignored", "Doc", {} as any, [makeBlock("1")], null)).rejects.toThrow(
      "Access denied",
    )
  })

  it("load tolerates corrupt image base64 and keeps the block with empty file", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify({
          format: "underleaf",
          version: 3,
          title: "With Broken Image",
          blocks: [
            { id: "img1", type: "image", name: "Pic", data: { type: "image/png", caption: "Cap" } },
            { id: "b2", type: "section", data: { heading: "H" } },
          ],
          pdfOptions: {},
          images: { img1: "!!!not-base64!!!" },
          metadata: { createdAt: 1, updatedAt: 2 },
        })
      }
      return undefined
    })
    const storage = getStorage()
    const draft = await storage.load("/path/broken-image.underleaf")
    expect(draft).not.toBeNull()
    const imgBlock = draft?.blocks[0]?.data as { file: File | null; preview: string; caption?: string }
    expect(imgBlock.file).toBeNull()
    expect(imgBlock.preview).toBe("")
    expect(imgBlock.caption).toBe("Cap")
  })

  it("load returns a block with empty file when the image is missing from the map", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify({
          format: "underleaf",
          version: 3,
          title: "No Image Data",
          blocks: [{ id: "img1", type: "image", data: { type: "image/png" } }],
          pdfOptions: {},
          images: {},
          metadata: { createdAt: 1, updatedAt: 2 },
        })
      }
      return undefined
    })
    const storage = getStorage()
    const draft = await storage.load("/path/missing-image.underleaf")
    const imgBlock = draft?.blocks[0]?.data as { file: File | null; preview: string }
    expect(imgBlock.file).toBeNull()
    expect(imgBlock.preview).toBe("")
  })

  it("saveVersionSnapshot returns empty on a corrupt versions file", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return "{not json"
      return undefined
    })
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = getStorage()
    await expect(storage.saveVersionSnapshot("doc.underleaf", "T", [makeBlock("1")], null, {} as any)).resolves.toBe("")
    warnSpy.mockRestore()
  })

  it("saveVersionSnapshot stores manual type and label", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    let written: string | null = null
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "read_underleaf_file") return "[]"
      if (cmd === "write_underleaf_file") { written = args?.data as string; return undefined }
      return undefined
    })
    const storage = getStorage()
    const id = await storage.saveVersionSnapshot("doc.underleaf", "T", [makeBlock("1")], null, {} as any, [], {
      type: "manual_save",
      label: "My snapshot",
    })
    expect(id).toBeTruthy()
    const parsed = JSON.parse(written!)
    expect(parsed[0].type).toBe("manual_save")
    expect(parsed[0].label).toBe("My snapshot")
  })

  it("getVersionSnapshots breaks timestamp ties by id descending", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify([
          snapshot("a", undefined, 100),
          snapshot("c", undefined, 100),
          snapshot("b", undefined, 100),
        ])
      }
      return undefined
    })
    const storage = getStorage()
    const snaps = await storage.getVersionSnapshots("doc.underleaf")
    expect(snaps.map((s) => s.id)).toEqual(["c", "b", "a"])
  })

  it("getVersionSnapshots returns empty on read failures", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    invokeMock.mockRejectedValue(new Error("Access denied"))
    const storage = getStorage()
    await expect(storage.getVersionSnapshots("doc.underleaf")).resolves.toEqual([])
  })

  it("deleteVersionSnapshot skips corrupt versions files and continues", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/a.underleaf.versions", "/documents/b.underleaf.versions"]
      if (cmd === "read_underleaf_file") return "{corrupt"
      return undefined
    })
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = getStorage()
    await storage.deleteVersionSnapshot("s1")
    expect(invokeMock).not.toHaveBeenCalledWith("write_underleaf_file", expect.anything())
    warnSpy.mockRestore()
  })

  it("list skips only the corrupt files and keeps valid ones", async () => {
    invokeMock.mockImplementation((cmd: string, args?: any) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") return ["/documents/good.underleaf", "/documents/bad.underleaf"]
      if (cmd === "read_underleaf_file") {
        if (String(args?.path).includes("bad")) return "{not json"
        return JSON.stringify({ title: "Good", metadata: { updatedAt: 100 }, blocks: [{ id: "a" }] })
      }
      return undefined
    })
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const storage = getStorage()
    const metas = await storage.list()
    expect(metas).toEqual([
      { id: "/documents/good.underleaf", title: "Good", updatedAt: 100, blockCount: 1 },
    ])
    warnSpy.mockRestore()
  })
})
