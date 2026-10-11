import { beforeEach, describe, expect, it, vi } from "vitest"

import { resetDocumentStore, useDocumentStore } from "./store"
import { duplicateDraft, renameDraft } from "./repository"
import { clearDocumentSwitchFlush, registerDocumentSwitchFlush } from "./document-switch-lifecycle"

const document = {
  version: 2,
  schemaRevision: 2,
  id: "doc-rename",
  title: "Before rename",
  content: [{ id: "rename-node", type: "p", children: [{ text: "Body" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } })
}

describe("renameDraft", () => {
  beforeEach(() => {
    clearDocumentSwitchFlush(document.id)
    clearDocumentSwitchFlush("native-document-uuid")
    resetDocumentStore()
    useDocumentStore.setState({
      id: document.id,
      title: document.title,
      cloudVersion: 7,
      globalRevision: 4,
      savedRevision: 4,
      saveStatus: "saved",
    })
  })

  it("defers an active rename to the full-document autosave without acknowledging existing edits", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    useDocumentStore.setState({ globalRevision: 6, savedRevision: 4, saveStatus: "idle" })
    registerDocumentSwitchFlush(document.id, async () => true)

    await renameDraft(document.id, "Renamed")

    expect(useDocumentStore.getState()).toMatchObject({
      title: "Renamed",
      cloudVersion: 7,
      globalRevision: 7,
      savedRevision: 4,
      saveStatus: "idle",
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("keeps a native file rename on the active document instead of creating a new file", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    useDocumentStore.setState({
      id: "native-document-uuid",
      filePath: "/Documents/report.underleaf",
    })
    registerDocumentSwitchFlush("native-document-uuid", async () => true)

    await renameDraft("/Documents/report.underleaf", "Renamed native document")

    expect(useDocumentStore.getState().title).toBe("Renamed native document")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("persists an inactive draft directly", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ...document, _version: 7 }))
      .mockResolvedValueOnce(jsonResponse({ success: true, version: 8 }))
    vi.stubGlobal("fetch", fetchMock)
    useDocumentStore.setState({ id: "another-draft" })

    await renameDraft(document.id, "Renamed")

    const put = fetchMock.mock.calls[1]?.[1] as RequestInit
    expect(JSON.parse(String(put.body))).toMatchObject({ title: "Renamed", clientVersion: 7 })
  })

  it("persists a last-opened draft after its editor persistence owner unmounts", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ...document, _version: 7 }))
      .mockResolvedValueOnce(jsonResponse({ success: true, version: 8 }))
    vi.stubGlobal("fetch", fetchMock)
    useDocumentStore.setState({ id: document.id, title: document.title })

    await renameDraft(document.id, "Renamed from Home")

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const put = fetchMock.mock.calls[1]?.[1] as RequestInit
    expect(JSON.parse(String(put.body))).toMatchObject({ title: "Renamed from Home", clientVersion: 7 })
  })

  it("does not create a duplicate when cancellation arrives during the current save barrier", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    let finishFlush!: (saved: boolean) => void
    const flush = vi.fn(() => new Promise<boolean>((resolve) => { finishFlush = resolve }))
    registerDocumentSwitchFlush(document.id, flush)
    const controller = new AbortController()
    const pending = duplicateDraft(document.id, { signal: controller.signal })
    await vi.waitFor(() => expect(flush).toHaveBeenCalledOnce())
    controller.abort()
    finishFlush(true)
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
    expect(fetchMock).not.toHaveBeenCalled()
    clearDocumentSwitchFlush(document.id)
  })
})
