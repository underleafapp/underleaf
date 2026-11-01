import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createPlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { DocumentVersionSnapshot } from "@/editor/document/snapshot-repository"
import { RestoreSnapshotError } from "@/editor/document/restore-snapshot"
import { VersionHistoryDialog } from "./version-history-dialog"

const { loadMock, restoreMock, toastMock } = vi.hoisted(() => ({
  loadMock: vi.fn(),
  restoreMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("@/editor/document/storage", () => ({
  getDocumentSnapshotKey: (filePath: string | null, id: string | null) => filePath || id || "",
  loadDocumentSnapshots: loadMock,
}))
vi.mock("@/editor/document/restore-snapshot", async () => {
  const actual = await vi.importActual<typeof import("@/editor/document/restore-snapshot")>("@/editor/document/restore-snapshot")
  return { ...actual, restoreSnapshot: restoreMock }
})
vi.mock("@/editor/create-editor", () => ({
  useUnderleafEditor: (options: { value: never }) => createPlateEditor({ value: options.value }),
}))
vi.mock("sonner", () => ({ toast: toastMock }))

const node = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const snap = (id: string, timestamp: number, extra: Partial<DocumentVersionSnapshot> = {}): DocumentVersionSnapshot => ({
  id,
  draftId: "doc-1",
  timestamp,
  title: `Title ${id}`,
  nodeCount: 1,
  type: "auto_save",
  data: { content: [node(`n-${id}`, `body ${id}`)] as never, title: `Title ${id}`, publishing: {}, variables: [] },
  ...extra,
})

const editor = createPlateEditor({ value: [node("cur", "current")] as never })

function renderDialog(onOpenChange = vi.fn()) {
  render(<VersionHistoryDialog editor={editor} documentId="doc-1" open onOpenChange={onOpenChange} />)
  return onOpenChange
}

beforeEach(() => {
  loadMock.mockReset()
  restoreMock.mockReset()
  toastMock.success.mockReset()
  resetDocumentStore()
  useDocumentStore.setState({ id: "doc-1" })
})

describe("VersionHistoryDialog", () => {
  it("shows a loading state while versions load", () => {
    loadMock.mockReturnValue(new Promise(() => {}))
    renderDialog()
    expect(screen.getByRole("status")).toHaveTextContent("Loading versions")
  })

  it("shows an empty state", async () => {
    loadMock.mockResolvedValue([])
    renderDialog()
    expect(await screen.findByText(/No saved versions yet/)).toBeInTheDocument()
  })

  it("shows an error state and retries", async () => {
    loadMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([snap("a", Date.now())])
    renderDialog()
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load version history")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Title a")).toBeInTheDocument()
  })

  it("lists versions newest first with label, title, block count and absolute time on hover", async () => {
    const now = Date.now()
    loadMock.mockResolvedValue([
      snap("old", now - 3 * 3_600_000),
      snap("new", now - 60_000, { type: "manual_save", label: "Before restore", nodeCount: 3 }),
    ])
    renderDialog()
    await screen.findByText("Title new")
    const items = screen.getAllByRole("listitem")
    expect(items[0]).toHaveTextContent("Title new")
    expect(items[0]).toHaveTextContent("Before restore")
    expect(items[0]).toHaveTextContent("3 blocks")
    expect(items[0]).toHaveTextContent("1 minute ago")
    expect(items[1]).toHaveTextContent("Title old")
    expect(items[1]).toHaveTextContent("Autosave")
    expect(items[0].querySelector("time")).toHaveAttribute("title", new Date(now - 60_000).toLocaleString())
  })

  it("previews a selected version read-only and restores only after confirmation", async () => {
    loadMock.mockResolvedValue([snap("a", Date.now())])
    restoreMock.mockResolvedValue(undefined)
    const onOpenChange = renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title a/ }))
    expect(await screen.findByText("body a")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }))
    expect(restoreMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }))
    await waitFor(() => expect(restoreMock).toHaveBeenCalledTimes(1))
    expect(restoreMock.mock.calls[0][1].id).toBe("a")
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("shows the restore error and keeps the dialog open", async () => {
    loadMock.mockResolvedValue([snap("a", Date.now())])
    restoreMock.mockRejectedValue(new RestoreSnapshotError("corrupted", "This version is corrupted and cannot be restored."))
    const onOpenChange = renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title a/ }))
    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }))
    expect(await screen.findByText(/corrupted and cannot be restored/)).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("flags a corrupted snapshot and disables restore", async () => {
    const bad = snap("bad", Date.now())
    bad.data = { ...bad.data, content: [{ type: "p" }] as never }
    loadMock.mockResolvedValue([bad])
    renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title bad/ }))
    expect(screen.getByText(/corrupted and cannot be previewed/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled()
  })
})
