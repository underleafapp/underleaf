import { describe, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api-client"
import { logger } from "@/lib/client-logger"
import { CloudSnapshotRepository, ElectronSnapshotRepository } from "./snapshot-repository"
import type { DraftApiClient } from "@/lib/draft-api-client"
import { ElectronDocumentPathService } from "./electron-document-path"
import type { ElectronDocumentFilePort } from "./electron-file-port"

const data = {
  content: [{ id: "node-1", type: "p", children: [{ text: "snapshot" }] }],
  title: "Document",
  publishing: {},
  variables: [],
}

function memoryFiles() {
  const files = new Map<string, string>()
  const port: ElectronDocumentFilePort = {
    read: async (filePath) => {
      const value = files.get(filePath)
      if (value === undefined) throw new Error("ENOENT")
      return value
    },
    write: async (filePath, value) => { files.set(filePath, value) },
    list: async () => [],
    documentsDirectory: async () => "/Documents/Underleaf",
    delete: async (filePath) => { files.delete(filePath) },
  }
  return { files, port }
}

describe("snapshot repositories", () => {
  it("uses shared envelope validation and an explicit local retention policy", async () => {
    const { port } = memoryFiles()
    const repository = new ElectronSnapshotRepository(port, new ElectronDocumentPathService(port))
    expect(repository.retentionPolicy.maxSnapshots).toBe(50)

    const first = await repository.save("/Documents/Underleaf/report.underleaf", data, { type: "manual_save" })
    expect(first).toEqual(expect.any(String))
    await expect(repository.load("/Documents/Underleaf/other.underleaf")).resolves.toEqual([])
    await expect(repository.load("/Documents/Underleaf/report.underleaf")).resolves.toHaveLength(1)
  })

  it("serializes sidecar read-modify-write operations for concurrent saves", async () => {
    const { port } = memoryFiles()
    const repository = new ElectronSnapshotRepository(port, new ElectronDocumentPathService(port))
    const draftId = "/Documents/Underleaf/report.underleaf"
    const [first, second] = await Promise.all([
      repository.save(draftId, data, { type: "manual_save" }),
      repository.save(draftId, data, { type: "manual_save" }),
    ])
    expect(first).not.toBe("")
    expect(second).not.toBe("")
    await expect(repository.load(draftId)).resolves.toHaveLength(2)
  })

  it("logs a non-retryable cloud rejection once", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {})
    const api = {
      saveSnapshot: vi.fn().mockRejectedValue(new ApiError("Rejected", 400, { code: "INVALID_SNAPSHOT" })),
    } as unknown as DraftApiClient
    const repository = new CloudSnapshotRepository(api)

    await expect(repository.save("doc-cloud", data, { type: "manual_save" })).resolves.toBe("")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
