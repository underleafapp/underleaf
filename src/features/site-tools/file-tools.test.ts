import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  runImportPipeline: vi.fn(),
  commitImportReview: vi.fn(),
  releaseImportPreviews: vi.fn(),
  assertImageDecodable: vi.fn(async () => undefined),
  uploadBlob: vi.fn(),
  loadDocument: vi.fn(),
  saveDocument: vi.fn(),
  authIdentity: "owner-a" as string,
}))

vi.mock("@/features/imports/import-pipeline", () => ({
  runImportPipeline: mocks.runImportPipeline,
  commitImportReview: mocks.commitImportReview,
}))
vi.mock("@/lib/import-model", () => ({ releaseImportPreviews: mocks.releaseImportPreviews }))
vi.mock("@/lib/desktop-env", () => ({ isDesktop: () => false }))
vi.mock("@/lib/image-compression", () => ({ assertImageDecodable: mocks.assertImageDecodable }))
vi.mock("@/lib/upload-service", () => ({ uploadBlob: mocks.uploadBlob }))
vi.mock("@/editor/document/storage", () => ({ documentRepository: { load: mocks.loadDocument, save: mocks.saveDocument } }))
vi.mock("@/lib/auth-store", () => ({ useAuthStore: { getState: () => ({ effectiveUserId: mocks.authIdentity }) } }))

import { createFileToolService } from "./file-tools"
import { agentRuntime } from "./runtime"
import type { ApplicationToolPort } from "./application-types"
import type { DocumentToolPort, DocumentToolRead } from "./types"

function importPipeline(itemCount = 3) {
  const items = Array.from({ length: itemCount }, (_, index) => ({
    kind: "paragraph" as const,
    page: 1,
    confidence: "high" as const,
    text: `Paragraph ${index}`,
  }))
  return {
    source: "pdf" as const,
    file: new File(["pdf"], "report.pdf", { type: "application/pdf" }),
    review: {
      source: "pdf" as const,
      file: new File(["pdf"], "report.pdf", { type: "application/pdf" }),
      result: { title: "Report", totalPages: 1, pages: [{ number: 1, engine: "text" as const }], items },
      warnings: [],
      stats: { itemCount, pageCount: 1, nodeCount: itemCount, imageCount: 0, warningCount: 0 },
    },
  }
}

function makePort() {
  return {
    openDocument: vi.fn(async (documentId: string) => ({ success: true, documentId })),
  } as unknown as ApplicationToolPort
}

async function preview(service: ReturnType<typeof createFileToolService>) {
  const result = await service.execute("previewDocumentImport", {
    filename: "report.pdf",
    bytesBase64: "cGRm",
  }) as { success: boolean; reviewId?: string }
  expect(result.success).toBe(true)
  expect(result.reviewId).toBeTruthy()
  return result.reviewId!
}

