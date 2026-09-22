import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { PlateEditor } from "platejs/react"

import { createDocumentConflict } from "@/editor/document/document-conflict"
import { useDocumentStore, resetDocumentStore } from "@/editor/document/store"
import { resolveDraftConflict } from "@/editor/document/repository"
import { DocumentConflictDialog } from "./document-conflict-dialog"

vi.mock("@/editor/document/repository", async () => {
  const actual = await vi.importActual<typeof import("@/editor/document/repository")>("@/editor/document/repository")
  return {
    ...actual,
    documentConflictCommands: {
      reload: () => ({ type: "reload" }),
      fork: () => ({ type: "fork" }),
      overwriteIfCurrent: (expectedVersion: number) => ({ type: "overwrite-if-current", expectedVersion }),
    },
    resolveDraftConflict: vi.fn(),
  }
})

vi.mock("@/editor/document/storage", () => ({
  loadDocumentV2: vi.fn(),
}))

vi.mock("@/editor/export/markdown", () => ({
  plateToMarkdown: vi.fn(() => "local markdown"),
}))

vi.mock("@/lib/clipboard", () => ({
  copyText: vi.fn().mockResolvedValue(true),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const resolveConflictMock = vi.mocked(resolveDraftConflict)

const local = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "draft-original",
  title: "Local work",
  content: [{ id: "local-node", type: "p", children: [{ text: "local" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T00:00:00.000Z",
}
const remote = { ...local, title: "Remote work" }
const conflict = createDocumentConflict({ local, remote, expectedVersion: 4, remoteVersion: 8 })
const editor = { children: local.content } as unknown as PlateEditor

function renderDialog() {
  return render(
    <DocumentConflictDialog
      editor={editor}
      documentId={local.id}
      open
      onOpenChange={vi.fn()}
      onReloadRemote={vi.fn()}
      onForkDraftIdChange={vi.fn()}
    />,
  )
}

describe("DocumentConflictDialog", () => {
  beforeEach(() => {
    resetDocumentStore()
    useDocumentStore.setState({
      id: local.id,
      title: local.title,
      publishing: {},
      variables: [],
      createdAt: local.createdAt,
      cloudVersion: 4,
      globalRevision: 7,
      savedRevision: 5,
      saveStatus: "conflict",
      documentConflict: conflict,
    })
    resolveConflictMock.mockReset()
  })

  it("hands a successful fork to the route callback without retrying the conflicted original", async () => {
    const onForkDraftIdChange = vi.fn()
    const latestContent = [{ id: "latest-node", type: "p", children: [{ text: "latest local edit" }] }]
    const latestEditor = { children: latestContent } as unknown as PlateEditor
    useDocumentStore.setState({ title: "Latest title", globalRevision: 9 })
    resolveConflictMock.mockResolvedValue({ type: "forked", document: { ...local, id: "draft-fork" }, version: 1, filePath: "/Documents/draft-fork.underleaf" })
    render(
      <DocumentConflictDialog
        editor={latestEditor}
        documentId={local.id}
        open
        onOpenChange={vi.fn()}
        onReloadRemote={vi.fn()}
        onForkDraftIdChange={onForkDraftIdChange}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Save local copy" }))
    await waitFor(() => expect(onForkDraftIdChange).toHaveBeenCalledWith("/Documents/draft-fork.underleaf"))
    expect(resolveConflictMock).toHaveBeenCalledWith(
      expect.objectContaining({
        local: expect.objectContaining({ title: "Latest title", content: latestContent }),
        localRevision: 9,
      }),
      { type: "fork" },
    )
    expect(useDocumentStore.getState()).toMatchObject({
      documentConflict: null,
      globalRevision: 9,
      savedRevision: 9,
      saveStatus: "saved",
    })
  })

  it("marks the current revision saved after a successful CAS overwrite", async () => {
    resolveConflictMock.mockResolvedValue({ type: "overwritten", document: local, version: 9 })
    renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "Overwrite remote" }))
    await waitFor(() => expect(useDocumentStore.getState().saveStatus).toBe("saved"))
    expect(useDocumentStore.getState()).toMatchObject({
      cloudVersion: 9,
      globalRevision: 7,
      savedRevision: 7,
      documentConflict: null,
    })
  })
})
