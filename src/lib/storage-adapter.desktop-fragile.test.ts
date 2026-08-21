import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  desktopSaveAs,
  getStorage,
  setCurrentFilePath,
} from "./storage-adapter"
import type { Block } from "@/types/block"

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => invokeMock(cmd, args),
  on: vi.fn(),
  openExternal: vi.fn(),
}))

function section(id = "b1"): Block {
  return {
    id,
    type: "section",
    data: { heading: "Heading", content: "Body" },
  } as unknown as Block
}

function fileData(overrides: Record<string, unknown> = {}) {
  return {
    format: "underleaf",
    version: 4,
    title: "Disk Doc",
    blocks: [{ id: "b1", type: "section", data: { heading: "H", content: "C" } }],
    pdfOptions: {},
    images: {},
    metadata: { createdAt: 100, updatedAt: 200 },
    ...overrides,
  }
}

describe("desktop storage fragile files", () => {
  beforeEach(() => {
    invokeMock.mockReset()
    setCurrentFilePath(null)
  })

  it("rejects a file from a future unsupported format version", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return JSON.stringify(fileData({ version: 99 }))
      return undefined
    })

    await expect(getStorage().load("/documents/future.underleaf")).resolves.toBeNull()
  })

  it("rejects a desktop file with the wrong format marker", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return JSON.stringify(fileData({ format: "other" }))
      return undefined
    })

    await expect(getStorage().load("/documents/not-underleaf.underleaf")).resolves.toBeNull()
  })

  it("uses the same migration/defaulting path as browser imports", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") {
        return JSON.stringify(fileData({ version: 1, pdfOptions: {} }))
      }
      return undefined
    })

    const draft = await getStorage().load("/documents/legacy.underleaf")

    expect(draft).not.toBeNull()
    expect(draft?.pdfOptions.pageNumbers).toBe(true)
    expect(draft?.pdfOptions.footer).toBe(true)
    expect(draft?.blocks[0].type).toBe("section")
  })

  it("does not attempt to parse version sidecars or unrelated directory entries as drafts", async () => {
    const readPaths: string[] = []
    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") {
        return [
          "/documents/doc.underleaf",
          "/documents/doc.underleaf.versions",
          "/documents/readme.txt",
          "/documents/.DS_Store",
        ]
      }
      if (cmd === "read_underleaf_file") {
        readPaths.push(String(args?.path))
        return JSON.stringify(fileData())
      }
      return undefined
    })

    const drafts = await getStorage().list()

    expect(drafts).toHaveLength(1)
    expect(readPaths).toEqual(["/documents/doc.underleaf"])
  })

  it("recovers a malformed versions sidecar by starting a fresh history", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    let written: unknown
    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "read_underleaf_file") return "{broken"
      if (cmd === "write_underleaf_file") {
        written = JSON.parse(String(args?.data))
        return undefined
      }
      return undefined
    })

    const id = await getStorage().saveVersionSnapshot(
      "draft-id",
      "Doc",
      [section()],
      "b1",
      {} as any,
    )

    expect(id).toBeTruthy()
    expect(Array.isArray(written)).toBe(true)
    expect(written).toHaveLength(1)
    expect((written as Array<{ id: string }>)[0].id).toBe(id)
  })

  it("recovers when the versions sidecar contains valid JSON of the wrong shape", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    let written: unknown
    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "read_underleaf_file") return JSON.stringify({ unexpected: true })
      if (cmd === "write_underleaf_file") {
        written = JSON.parse(String(args?.data))
        return undefined
      }
      return undefined
    })

    const id = await getStorage().saveVersionSnapshot("draft-id", "Doc", [], null, {} as any)

    expect(id).toBeTruthy()
    expect(written).toHaveLength(1)
  })

  it("returns an empty snapshot list for valid JSON with the wrong top-level shape", async () => {
    setCurrentFilePath("/documents/doc.underleaf")
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_underleaf_file") return JSON.stringify({ not: "an array" })
      return undefined
    })

    await expect(getStorage().getVersionSnapshots("draft-id")).resolves.toEqual([])
  })

  it("skips a corrupt sidecar while deleting and continues to later version files", async () => {
    let writtenPath = ""
    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "get_documents_dir") return "/documents"
      if (cmd === "list_directory") {
        return ["/documents/bad.underleaf.versions", "/documents/good.underleaf.versions"]
      }
      if (cmd === "read_underleaf_file") {
        if (String(args?.path).includes("bad")) return "{broken"
        return JSON.stringify([
          { id: "keep", timestamp: 1 },
          { id: "target", timestamp: 2 },
        ])
      }
      if (cmd === "write_underleaf_file") {
        writtenPath = String(args?.path)
        return undefined
      }
      return undefined
    })

    await getStorage().deleteVersionSnapshot("target")

    expect(writtenPath).toBe("/documents/good.underleaf.versions")
  })

  it("uses a non-empty fallback filename for an empty document title", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_documents_dir") return "/documents"
      return undefined
    })

    await getStorage().save("draft", "", {} as any, [], null)

    expect(invokeMock).toHaveBeenCalledWith(
      "write_underleaf_file",
      expect.objectContaining({ path: "/documents/Untitled.underleaf" }),
    )
  })

  it("uses a non-empty fallback name in Save As too", async () => {
    invokeMock.mockResolvedValue(null)

    await desktopSaveAs("")

    expect(invokeMock).toHaveBeenCalledWith("save_file_dialog", {
      defaultName: "Untitled.underleaf",
    })
  })
})
