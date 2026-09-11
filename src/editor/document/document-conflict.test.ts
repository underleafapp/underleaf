import { describe, expect, it, vi } from "vitest"

import {
  createDocumentConflict,
  documentConflictCommands,
  resolveDocumentConflict,
  type DocumentConflict,
} from "./document-conflict"
import type { DocumentRepository } from "./document-storage-types"

const local = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "draft-1",
  title: "Local work",
  content: [{ id: "local-node", type: "p", children: [{ text: "local" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T00:00:00.000Z",
}

const remote = { ...local, title: "Remote work", content: [{ id: "remote-node", type: "p", children: [{ text: "remote" }] }] }

function repository(overrides: Partial<DocumentRepository> = {}): DocumentRepository {
  return {
    snapshots: {} as DocumentRepository["snapshots"],
    load: vi.fn(),
    save: vi.fn().mockResolvedValue({ version: 9 }),
    listMetas: vi.fn().mockResolvedValue([]),
    updateMetadata: vi.fn().mockResolvedValue(undefined),
    deleteMany: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function conflict(overrides: Partial<DocumentConflict> = {}): DocumentConflict {
  return createDocumentConflict({
    local,
    expectedVersion: 4,
    remote,
    remoteVersion: 8,
    detectedAt: "2026-09-02T01:00:00.000Z",
    ...overrides,
  })
}

describe("document conflict domain", () => {
  it("reloads the captured remote without another load and preserves its CAS version", async () => {
    const repo = repository()
    await expect(resolveDocumentConflict(repo, conflict(), documentConflictCommands.reload())).resolves.toEqual({
      type: "reloaded",
      document: remote,
      version: 8,
    })
    expect(repo.load).not.toHaveBeenCalled()
  })

  it("forks local content with a new document and node identity", async () => {
    vi.stubGlobal("crypto", { randomUUID: vi.fn().mockReturnValueOnce("forked-doc").mockReturnValueOnce("forked-node") })
    const repo = repository()
    const result = await resolveDocumentConflict(repo, conflict(), documentConflictCommands.fork())

    expect(result.type).toBe("forked")
    if (result.type === "forked") {
      expect(result.document.id).toBe("forked-doc")
      expect(result.document.title).toBe("Local work (local copy)")
      expect(result.document.content[0]?.id).toBe("forked-node")
    }
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ id: "forked-doc" }))
  })

  it("uses repository CAS for overwrite and rejects a stale remote version", async () => {
    const repo = repository()
    await expect(resolveDocumentConflict(repo, conflict(), documentConflictCommands.overwriteIfCurrent(8))).resolves.toMatchObject({
      type: "overwritten",
      version: 9,
    })
    expect(repo.save).toHaveBeenCalledWith(local, expect.objectContaining({ clientVersion: 8 }))
    await expect(resolveDocumentConflict(repo, conflict(), documentConflictCommands.overwriteIfCurrent(7))).rejects.toThrow(/changed again/)
  })
})
