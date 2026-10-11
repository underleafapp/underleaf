import { beforeEach, describe, expect, it, vi } from "vitest"

import { CANONICAL_ELEMENT_TYPES, UNDERLEAF_DOCUMENT_SCHEMA } from "@/editor/document/schema"
import type { ApplicationToolPort, ApplicationExportResult } from "./application-types"
import { buildApplicationDocument } from "./application-port"
import { createApplicationToolService } from "./application-service"

function fixture() {
  const current = {
    documentId: "doc-open",
    revision: "revision-1",
    snapshot: {
      content: [{ id: "p-open", type: "p", children: [{ text: "Live unsaved text" }] }],
      title: "Open document",
      publishing: {},
      variables: [],
    },
    writable: true,
  }
  const exported: ApplicationExportResult = {
    success: true,
    documentId: current.documentId,
    revision: current.revision,
    filename: "open-document.pdf",
    mimeType: "application/pdf",
    byteLength: 4,
    bytesBase64: "AQIDBA==",
    downloadInitiated: true,
    diagnostics: [],
  }
  const port: ApplicationToolPort = {
    listDocuments: vi.fn(async () => [
      { id: "doc-1", title: "Quarterly Plan", updatedAt: 20, nodeCount: 12, previewText: "Budget outlook" },
      { id: "doc-2", title: "Old Plan", updatedAt: 10, nodeCount: 4, trashed: true },
      { id: "doc-3", title: "Quarterly Notes", updatedAt: 5, nodeCount: 2, previewText: "Meeting notes" },
    ]),
    createDocument: vi.fn(async (document) => ({ documentId: document.id })),
    duplicateDocument: vi.fn(async () => ({ documentId: "doc-copy" })),
    openDocument: vi.fn(async (documentId) => ({ success: true, documentId })),
    readCurrent: vi.fn(() => structuredClone(current)),
    saveCurrent: vi.fn(async (request) => ({ success: true, documentId: request.documentId, revision: request.expectedRevision })),
    exportCurrent: vi.fn(async () => structuredClone(exported)),
  }
  return { current, exported, port, service: createApplicationToolService(port) }
}

beforeEach(() => vi.restoreAllMocks())

