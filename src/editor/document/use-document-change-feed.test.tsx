import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPlateEditor, ParagraphPlugin } from "platejs/react"
import type { ChangeFeedPage } from "@underleaf/contracts/agent/change-feed"
import { useAuthStore } from "@/lib/auth-store"
import { ApiError } from "@/lib/api-client"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "./schema"
import { resetDocumentStore, useDocumentStore } from "./store"
import { useDocumentChangeFeed } from "./use-document-change-feed"

const ports = vi.hoisted(() => ({
  read: vi.fn(),
  subscribe: vi.fn(),
  resume: vi.fn(),
}))
vi.mock("@/features/change-feed/client", () => ({ changeFeed: { subscribe: ports.subscribe, resume: ports.resume } }))
vi.mock("@/lib/api-client", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/api-client")>(), apiRequestParsed: ports.read }))

const baseline = UNDERLEAF_DOCUMENT_SCHEMA.parse({
  version: 2, schemaRevision: 2, id: "draft", title: "Local recovery",
  content: [{ id: "paragraph", type: "p", children: [{ text: "Preserved native content" }] }],
  createdAt: "2026-10-11", updatedAt: "2026-10-11",
})
const previousUser = useAuthStore.getState().user
let pageListener: ((page: ChangeFeedPage) => Promise<void>) | undefined

beforeEach(() => {
  vi.clearAllMocks()
  resetDocumentStore()
  useDocumentStore.setState({ id: "draft", isLoaded: true, title: baseline.title, cloudVersion: 1, saveStatus: "saved" })
  useAuthStore.setState({ user: { id: "account", name: "Acceptance", email: "acceptance@example.test", avatar_url: null, plan: "free" } })
  ports.subscribe.mockImplementation((_account, listener) => { pageListener = listener; return () => { pageListener = undefined } })
  ports.read.mockResolvedValue({ ...baseline, _version: 1 })
})
afterEach(() => { resetDocumentStore(); useAuthStore.setState({ user: previousUser }); pageListener = undefined })

async function metadata(trashed: boolean, documentId = "draft") {
  if (!pageListener) throw new Error("Document feed did not subscribe")
  await act(async () => pageListener?.(metadataPage(trashed, documentId)))
}
function metadataPage(trashed: boolean, documentId = "draft"): ChangeFeedPage {
  return {
    changes: [{ cursor: "1", id: "event", type: "document.metadata_updated", occurredAt: 1, actor: { type: "agent", userId: "account" }, documentId, metadata: { trashed } }],
    nextCursor: "1", hasMore: false, resetRequired: false,
  }
}

describe("open document metadata reconciliation", () => {
  it("preserves local content and blocks saves when an expired cursor resolves to a missing draft", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    useDocumentStore.setState({ globalRevision: 2, savedRevision: 1 })
    ports.read.mockRejectedValue(new ApiError("Draft not found", 404))
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => false }))
    await act(async () => pageListener?.({ changes: [], nextCursor: "100", hasMore: false, resetRequired: true }))
    expect(useDocumentStore.getState()).toMatchObject({ remoteAvailability: "deleted", saveStatus: "conflict", errorReason: null, globalRevision: 2, savedRevision: 1 })
    expect(editor.children).toEqual(baseline.content)
    await act(async () => pageListener?.({ changes: [], nextCursor: "100", hasMore: false, resetRequired: false }))
    expect(ports.read).toHaveBeenCalledTimes(3)
    unmount()
  })
  it("retries a transient missing read without locking a healthy open document", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    ports.read.mockRejectedValueOnce(new ApiError("Draft not readable yet", 404))
    ports.read.mockResolvedValueOnce({ ...baseline, _version: 2, title: "Committed agent edit" })
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => false }))
    await act(async () => pageListener?.({
      changes: [{ cursor: "2", id: "saved-event", type: "document.saved", occurredAt: 2, actor: { type: "agent", userId: "account" }, documentId: "draft", serverVersion: 2 }],
      nextCursor: "2", hasMore: false, resetRequired: false,
    }))
    expect(ports.read).toHaveBeenCalledTimes(2)
    expect(useDocumentStore.getState()).toMatchObject({ remoteAvailability: "available", cloudVersion: 2, title: "Committed agent edit" })
    unmount()
  })
  it("handles versionless trash and restore events without losing the open native value", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => true }))
    await metadata(true)
    expect(useDocumentStore.getState()).toMatchObject({ remoteAvailability: "trashed", saveStatus: "conflict", errorReason: null })
    expect(editor.children).toEqual(baseline.content)
    expect(ports.read).not.toHaveBeenCalled()
    await metadata(false)
    expect(useDocumentStore.getState().remoteAvailability).toBe("trashed")
    expect(editor.children).toEqual(baseline.content)
    unmount()
  })
  it("releases a restored document only after its authoritative read completes", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => false }))
    await metadata(true)
    let finish: (document: unknown) => void = () => { throw new Error("Read did not start") }
    ports.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => {
      if (!pageListener) throw new Error("Document feed did not subscribe")
      const pending = pageListener(metadataPage(false))
      expect(useDocumentStore.getState().remoteAvailability).toBe("trashed")
      finish({ ...baseline, _version: 1 }); await pending
    })
    expect(useDocumentStore.getState()).toMatchObject({ remoteAvailability: "available", saveStatus: "saved" })
    unmount()
  })
  it("recovers trash metadata after feed retention and retries a stale restore read", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    ports.read.mockResolvedValueOnce({ ...baseline, _version: 1, trashed: true })
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => false }))
    await act(async () => pageListener?.({ changes: [], nextCursor: "100", hasMore: false, resetRequired: true }))
    expect(useDocumentStore.getState().remoteAvailability).toBe("trashed")
    ports.read.mockResolvedValueOnce({ ...baseline, _version: 1, trashed: true })
    await metadata(false)
    expect(useDocumentStore.getState().remoteAvailability).toBe("trashed")
    ports.read.mockResolvedValueOnce({ ...baseline, _version: 1, trashed: false })
    await act(async () => pageListener?.({ changes: [], nextCursor: "101", hasMore: false, resetRequired: false }))
    expect(useDocumentStore.getState().remoteAvailability).toBe("available")
    expect(editor.children).toEqual(baseline.content)
    unmount()
  })
  it("ignores another document's trash metadata", async () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: baseline.content })
    const { unmount } = renderHook(() => useDocumentChangeFeed(editor, { currentDocument: () => baseline, isSaveInFlight: () => true }))
    await metadata(true, "another-document")
    expect(useDocumentStore.getState().remoteAvailability).toBe("available")
    unmount()
  })
})