describe("file workflow tools", () => {
  const services: Array<ReturnType<typeof createFileToolService>> = []
  const unbinders: Array<() => void> = []

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.authIdentity = "owner-a"
    mocks.runImportPipeline.mockResolvedValue(importPipeline())
    mocks.commitImportReview.mockResolvedValue({ draftId: "saved-import", version: 1, nodeCount: 3 })
    mocks.uploadBlob.mockResolvedValue({ url: "https://cdn.example.test/image.png", key: "image" })
    mocks.loadDocument.mockResolvedValue({ ok: false, reason: "not-found" })
    mocks.saveDocument.mockResolvedValue({ version: 1 })
  })

  afterEach(() => {
    for (const service of services.splice(0)) service.dispose()
    for (const unbind of unbinders.splice(0)) unbind()
  })

  function service(port = makePort()) {
    const created = createFileToolService(port)
    services.push(created)
    return created
  }

  it("rejects invalid and empty base64 before invoking the import pipeline", async () => {
    const tools = service()
    const invalid = await tools.execute("previewDocumentImport", { filename: "report.pdf", bytesBase64: "%%" }) as { success: boolean }
    const empty = await tools.execute("previewDocumentImport", { filename: "report.pdf", bytesBase64: "" }) as { success: boolean }

    expect(invalid.success).toBe(false)
    expect(empty.success).toBe(false)
    expect(mocks.runImportPipeline).not.toHaveBeenCalled()
  })

  it("releases and rejects a preview when the account changes during extraction", async () => {
    const tools = service()
    const pipeline = importPipeline()
    let resolvePipeline!: (value: ReturnType<typeof importPipeline>) => void
    mocks.runImportPipeline.mockReturnValueOnce(new Promise((resolve) => { resolvePipeline = resolve }))

    const pending = tools.execute("previewDocumentImport", {
      filename: "report.pdf",
      bytesBase64: "cGRm",
    }) as Promise<{ success: boolean; reviewId?: string }>
    await vi.waitFor(() => expect(mocks.runImportPipeline).toHaveBeenCalledOnce())
    mocks.authIdentity = "owner-b"
    resolvePipeline(pipeline)

    const result = await pending
    expect(result).toMatchObject({ success: false })
    expect(result).not.toHaveProperty("reviewId")
    expect(mocks.releaseImportPreviews).toHaveBeenCalledWith(pipeline.review.result.items)
  })

  it("keeps the saved import identity when cancellation arrives after commit completes", async () => {
    const port = makePort()
    const tools = service(port)
    const reviewId = await preview(tools)
    let resolveCommit!: (result: { draftId: string; version: number; nodeCount: number }) => void
    mocks.commitImportReview.mockReturnValue(new Promise((resolve) => { resolveCommit = resolve }))
    const controller = new AbortController()

    const pending = tools.execute("commitDocumentImport", { reviewId }, controller.signal) as Promise<{
      success: boolean
      saved?: boolean
      opened?: boolean
      documentId?: string
      nodeCount?: number
      error?: { code: string }
    }>
    await vi.waitFor(() => expect(mocks.commitImportReview).toHaveBeenCalledOnce())
    controller.abort()
    resolveCommit({ draftId: reviewId, version: 1, nodeCount: 2 })

    await expect(pending).resolves.toMatchObject({
      success: false,
      saved: true,
      opened: false,
      documentId: reviewId,
      nodeCount: 2,
      error: { code: "CANCELLED" },
    })
    expect(port.openDocument).not.toHaveBeenCalled()
  })

  it("reports the deterministic saved identity when work throws after the save acknowledgement", async () => {
    const port = makePort()
    const tools = service(port)
    const reviewId = await preview(tools)
    const document = {
      version: 2 as const,
      schemaRevision: 2 as const,
      id: reviewId,
      title: "Report",
      content: [{ id: "node-1", type: "p", children: [{ text: "Paragraph" }] }],
      variables: [],
      publishing: {},
      createdAt: "2026-10-11T00:00:00.000Z",
      updatedAt: "2026-10-11T00:00:00.000Z",
    }
    mocks.commitImportReview.mockImplementationOnce(async (_pipeline, _items, options) => {
      await options.saveRemote(document)
      throw new Error("The pipeline failed after storage acknowledged the write")
    })

    await expect(tools.execute("commitDocumentImport", { reviewId })).resolves.toMatchObject({
      success: false,
      saved: true,
      opened: false,
      documentId: reviewId,
      nodeCount: 1,
      error: { message: expect.stringContaining("after storage acknowledged") },
    })
    expect(mocks.saveDocument).toHaveBeenCalledWith(document, { mutationId: reviewId, signal: expect.any(AbortSignal) })
    expect(port.openDocument).not.toHaveBeenCalled()
  })

  it("freezes the import selection after a failed commit retry", async () => {
    const tools = service()
    const reviewId = await preview(tools)
    mocks.commitImportReview.mockRejectedValueOnce(new Error("storage unavailable"))

    const first = await tools.execute("commitDocumentImport", { reviewId, selectedItemIndexes: [0] }) as { success: boolean }
    const retryWithDifferentItems = await tools.execute("commitDocumentImport", { reviewId, selectedItemIndexes: [1] }) as { success: boolean; error?: { message: string } }

    expect(first.success).toBe(false)
    expect(retryWithDifferentItems).toMatchObject({ success: false, error: { message: expect.stringContaining("different selection") } })
    expect(mocks.commitImportReview).toHaveBeenCalledOnce()
  })

  it("uses a UUID upload key and rejects a result when the live revision changed during upload", async () => {
    const tools = service()
    const read: DocumentToolRead = {
      documentId: "doc-current",
      revision: "revision-1",
      snapshot: { content: [], title: "Image target", publishing: {}, variables: [] },
      writable: true,
    }
    const port: DocumentToolPort = {
      read: vi.fn(() => read),
      apply: vi.fn(),
      save: vi.fn(async () => ({ success: true })),
      compile: vi.fn(async () => ({ success: true, diagnostics: [] })),
    }
    unbinders.push(agentRuntime.bindEditor({ port, service: {} as never, isCurrent: () => true }))
    let resolveUpload!: (result: { url: string; key: string }) => void
    mocks.uploadBlob.mockImplementation((key: string) => {
      expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
      return new Promise((resolve) => { resolveUpload = resolve })
    })

    const pending = tools.execute("uploadDocumentImage", {
      filename: "image.png",
      bytesBase64: "aGVsbG8=",
      documentId: "doc-current",
      expectedRevision: "revision-1",
    }) as Promise<{ success: boolean; error?: { message: string } }>
    await vi.waitFor(() => expect(mocks.uploadBlob).toHaveBeenCalledOnce())
    expect(mocks.uploadBlob).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(File),
      expect.objectContaining({ type: "draft-image", draftId: "doc-current", compress: true, signal: expect.any(AbortSignal) }),
    )
    read.revision = "revision-2"
    resolveUpload({ url: "https://cdn.example.test/image.png", key: "image" })

    await expect(pending).resolves.toMatchObject({ success: false, error: { message: expect.stringContaining("document changed") } })
  })
})