describe("application workflow tools", () => {
  it("searches metadata, excludes trashed documents, and bounds each page", async () => {
    const { port, service } = fixture()
    const result = await service.execute("listDocuments", { query: "quarterly", limit: 1 })
    expect(result).toMatchObject({ success: true, total: 2, truncated: true })
    expect(result.documents).toEqual([{ id: "doc-1", title: "Quarterly Plan", updatedAt: 20, nodeCount: 12, previewText: "Budget outlook" }])
    expect(port.listDocuments).toHaveBeenCalledWith({ includeTrashed: false }, expect.any(AbortSignal))
    service.dispose()
  })

  it("bounds app operations and resolves promptly when a port ignores cancellation", async () => {
    const { port } = fixture()
    vi.mocked(port.listDocuments).mockImplementation(() => new Promise(() => undefined))
    const service = createApplicationToolService(port, { operationTimeoutMs: 5 })
    const timedOut = await service.execute("listDocuments", {})
    expect(timedOut.error?.code).toBe("LIST_TIMEOUT")

    const controller = new AbortController()
    const cancelledService = createApplicationToolService(port, { operationTimeoutMs: 1_000 })
    const pending = cancelledService.execute("listDocuments", {}, controller.signal)
    controller.abort()
    const cancelled = await pending
    expect(cancelled.error?.code).toBe("CANCELLED")
    service.dispose()
    cancelledService.dispose()
  })

  it("creates a schema-valid V2 document with stable IDs and deduplicates retries", async () => {
    const { port, service } = fixture()
    const args = {
      operationId: "request-42",
      title: "  Research note  ",
      content: [{ type: "h1", children: [{ text: "Heading" }] }, { type: "equation", texExpression: "x^2", children: [{ text: "" }] }],
      open: false,
    }
    const first = await service.execute("createDocument", args)
    const second = await service.execute("createDocument", args)
    expect(first).toMatchObject({ success: true, created: true, saved: true, opened: false, title: "Research note" })
    expect(second.documentId).toBe(first.documentId)
    expect(port.createDocument).toHaveBeenCalledTimes(1)
    const document = vi.mocked(port.createDocument).mock.calls[0]?.[0]
    expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document).success).toBe(true)
    expect(document?.version).toBe(2)
    expect(document?.content.map((node) => node.id)).toEqual(expect.arrayContaining([expect.any(String), expect.any(String)]))
    expect(document?.content[0]?.children[0]).toMatchObject({ text: "Heading" })
    expect(args.content).toEqual([
      { type: "h1", children: [{ text: "Heading" }] },
      { type: "equation", texExpression: "x^2", children: [{ text: "" }] },
    ])

    const reused = await service.execute("createDocument", { ...args, title: "Different payload" })
    expect(reused.error?.code).toBe("OPERATION_ID_REUSED")
    expect(port.createDocument).toHaveBeenCalledTimes(1)
    service.dispose()
  })

  it("derives the same document and node identities when a create retry rebuilds the V2 payload", async () => {
    const input = {
      operationId: "persistent-operation-id",
      content: [{ type: "p", children: [{ text: "Stable across retry" }] }],
    }
    const now = "2026-10-11T00:00:00.000Z"
    const first = await buildApplicationDocument(input, now)
    const retry = await buildApplicationDocument(input, now)
    const other = await buildApplicationDocument({ ...input, operationId: "different-operation-id" }, now)
    expect(retry).toEqual(first)
    expect(other.id).not.toBe(first.id)
    expect(other.content[0]?.id).not.toBe(first.content[0]?.id)
  })

  it("keeps a successful create when opening fails, then retries only the open", async () => {
    const { port, service } = fixture()
    vi.mocked(port.openDocument)
      .mockRejectedValueOnce(new Error("route transition interrupted"))
      .mockImplementation(async (documentId) => ({ success: true, documentId }))
    const args = { operationId: "request-open-retry", title: "Created", open: true }
    const first = await service.execute("createDocument", args)
    expect(first).toMatchObject({ success: false, created: true, saved: true, opened: false, error: { code: "OPEN_FAILED" } })
    const second = await service.execute("createDocument", args)
    expect(second).toMatchObject({ success: true, created: true, saved: true, opened: true, documentId: first.documentId })
    expect(port.createDocument).toHaveBeenCalledTimes(1)
    expect(port.openDocument).toHaveBeenCalledTimes(2)
    service.dispose()
  })

  it("duplicates through the native port and opens the saved copy", async () => {
    const { port, service } = fixture()
    const result = await service.execute("duplicateDocument", { documentId: "source-doc" })
    expect(result).toMatchObject({ success: true, created: true, saved: true, opened: true, documentId: "doc-copy" })
    expect(port.duplicateDocument).toHaveBeenCalledWith("source-doc", expect.any(AbortSignal))
    expect(port.openDocument).toHaveBeenCalledWith("doc-copy", expect.any(AbortSignal))
    service.dispose()
  })

  it("rejects stale saves before calling the save barrier and confirms fresh saves", async () => {
    const { port, service } = fixture()
    const stale = await service.execute("saveDocument", { documentId: "doc-open", expectedRevision: "old-revision" })
    expect(stale.error?.code).toBe("STALE_DOCUMENT")
    expect(port.saveCurrent).not.toHaveBeenCalled()

    const saved = await service.execute("saveDocument", { documentId: "doc-open", expectedRevision: "revision-1" })
    expect(saved).toMatchObject({ success: true, saved: true, documentId: "doc-open", revision: "revision-1" })
    expect(port.saveCurrent).toHaveBeenCalledTimes(1)
    service.dispose()
  })

  it("returns export bytes only when metadata and the live revision are verified", async () => {
    const { current, exported, port, service } = fixture()
    const result = await service.execute("exportDocument", {
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "pdf",
      download: true,
    })
    expect(result).toMatchObject({
      success: true,
      format: "pdf",
      filename: "open-document.pdf",
      byteLength: 4,
      bytesBase64: "AQIDBA==",
      downloadInitiated: true,
    })
    expect(port.exportCurrent).toHaveBeenCalledWith({
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "pdf",
      download: true,
    }, expect.any(AbortSignal))

    vi.mocked(port.exportCurrent).mockResolvedValueOnce({ ...exported, downloadInitiated: false })
    const withoutDownload = await service.execute("exportDocument", {
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "markdown",
    })
    expect(port.exportCurrent).toHaveBeenLastCalledWith({
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "markdown",
      download: false,
    }, expect.any(AbortSignal))
    expect(withoutDownload).toMatchObject({ success: true, downloadInitiated: false })

    vi.mocked(port.exportCurrent).mockResolvedValueOnce({ ...exported, byteLength: 3 })
    const invalid = await service.execute("exportDocument", {
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "pdf",
      download: false,
    })
    expect(invalid.error?.code).toBe("INVALID_EXPORT_RESULT")

    current.revision = "revision-2"
    const stale = await service.execute("exportDocument", {
      documentId: "doc-open",
      expectedRevision: "revision-1",
      format: "pdf",
    })
    expect(stale.error?.code).toBe("STALE_DOCUMENT")
    service.dispose()
  })

  it("reports the complete V2 native type vocabulary and per-family support", async () => {
    const { service } = fixture()
    const result = await service.execute("getUnderleafCapabilities", {})
    expect(result.success).toBe(true)
    expect(result.capabilities?.document).toMatchObject({ format: "UnderleafDocument", version: 2, schemaRevision: 2, maxNodes: 10_000 })
    expect(result.capabilities?.nodeTypes).toEqual([...CANONICAL_ELEMENT_TYPES])
    expect(result.capabilities?.nodes).toHaveLength(CANONICAL_ELEMENT_TYPES.length)
    expect(result.capabilities?.schemaGuide.requiredNodeFields).toMatchObject({ equation: ["texExpression"], mermaid: ["source"] })
    expect(result.capabilities?.nodeFamilies.some((family) => family.types.includes("barchart"))).toBe(true)
    expect(result.capabilities?.tools.names).toEqual(expect.arrayContaining([
      "getDocumentContext",
      "readDocument",
      "applyDocumentChanges",
      "compileDocument",
      "showChanges",
      "undoDocumentChanges",
      "listDocuments",
      "createDocument",
      "openDocument",
      "duplicateDocument",
      "saveDocument",
      "exportDocument",
      "getUnderleafCapabilities",
      "previewDocumentImport",
      "readImportReview",
      "commitDocumentImport",
      "uploadDocumentImage",
    ]))
    expect(result.capabilities?.tools.import).toMatchObject({
      acceptedFileFormats: ["pdf", "docx"],
      maxFileBytes: 8 * 1024 * 1024,
      localOcr: true,
      automaticCloudOcr: false,
      previewRequiredBeforeCommit: true,
      previewItemLimit: 40,
      readReviewPageSize: 20,
      reviewLifetimeMs: 10 * 60 * 1000,
      maxRetainedReviews: 3,
    })
    expect(result.capabilities?.tools.imageUpload).toMatchObject({ formats: ["png", "jpeg", "gif", "webp"], insertsIntoEditor: false })
    expect(result.capabilities?.tools).toMatchObject({ exportMaxBytes: 8 * 1024 * 1024, exportDownloadRequiresExplicitOptIn: true })
    const examples = result.capabilities?.schemaGuide.examples
    expect(Object.keys(examples ?? {})).toEqual(expect.arrayContaining(["table", "codeBlock", "equation", "mermaid", "image", "chart"]))
    for (const [name, example] of Object.entries(examples ?? {})) {
      const document = await buildApplicationDocument({ operationId: `capability-example-${name}`, content: [example] })
      expect(UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document).success).toBe(true)
    }
    service.dispose()
  })
})
