import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  listMetas: vi.fn(),
  duplicateDraft: vi.fn(),
  flushDocumentBeforeSwitch: vi.fn(),
  invalidateQueries: vi.fn(),
  exportLiveDocument: vi.fn(),
  desktop: false,
  documentState: {
    id: "",
    filePath: null as string | null,
    errorReason: null as string | null,
  },
}))

vi.mock("@/editor/document/storage", () => ({
  documentRepository: {
    load: mocks.load,
    save: mocks.save,
    listMetas: mocks.listMetas,
  },
}))
vi.mock("@/editor/document/repository", () => ({ duplicateDraft: mocks.duplicateDraft }))
vi.mock("@/editor/document/document-switch-lifecycle", () => ({ flushDocumentBeforeSwitch: mocks.flushDocumentBeforeSwitch }))
vi.mock("@/editor/document/store", () => ({ useDocumentStore: { getState: () => mocks.documentState } }))
vi.mock("@/lib/query-client", () => ({ queryClient: { invalidateQueries: mocks.invalidateQueries } }))
vi.mock("./editor-export", () => ({ exportLiveDocument: mocks.exportLiveDocument }))
vi.mock("@/lib/desktop-env", () => ({ isDesktop: () => mocks.desktop }))

import type { UnderleafDocument } from "@/editor/document/schema"
import { buildApplicationDocument } from "./application-port"
import { createApplicationToolPort } from "./application-adapter"
import { agentRuntime } from "./runtime"
import type { DocumentToolPort, DocumentToolRead } from "./types"

describe("application workflow adapter", () => {
  const unbinders: Array<() => void> = []

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.desktop = false
    Object.assign(mocks.documentState, { id: "", filePath: null, errorReason: null })
    mocks.load.mockResolvedValue({ ok: false, reason: "not-found" })
    mocks.listMetas.mockResolvedValue([])
    mocks.save.mockResolvedValue({ version: 1 })
    mocks.flushDocumentBeforeSwitch.mockResolvedValue(true)
  })

  afterEach(() => {
    for (const unbind of unbinders.splice(0)) unbind()
  })

  function bindEditor(documentId: string): () => void {
    const read: DocumentToolRead = {
      documentId,
      revision: "revision-1",
      snapshot: { content: [], title: "Current", publishing: {}, variables: [] } as never,
      writable: true,
    }
    const port: DocumentToolPort = {
      read: () => read,
      apply: () => undefined,
      save: async () => ({ success: true }),
      compile: async () => ({ success: true, diagnostics: [] }),
    }
    const unbind = agentRuntime.bindEditor({ port, service: {} as never, isCurrent: () => true })
    unbinders.push(unbind)
    return unbind
  }

  async function document(input: { operationId: string; title: string }) {
    return buildApplicationDocument({
      operationId: input.operationId,
      title: input.title,
      content: [{ type: "p", children: [{ text: "Content" }] }],
    }, "2026-10-11T00:00:00.000Z")
  }

  it("reuses an equivalent existing creation without writing it again", async () => {
    const created = await document({ operationId: "stable-create", title: "Existing" })
    mocks.load.mockResolvedValue({ ok: true, document: created, cloudVersion: 2 })
    const port = createApplicationToolPort(async () => undefined)

    await expect(port.createDocument(created, "stable-create")).resolves.toEqual({ documentId: created.id })
    expect(mocks.load).toHaveBeenCalledWith(created.id, { signal: undefined, retryNotFound: true })
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("rejects a conflicting existing creation without overwriting it", async () => {
    const requested = await document({ operationId: "stable-create", title: "Requested" })
    const existing: UnderleafDocument = { ...requested, title: "Other document" }
    mocks.load.mockResolvedValue({ ok: true, document: existing, cloudVersion: 2 })
    const port = createApplicationToolPort(async () => undefined)

    await expect(port.createDocument(requested, "stable-create")).rejects.toThrow(/different document/)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("reuses a desktop creation found by native file path after a page restart", async () => {
    const created = await document({ operationId: "stable-create", title: "Existing native file" })
    const filePath = "/Users/test/Documents/Existing native file.underleaf"
    mocks.desktop = true
    mocks.listMetas.mockResolvedValue([{ id: filePath }])
    mocks.load
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })
      .mockResolvedValueOnce({ ok: true, document: created, filePath, cloudVersion: 1 })
    const port = createApplicationToolPort(async () => undefined)

    await expect(port.createDocument(created, "stable-create")).resolves.toEqual({ documentId: filePath })
    expect(mocks.load).toHaveBeenNthCalledWith(1, created.id, { signal: undefined, retryNotFound: true })
    expect(mocks.listMetas).toHaveBeenCalledOnce()
    expect(mocks.load).toHaveBeenNthCalledWith(2, filePath, { signal: undefined, observe: false })
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("does not navigate when the current document fails its save barrier", async () => {
    Object.assign(mocks.documentState, { id: "dirty-document" })
    mocks.flushDocumentBeforeSwitch.mockResolvedValue(false)
    const navigate = vi.fn(async () => undefined)
    const port = createApplicationToolPort(navigate)

    await expect(port.openDocument("target-document")).rejects.toThrow(/could not be saved/)
    expect(mocks.flushDocumentBeforeSwitch).toHaveBeenCalledWith("dirty-document")
    expect(navigate).not.toHaveBeenCalled()
  })

  it("confirms a desktop document by its route path when the native id is a UUID", async () => {
    const filePath = "/Users/test/Documents/report.underleaf"
    mocks.desktop = true
    Object.assign(mocks.documentState, { id: "native-document-uuid", filePath })
    bindEditor("native-document-uuid")
    const navigate = vi.fn(async () => undefined)
    const port = createApplicationToolPort(navigate)

    await expect(port.openDocument(filePath)).resolves.toEqual({ success: true, documentId: filePath })
    expect(navigate).toHaveBeenCalledWith(filePath)
  })

  it("resolves a desktop native UUID to its file path before navigating", async () => {
    const current = await document({ operationId: "current-document", title: "Current" })
    const target = await document({ operationId: "target-document", title: "Target" })
    const currentPath = "/Users/test/Documents/Current.underleaf"
    const targetPath = "/Users/test/Documents/Target.underleaf"
    mocks.desktop = true
    Object.assign(mocks.documentState, { id: current.id, filePath: currentPath })
    let unbindCurrent = bindEditor(current.id)
    mocks.listMetas.mockResolvedValue([{ id: targetPath }])
    mocks.load.mockResolvedValue({ ok: true, document: target, filePath: targetPath, cloudVersion: 1 })
    const navigate = vi.fn(async (routeId: string) => {
      expect(routeId).toBe(targetPath)
      Object.assign(mocks.documentState, { id: target.id, filePath: targetPath })
      unbindCurrent()
      unbindCurrent = bindEditor(target.id)
    })
    const port = createApplicationToolPort(navigate)

    await expect(port.openDocument(target.id)).resolves.toEqual({ success: true, documentId: target.id })
    expect(mocks.listMetas).toHaveBeenCalledOnce()
    expect(mocks.load).toHaveBeenCalledWith(targetPath, { signal: undefined, observe: false })
    expect(navigate).toHaveBeenCalledWith(targetPath)
  })
})
