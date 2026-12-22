import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { DocumentVersionSnapshot, VersionHistoryItem } from "@/editor/document/version-history"
import { HistoryTab } from "./history-tab"

const { loadMock } = vi.hoisted(() => ({ loadMock: vi.fn() }))
vi.mock("@/editor/document/version-history", () => ({ loadVersionHistory: loadMock }))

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

function renderTab(props: { openedId?: string } = {}) {
  const onOpenVersion = vi.fn()
  render(<HistoryTab documentId="doc-1" onOpenVersion={onOpenVersion} {...props} />)
  return onOpenVersion
}

beforeEach(() => {
  loadMock.mockReset()
  resetDocumentStore()
  useDocumentStore.setState({ id: "doc-1" })
})

describe("HistoryTab", () => {
  it("shows a loading state while versions load", () => {
    loadMock.mockReturnValue(new Promise(() => {}))
    renderTab()
    expect(screen.getByRole("status")).toHaveTextContent("Loading versions")
  })

  it("shows an empty state", async () => {
    loadMock.mockResolvedValue(page())
    renderTab()
    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument()
  })

  it("shows an error state and retries", async () => {
    loadMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page(item(snap("a", Date.now()))))
    renderTab()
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
    renderTab()
    await screen.findByText("Now")
    expect(screen.getByRole("region", { name: "Today" })).toHaveTextContent("Claude (agent)")
    expect(screen.getAllByRole("region")).toHaveLength(2)
    expect(screen.getByRole("button", { name: /Edited/ })).toHaveTextContent("You")
    const time = screen.getByRole("region", { name: "Today" }).querySelector("time")
    expect(time).toHaveAttribute("title", new Date(now - 60_000).toLocaleString())
  })

  it("marks named checkpoints", async () => {
    loadMock.mockResolvedValue(page(item(snap("a", Date.now()), { name: "Before restore", named: true })))
    renderTab()
    expect(await screen.findByRole("button", { name: /Before restore/ })).toBeInTheDocument()
  })

  it("loads older versions on request", async () => {
    loadMock
      .mockResolvedValueOnce({ items: [item(snap("v9", Date.now()), { name: "Newest" })], nextCursor: "9" })
      .mockResolvedValueOnce(page(item(snap("v4", Date.now() - 86_400_000), { name: "Older" })))
    renderTab()
    fireEvent.click(await screen.findByRole("button", { name: "Show older versions" }))
    expect(await screen.findByText("Older")).toBeInTheDocument()
    expect(loadMock).toHaveBeenLastCalledWith("doc-1", "9")
  })

  it("opens the pressed version on the page, and Now goes back to the document", async () => {
    loadMock.mockResolvedValue(page(item(snap("cur", Date.now()), { current: true }), item(snap("a", Date.now() - 3_600_000))))
    const onOpenVersion = renderTab({ openedId: "a" })
    const row = await screen.findByRole("button", { name: /Title a/ })
    expect(row).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(row)
    await waitFor(() => expect(onOpenVersion).toHaveBeenCalledWith(expect.objectContaining({ id: "a", data: expect.objectContaining({ title: "Title a" }) })))
    fireEvent.click(screen.getByRole("button", { name: /Now/ }))
    expect(onOpenVersion).toHaveBeenLastCalledWith(null)
  })

  it("moves through the versions with the arrow keys", async () => {
    loadMock.mockResolvedValue(page(item(snap("cur", Date.now()), { current: true }), item(snap("a", Date.now() - 1000))))
    const onOpenVersion = renderTab()
    fireEvent.keyDown(await screen.findByRole("button", { name: /Now/ }), { key: "ArrowDown" })
    await waitFor(() => expect(onOpenVersion).toHaveBeenCalledWith(expect.objectContaining({ id: "a" })))
    expect(screen.getByRole("button", { name: /Title a/ })).toHaveFocus()
  })

  it("says when a version is damaged, and opens nothing", async () => {
    const bad = snap("bad", Date.now())
    bad.data = { ...bad.data, content: [{ type: "p" }] }
    loadMock.mockResolvedValue(page(item(bad)))
    const onOpenVersion = renderTab()
    fireEvent.click(await screen.findByRole("button", { name: /Title bad/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("damaged")
    expect(onOpenVersion).not.toHaveBeenCalled()
  })
})
