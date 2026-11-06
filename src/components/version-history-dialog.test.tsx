import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createPlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { DocumentVersionSnapshot } from "@/editor/document/snapshot-repository"
import { RestoreSnapshotError } from "@/editor/document/restore-snapshot"
import type { VersionHistoryItem } from "@/editor/document/version-history"
import { VersionHistoryDialog } from "./version-history-dialog"

const { loadMock, restoreMock, toastMock } = vi.hoisted(() => ({
  loadMock: vi.fn(),
  restoreMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("@/editor/document/version-history", () => ({
  loadVersionHistory: loadMock,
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

const item = (snapshot: DocumentVersionSnapshot, extra: Partial<VersionHistoryItem> = {}): VersionHistoryItem => ({
  id: snapshot.id,
  kind: "version",
  timestamp: snapshot.timestamp,
  name: snapshot.label ?? snapshot.title,
  load: async () => snapshot,
  ...extra,
})
const page = (...items: VersionHistoryItem[]) => ({ items })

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
    loadMock.mockResolvedValue(page())
    renderDialog()
    expect(await screen.findByText(/No saved versions yet/)).toBeInTheDocument()
  })

  it("shows an error state and retries", async () => {
    loadMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page(item(snap("a", Date.now()))))
    renderDialog()
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load version history")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Title a")).toBeInTheDocument()
  })

  it("lists versions with who made them, what changed and absolute time on hover", async () => {
    const now = Date.now()
    loadMock.mockResolvedValue(page(
      item(snap("v3", now - 60_000), { name: "Added 2 blocks", author: "Claude Code (agent)", detail: "Version 3", current: true }),
      item(snap("v2", now - 3 * 3_600_000), { name: "Edited", author: "You", detail: "Versions 1–2" }),
    ))
    renderDialog()
    await screen.findByText("Added 2 blocks")
    const items = screen.getAllByRole("listitem")
    expect(items[0]).toHaveTextContent("Claude Code (agent)")
    expect(items[0]).toHaveTextContent("Current")
    expect(items[0]).toHaveTextContent("1 minute ago")
    expect(items[1]).toHaveTextContent("Versions 1–2")
    expect(items[0].querySelector("time")).toHaveAttribute("title", new Date(now - 60_000).toLocaleString())
  })

  it("loads older versions on request", async () => {
    loadMock
      .mockResolvedValueOnce({ items: [item(snap("v9", Date.now()), { name: "Newest" })], nextCursor: "9" })
      .mockResolvedValueOnce(page(item(snap("v4", Date.now() - 86_400_000), { name: "Older" })))
    renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: "Show older versions" }))
    expect(await screen.findByText("Older")).toBeInTheDocument()
    expect(loadMock).toHaveBeenLastCalledWith("doc-1", "9")
  })

  it("does not offer to restore the current version", async () => {
    loadMock.mockResolvedValue(page(item(snap("v1", Date.now()), { current: true })))
    renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title v1/ }))
    expect(await screen.findByText("body v1")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled()
  })

  it("previews a selected version read-only and restores only after confirmation", async () => {
    loadMock.mockResolvedValue(page(item(snap("a", Date.now()))))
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
    loadMock.mockResolvedValue(page(item(snap("a", Date.now()))))
    restoreMock.mockRejectedValue(new RestoreSnapshotError("corrupted", "This version is corrupted and cannot be restored."))
    const onOpenChange = renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title a/ }))
    await screen.findByText("body a")
    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }))
    expect(await screen.findByText(/corrupted and cannot be restored/)).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("flags a corrupted snapshot and disables restore", async () => {
    const bad = snap("bad", Date.now())
    bad.data = { ...bad.data, content: [{ type: "p" }] as never }
    loadMock.mockResolvedValue(page(item(bad)))
    renderDialog()
    fireEvent.click(await screen.findByRole("button", { name: /Title bad/ }))
    expect(await screen.findByText(/corrupted and cannot be previewed/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled()
  })
})
