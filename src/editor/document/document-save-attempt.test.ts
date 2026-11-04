import { describe, expect, it, vi } from "vitest"

import type { DocumentSavePorts } from "./document-save-attempt"
import {
  DocumentSaveConflictError,
  saveDocumentWithConflictRecovery,
} from "./document-save-attempt"
import type { UnderleafDocument } from "./schema"

function document(overrides: Partial<UnderleafDocument> = {}): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: "doc-1",
    title: "Document",
    content: [{ id: "node-1", type: "p", children: [{ text: "content" }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...overrides,
  }
}

function ports(overrides: Partial<DocumentSavePorts> = {}): DocumentSavePorts {
  return {
    saveCloud: vi.fn().mockResolvedValue({ version: 2 }),
    load: vi.fn(),
    ...overrides,
  }
}

describe("saveDocumentWithConflictRecovery", () => {
  it("adopts an already committed equivalent document", async () => {
    const saveCloud = vi.fn()
      .mockRejectedValueOnce({ status: 409, message: "stale" })
      .mockResolvedValueOnce({ version: 9 })
    const remote = document({ updatedAt: "2026-09-02T00:00:00.000Z" })
    const savePorts = ports({
      saveCloud,
      load: vi.fn().mockResolvedValue({ ok: true, document: remote, cloudVersion: 8 }),
    })

    await expect(saveDocumentWithConflictRecovery({
      document: document(),
      clientVersion: 7,
      mutationId: "mutation-1",
    }, savePorts)).resolves.toEqual({ version: 8, reconciledConflict: true })

    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it("does not acknowledge an equivalent stale replica at the conflicting client version", async () => {
    const savePorts = ports({ saveCloud: vi.fn().mockRejectedValue({ status: 409 }),
      load: vi.fn().mockResolvedValue({ ok: true, document: document(), cloudVersion: 7 }) })
    await expect(saveDocumentWithConflictRecovery({ document: document(), clientVersion: 7, mutationId: "mutation-1" }, savePorts))
      .rejects.toMatchObject({ status: 409 })
  })

  it("returns the remote snapshot on a divergent conflict", async () => {
    const local = document()
    const remote = document({ title: "Remote" })
    const savePorts = ports({
      saveCloud: vi.fn().mockRejectedValue({ status: 409, message: "stale" }),
      load: vi.fn().mockResolvedValue({ ok: true, document: remote, cloudVersion: 4 }),
    })

    const error = await saveDocumentWithConflictRecovery({
      document: local,
      mutationId: "mutation-1",
    }, savePorts).catch((value: unknown) => value)

    expect(error).toBeInstanceOf(DocumentSaveConflictError)
    expect(error).toMatchObject({
      status: 409,
      remoteConflict: { document: remote, version: 4 },
    })
    expect(savePorts.load).toHaveBeenCalledWith("doc-1", { retryNotFound: true })
  })

})
