import { beforeEach, describe, expect, it, vi } from "vitest"

import { resetDocumentStore, useDocumentStore } from "./store"
import { renameDraft } from "./repository"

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
})
