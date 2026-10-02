import { beforeEach, describe, expect, it, vi } from "vitest"

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }))

vi.mock("@/lib/desktop-env", () => ({
  isDesktop: () => true,
  isMacOS: () => false,
}))

vi.mock("@/lib/desktop-bridge", () => ({
  invoke: (command: string, args?: Record<string, unknown>) => invokeMock(command, args),
  desktop: {
    files: {
      read: (path: string) => invokeMock("read_underleaf_file", { path }),
      write: (path: string, data: string) => invokeMock("write_underleaf_file", { path, data }),
      list: (path: string) => invokeMock("list_directory", { path }),
      documentsDirectory: () => invokeMock("get_documents_dir"),
      delete: (path: string) => invokeMock("delete_file", { path }),
    },
  },
}))

import {
  loadDocumentV2,
  loadLocalDocumentMetas,
  loadDocumentSnapshots,
  saveDocumentSnapshot,
  saveDocumentV2,
  saveLocalDocumentV2,
} from "./storage"

const document = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "doc-1",
  title: "Desktop document",
  content: [{ id: "node-1", type: "p", children: [{ text: "hello" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z",
}

describe("desktop document storage", () => {
  beforeEach(() => invokeMock.mockReset())

  it("loads a native V2 document instead of calling the cloud API", async () => {
    const filePath = "/Users/test/Documents/Underleaf/report.underleaf"
    invokeMock.mockResolvedValue(JSON.stringify(document))

    const result = await loadDocumentV2(filePath)

    expect(result).toEqual({ ok: true, document, cloudVersion: 1, filePath })
    expect(invokeMock).toHaveBeenCalledWith("read_underleaf_file", { path: filePath })
  })

  it("rejects a local document from a previous schema revision", async () => {
    const filePath = "/Users/test/Documents/Underleaf/legacy-v2.underleaf"
    const legacy = {
      ...document,
      schemaRevision: undefined,
      content: [{ id: "legacy-p", type: "paragraph", children: [{ text: "Migrated" }] }],
    }
    invokeMock.mockResolvedValue(JSON.stringify(legacy))

    const result = await loadDocumentV2(filePath)

    expect(result).toEqual({ ok: false, reason: "invalid" })
    expect(invokeMock).not.toHaveBeenCalledWith("write_underleaf_file", expect.anything())
  })

  it("reports malformed native documents as invalid", async () => {
    invokeMock.mockResolvedValue(JSON.stringify({ ...document, content: [{ type: "p", children: [{ text: "missing id" }] }] }))

    await expect(loadDocumentV2("/Users/test/Documents/Underleaf/bad.underleaf")).resolves.toEqual({
      ok: false,
      reason: "invalid",
    })
  })

  it("does not overwrite a native document from a newer schema revision", async () => {
    const filePath = "/Users/test/Documents/Underleaf/future.underleaf"
    invokeMock.mockResolvedValue(JSON.stringify({ ...document, schemaRevision: 3, futureOnlyField: { retained: true } }))

    await expect(loadDocumentV2(filePath)).resolves.toEqual({ ok: false, reason: "invalid" })
    expect(invokeMock).not.toHaveBeenCalledWith("write_underleaf_file", expect.anything())
  })

  it("writes an opened native document back to the same path", async () => {
    const filePath = "/Users/test/Documents/Underleaf/report.underleaf"
    invokeMock.mockResolvedValue(undefined)

    await expect(saveDocumentV2({ ...document, id: filePath })).resolves.toEqual({
      version: 1,
      filePath,
    })
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", {
      path: filePath,
      data: expect.stringContaining('"version": 2'),
    })
  })

  it("saves a new desktop document to the native documents directory", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_documents_dir") return "/Users/test/Documents/Underleaf"
      return undefined
    })

    await expect(saveDocumentV2(document)).resolves.toEqual({
      version: 1,
      filePath: "/Users/test/Documents/Underleaf/Desktop document.underleaf",
    })
  })

  it("gives a new desktop document a numbered filename instead of overwriting a title collision", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_documents_dir") return "/Users/test/Documents/Underleaf"
      if (command === "list_directory") return ["/Users/test/Documents/Underleaf/Desktop document.underleaf"]
      return undefined
    })

    await expect(saveDocumentV2(document)).resolves.toEqual({
      version: 1,
      filePath: "/Users/test/Documents/Underleaf/Desktop document (2).underleaf",
    })
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", expect.objectContaining({
      path: "/Users/test/Documents/Underleaf/Desktop document (2).underleaf",
    }))
  })

  it("serializes simultaneous same-title creations before choosing their filenames", async () => {
    const files = new Set<string>()
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "get_documents_dir") return "/Users/test/Documents/Underleaf"
      if (command === "list_directory") return [...files]
      if (command === "write_underleaf_file") {
        files.add(String(args?.path))
        return undefined
      }
      return undefined
    })

    const [first, second] = await Promise.all([
      saveDocumentV2({ ...document, id: "first" }),
      saveDocumentV2({ ...document, id: "second" }),
    ])

    expect([first.filePath, second.filePath].sort()).toEqual([
      "/Users/test/Documents/Underleaf/Desktop document (2).underleaf",
      "/Users/test/Documents/Underleaf/Desktop document.underleaf",
    ])
  })

  it("gives a new desktop document a safe local filename", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "get_documents_dir") return "/Users/test/Documents/Underleaf"
      return undefined
    })

    const result = await saveLocalDocumentV2({ ...document, title: "Q4 / Results?" })

    expect(result.filePath).toBe("/Users/test/Documents/Underleaf/Q4 _ Results_.underleaf")
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", expect.objectContaining({
      path: result.filePath,
    }))
  })

  it("lists only readable V2 native documents", async () => {
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "get_documents_dir") return "/Users/test/Documents/Underleaf"
      if (command === "list_directory") return [
        "/Users/test/Documents/Underleaf/report.underleaf",
        "/Users/test/Documents/Underleaf/bad.underleaf",
      ]
      if (command === "read_underleaf_file" && args?.path === "/Users/test/Documents/Underleaf/report.underleaf") return JSON.stringify(document)
      return JSON.stringify({ broken: true })
    })

    await expect(loadLocalDocumentMetas()).resolves.toEqual([{
      id: "/Users/test/Documents/Underleaf/report.underleaf",
      title: "Desktop document",
      updatedAt: Date.parse(document.updatedAt),
      nodeCount: 1,
      version: 1,
    }])
  })

  it("stores and loads local version snapshots beside the document", async () => {
    const filePath = "/Users/test/Documents/Underleaf/report.underleaf"
    const snapshotData = {
      content: document.content,
      title: document.title,
      publishing: document.publishing,
      variables: document.variables,
    }
    let sidecar = "[]"
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "read_underleaf_file") return sidecar
      if (command === "write_underleaf_file") {
        sidecar = String(args?.data)
        return undefined
      }
      return undefined
    })

    const id = await saveDocumentSnapshot(filePath, snapshotData, { type: "manual_save" })
    expect(id).toEqual(expect.any(String))
    expect(sidecar).toContain("manual_save")
    await expect(loadDocumentSnapshots(filePath)).resolves.toHaveLength(1)
    expect(invokeMock).toHaveBeenCalledWith("write_underleaf_file", {
      path: "/Users/test/Documents/Underleaf/report.underleaf.versions",
      data: expect.any(String),
    })
  })

  it("keeps concurrent local snapshots instead of letting the last sidecar write win", async () => {
    const filePath = "/Users/test/Documents/Underleaf/report.underleaf"
    let sidecar = "[]"
    invokeMock.mockImplementation(async (command: string, args?: Record<string, unknown>) => {
      if (command === "read_underleaf_file") return sidecar
      if (command === "write_underleaf_file") {
        sidecar = String(args?.data)
        return undefined
      }
      return undefined
    })
    const data = {
      content: document.content,
      title: document.title,
      publishing: {},
      variables: [],
    }

    const [first, second] = await Promise.all([
      saveDocumentSnapshot(filePath, data, { type: "manual_save" }),
      saveDocumentSnapshot(filePath, data, { type: "manual_save" }),
    ])

    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    await expect(loadDocumentSnapshots(filePath)).resolves.toHaveLength(2)
  })

  it("does not load a copied snapshot sidecar for a different document", async () => {
    const filePath = "/Users/test/Documents/Underleaf/report.underleaf"
    const copiedSnapshot = [{
      id: "copied-snapshot",
      draftId: "/Users/test/Documents/Underleaf/other.underleaf",
      timestamp: Date.now(),
      title: "Other document",
      nodeCount: 1,
      type: "manual_save",
      data: {
        content: document.content,
        title: document.title,
        publishing: document.publishing,
        variables: document.variables,
      },
    }]
    invokeMock.mockResolvedValue(JSON.stringify(copiedSnapshot))

    await expect(loadDocumentSnapshots(filePath)).rejects.toThrow("Invalid version sidecar entry")
  })
})
