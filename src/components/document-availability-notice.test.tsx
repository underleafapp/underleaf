import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { createPlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useDocumentAutosave } from "@/editor/document/use-document"
import { clearDocumentSwitchFlush } from "@/editor/document/document-switch-lifecycle"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, type UnderleafDocument } from "@/editor/document/schema"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { resolveDraftConflict } from "@/editor/document/repository"
import { discardUnavailableDocumentAndNavigate } from "@/editor/document/recover-unavailable-document"
import { DocumentAvailabilityNotice } from "./document-availability-notice"

vi.mock("@/editor/document/repository", async () => {
  const actual = await vi.importActual<typeof import("@/editor/document/repository")>("@/editor/document/repository")
  return { ...actual, resolveDraftConflict: vi.fn() }
})

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const resolveConflictMock = vi.mocked(resolveDraftConflict)
const documentId = "unavailable-draft"
const localDocument: UnderleafDocument = {
  version: 2,
  schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
  id: documentId,
  title: "Live title",
  content: [{ id: "live-node", type: "p", children: [{ text: "Unsaved Plate content" }] }],
  variables: [],
  publishing: {},
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-02T00:00:00.000Z",
}

function createEditor() {
  return createPlateEditor({ value: localDocument.content as unknown as Value })
}

function mountUnavailableNotice(options?: { onSaveCopy?: (draftId: string) => void; onLeave?: () => Promise<void> }) {
  const editor = createEditor()
  const owner = renderHook(() => useDocumentAutosave(editor))
  const onExport = vi.fn()
  const onSaveCopy = options?.onSaveCopy ?? vi.fn()
  const onLeave = options?.onLeave ?? vi.fn().mockResolvedValue(undefined)
  const view = render(<DocumentAvailabilityNotice onExport={onExport} onSaveCopy={onSaveCopy} onLeave={onLeave} />)
  return { ...owner, ...view, editor, onExport, onSaveCopy, onLeave }
}

beforeEach(() => {
  resetDocumentStore()
  useDocumentStore.setState({
    isLoaded: true,
    id: documentId,
    title: localDocument.title,
    createdAt: localDocument.createdAt,
    cloudVersion: 7,
    globalRevision: 5,
    savedRevision: 2,
    saveStatus: "conflict",
    remoteAvailability: "deleted",
  })
  resolveConflictMock.mockReset()
})

afterEach(() => {
  cleanup()
  clearDocumentSwitchFlush(documentId)
  resetDocumentStore()
})

