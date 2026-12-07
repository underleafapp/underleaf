import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createPlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { RestoreSnapshotError } from "@/editor/document/restore-snapshot"
import type { DocumentVersionSnapshot, VersionHistoryItem } from "@/editor/document/version-history"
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
type TestSnapshot = DocumentVersionSnapshot & { data: { content: unknown[]; title: string; publishing: object; variables: unknown[] } }
const snap = (id: string, timestamp: number): TestSnapshot => ({
  id,
  timestamp,
  data: { content: [node(`n-${id}`, `body ${id}`)], title: `Title ${id}`, publishing: {}, variables: [] },
})

const item = (snapshot: TestSnapshot, extra: Partial<VersionHistoryItem> = {}): VersionHistoryItem => ({
  id: snapshot.id,
  timestamp: snapshot.timestamp,
  name: snapshot.data.title,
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
    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument()
  })

  it("shows an error state and retries", async () => {
    loadMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page(item(snap("a", Date.now()))))
    renderDialog()
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load version history")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("button", { name: /Title a/ })).toBeInTheDocument()
  })

  it("groups versions by day and shows who made them, with the full time on hover", async () => {
    const now = Date.now()
    loadMock.mockResolvedValue(page(
      item(snap("v3", now - 60_000), { name: "Added 2 blocks", author: "Claude (agent)", current: true }),
      item(snap("v2", now - 2 * 86_400_000), { name: "Edited", author: "You" }),
    ))
    renderDialog()
    await screen.findByText("Current version")
    expect(screen.getByRole("region", { name: "Today" })).toHaveTextContent("Claude (agent)")
    expect(screen.getAllByRole("region")).toHaveLength(2)
    expect(screen.getByRole("button", { name: /Edited/ })).toHaveTextContent("You")
    const time = screen.getByRole("region", { name: "Today" }).querySelector("time")
    expect(time).toHaveAttribute("title", new Date(now - 60_000).toLocaleString())
  })

  it("marks named checkpoints", async () => {
    loadMock.mockResolvedValue(page(item(snap("a", Date.now()), { name: "Before restore", named: true })))
    renderDialog()
    expect(await screen.findByRole("button", { name: /Before restore/ })).toBeInTheDocument()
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
    expect(await screen.findByText("body v1")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled()
  })

  it("opens on the version before the current one and restores it in one step", async () => {
    loadMock.mockResolvedValue(page(item(snap("cur", Date.now()), { current: true }), item(snap("a", Date.now() - 3_600_000))))
    restoreMock.mockResolvedValue(undefined)
    const onOpenChange = renderDialog()
    expect(await screen.findByText("body a")).toBeInTheDocument()
    expect(screen.getByText(/Restoring this version/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }))
    await waitFor(() => expect(restoreMock).toHaveBeenCalledTimes(1))
    expect(restoreMock.mock.calls[0][1].id).toBe("a")
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("previews another version when chosen", async () => {
    loadMock.mockResolvedValue(page(item(snap("cur", Date.now()), { current: true }), item(snap("a", Date.now() - 1000)), item(snap("b", Date.now() - 2000))))
    renderDialog()
    await screen.findByText("body a")
    fireEvent.click(screen.getByRole("button", { name: /Title b/ }))
    expect(await screen.findByText("body b")).toBeInTheDocument()
  })

  it("shows the restore error and keeps the dialog open", async () => {
    loadMock.mockResolvedValue(page(item(snap("cur", Date.now()), { current: true }), item(snap("a", Date.now() - 1000))))
    restoreMock.mockRejectedValue(new RestoreSnapshotError("backup-failed", "Could not save your current version first, so nothing was restored."))
    const onOpenChange = renderDialog()
    await screen.findByText("body a")
    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing was restored")
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("flags a damaged snapshot and disables restore", async () => {
    const bad = snap("bad", Date.now())
    bad.data = { ...bad.data, content: [{ type: "p" }] }
    loadMock.mockResolvedValue(page(item(bad)))
    renderDialog()
    expect(await screen.findByText(/damaged and cannot be previewed/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled()
  })
})