describe("unavailable document recovery", () => {
  it("keeps the notice out of normal editing", () => {
    useDocumentStore.getState().setRemoteAvailability("available")
    render(<DocumentAvailabilityNotice onExport={vi.fn()} onSaveCopy={vi.fn()} onLeave={vi.fn()} />)
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("forks the live Plate capture, acknowledges that exact revision, and hands off navigation", async () => {
    const onSaveCopy = vi.fn()
    const { editor } = mountUnavailableNotice({ onSaveCopy })
    const forked: UnderleafDocument = { ...localDocument, id: "saved-fork", title: "Live title (local copy)" }
    resolveConflictMock.mockResolvedValue({ type: "forked", document: forked, version: 1 })

    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }))
    await waitFor(() => expect(onSaveCopy).toHaveBeenCalledWith("saved-fork"))

    expect(resolveConflictMock).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId,
        localRevision: 5,
        local: expect.objectContaining({ title: "Live title", content: editor.children }),
      }),
      { type: "fork" },
    )
    expect(useDocumentStore.getState()).toMatchObject({
      id: documentId,
      globalRevision: 5,
      savedRevision: 5,
      saveStatus: "saved",
      remoteAvailability: "deleted",
    })
  })

  it("does not navigate or acknowledge a newer revision after an async fork", async () => {
    let finishFork!: (result: Awaited<ReturnType<typeof resolveDraftConflict>>) => void
    resolveConflictMock.mockReturnValue(new Promise<Awaited<ReturnType<typeof resolveDraftConflict>>>(resolve => { finishFork = resolve }))
    const onSaveCopy = vi.fn()
    const { editor } = mountUnavailableNotice({ onSaveCopy })

    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }))
    await waitFor(() => expect(resolveConflictMock).toHaveBeenCalled())
    act(() => useDocumentStore.getState().setTitle("Changed during recovery"))
    await act(async () => {
      finishFork({ type: "forked", document: { ...localDocument, id: "saved-fork" }, version: 1 })
    })

    expect(onSaveCopy).not.toHaveBeenCalled()
    expect(useDocumentStore.getState()).toMatchObject({ globalRevision: 6, savedRevision: 2 })
    expect(screen.getByRole("alert")).toHaveTextContent("copy of the captured version was saved")
    expect(editor.children).toEqual(localDocument.content)
  })

  it("does not navigate after an async fork if document identity changed", async () => {
    let finishFork!: (result: Awaited<ReturnType<typeof resolveDraftConflict>>) => void
    resolveConflictMock.mockReturnValue(new Promise<Awaited<ReturnType<typeof resolveDraftConflict>>>(resolve => { finishFork = resolve }))
    const onSaveCopy = vi.fn()
    mountUnavailableNotice({ onSaveCopy })

    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }))
    await waitFor(() => expect(resolveConflictMock).toHaveBeenCalled())
    act(() => useDocumentStore.setState({ id: "different-document" }))
    await act(async () => {
      finishFork({ type: "forked", document: { ...localDocument, id: "saved-fork" }, version: 1 })
    })

    expect(onSaveCopy).not.toHaveBeenCalled()
    expect(useDocumentStore.getState()).toMatchObject({ id: "different-document", savedRevision: 2 })
    expect(screen.getByRole("alert")).toHaveTextContent("The current document remains open")
  })

  it("shows storage failures and keeps the unsaved revision available", async () => {
    resolveConflictMock.mockRejectedValue(new Error("The copy could not be written"))
    const { onSaveCopy } = mountUnavailableNotice()

    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The copy could not be written")
    expect(onSaveCopy).not.toHaveBeenCalled()
    expect(useDocumentStore.getState()).toMatchObject({ globalRevision: 5, savedRevision: 2 })
  })

  it("requires explicit confirmation before leaving dirty unavailable content", async () => {
    const onLeave = vi.fn().mockResolvedValue(undefined)
    mountUnavailableNotice({ onLeave })

    fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }))
    expect(screen.getByRole("dialog")).toHaveTextContent("Leaving will discard the unsaved changes in this tab")
    expect(onLeave).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Leave and discard changes" }))
    await waitFor(() => expect(onLeave).toHaveBeenCalledOnce())
  })

  it("does not reopen an old discard dialog after the document is restored and trashed again", () => {
    mountUnavailableNotice()
    fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    act(() => useDocumentStore.getState().setRemoteAvailability("available"))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    act(() => useDocumentStore.getState().setRemoteAvailability("trashed"))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Leave without saving" })).toBeInTheDocument()
  })

  it("acknowledges the confirmed discard before handing off navigation", async () => {
    const owner = renderHook(() => useDocumentAutosave(createEditor()))
    const navigateHome = vi.fn()
    await act(async () => {
      await discardUnavailableDocumentAndNavigate({
        documentId,
        discardPendingChanges: owner.result.current.discardPendingChanges,
        navigateHome,
      })
    })

    expect(useDocumentStore.getState()).toMatchObject({ globalRevision: 5, savedRevision: 5 })
    expect(navigateHome).toHaveBeenCalledOnce()
  })

  it.each(["trashed", "deleted"] as const)("explains %s and retains export", availability => {
    useDocumentStore.getState().setRemoteAvailability(availability)
    const onExport = vi.fn()
    render(<DocumentAvailabilityNotice onExport={onExport} onSaveCopy={vi.fn()} onLeave={vi.fn()} />)
    expect(screen.getByRole("status")).toHaveTextContent("Your open content is preserved in this tab")
    fireEvent.click(screen.getByRole("button", { name: "Export a copy" }))
    expect(onExport).toHaveBeenCalledOnce()
  })
})
