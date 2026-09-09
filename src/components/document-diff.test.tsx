import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen, waitFor } from "@testing-library/react"
import type { PlateEditor } from "platejs/react"

import { loadDocumentSnapshots, type DocumentVersionSnapshot } from "@/editor/document/storage"
import { useDocumentStore } from "@/editor/document/store"
import { DocumentDiff } from "./document-diff"

vi.mock("@/editor/document/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/editor/document/storage")>()
  return {
    ...actual,
    loadDocumentSnapshots: vi.fn(),
  }
})

const loadSnapshotsMock = vi.mocked(loadDocumentSnapshots)

function paragraph(id: string, text: string) {
  return { id, type: "p", children: [{ text }] }
}

function snapshot(data: { content: ReturnType<typeof paragraph>[]; title?: string }): DocumentVersionSnapshot {
  return {
    id: "snapshot-1",
    draftId: "draft-1",
    timestamp: Date.parse("2026-01-01T00:00:00.000Z"),
    title: data.title ?? "Draft",
    nodeCount: data.content.length,
    type: "auto_save",
    data: {
      content: data.content,
      title: data.title ?? "Draft",
      publishing: {},
      variables: [],
    },
  }
}

function makeEditor(text = "Current") {
  return { children: [paragraph("one", text)] } as unknown as PlateEditor
}

describe("DocumentDiff", () => {
  beforeEach(() => {
    loadSnapshotsMock.mockReset()
    useDocumentStore.setState({
      id: "draft-1",
      title: "Draft",
      publishing: {},
      variables: [],
      globalRevision: 0,
    })
  })

  it("shows an empty state when there are no saved snapshots", async () => {
    loadSnapshotsMock.mockResolvedValue([])
    render(<DocumentDiff editor={makeEditor()} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByText("No saved snapshots yet")).toBeInTheDocument())
    expect(screen.getByRole("combobox", { name: "Compare with snapshot" })).toBeDisabled()
  })

  it("loads a snapshot and renders GitHub-style content changes", async () => {
    loadSnapshotsMock.mockResolvedValue([snapshot({ content: [paragraph("one", "Previous")] })])
    render(<DocumentDiff editor={makeEditor("Current")} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByText("Content changes")).toBeInTheDocument())
    expect(screen.getByText("Changed")).toBeInTheDocument()
    expect(screen.getByText("Previous")).toBeInTheDocument()
    expect(screen.getByText("Current")).toBeInTheDocument()
  })

  it("recomputes against the live editor after a document revision", async () => {
    const editor = makeEditor("Before")
    loadSnapshotsMock.mockResolvedValue([snapshot({ content: [paragraph("one", "Before")] })])
    render(<DocumentDiff editor={editor} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByText("No changes")).toBeInTheDocument())
    ;(editor as unknown as { children: unknown[] }).children = [paragraph("one", "After")]
    act(() => useDocumentStore.setState({ globalRevision: 1 }))

    await waitFor(() => expect(screen.getByText("Content changes")).toBeInTheDocument())
    expect(screen.getByText("After")).toBeInTheDocument()
  })

  it("surfaces a snapshot loading failure", async () => {
    loadSnapshotsMock.mockRejectedValue(new Error("network unavailable"))
    render(<DocumentDiff editor={makeEditor()} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("network unavailable"))
  })

  it("displays friendly sign-in message on 401 authentication errors", async () => {
    loadSnapshotsMock.mockRejectedValue(new Error("Failed to load document snapshots (401)"))
    render(<DocumentDiff editor={makeEditor()} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Sign in to view and compare saved document snapshots."))
  })

  it("auto-refreshes snapshots when snapshotRevision is bumped in useDocumentStore", async () => {
    loadSnapshotsMock.mockResolvedValueOnce([])
    render(<DocumentDiff editor={makeEditor()} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByText("No saved snapshots yet")).toBeInTheDocument())
    expect(loadSnapshotsMock).toHaveBeenCalledTimes(1)

    loadSnapshotsMock.mockResolvedValueOnce([snapshot({ content: [paragraph("one", "Previous")] })])
    act(() => {
      useDocumentStore.getState().bumpSnapshotRevision()
    })

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledTimes(2))
    expect(await screen.findByText("Content changes")).toBeInTheDocument()
  })

  it("refreshes snapshots when manual refresh button is clicked", async () => {
    loadSnapshotsMock.mockResolvedValueOnce([])
    render(<DocumentDiff editor={makeEditor()} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByText("No saved snapshots yet")).toBeInTheDocument())
    expect(loadSnapshotsMock).toHaveBeenCalledTimes(1)

    loadSnapshotsMock.mockResolvedValueOnce([snapshot({ content: [paragraph("one", "Previous")] })])
    const refreshBtn = screen.getByRole("button", { name: "Refresh snapshots" })
    act(() => {
      refreshBtn.click()
    })

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledTimes(2))
    expect(await screen.findByText("Content changes")).toBeInTheDocument()
  })

  it("displays pre-turn snapshot label in dropdown options", async () => {
    const labeledSnap = snapshot({ content: [paragraph("one", "Before")] })
    labeledSnap.label = "Before AI: Add introductory section"
    loadSnapshotsMock.mockResolvedValue([labeledSnap])

    render(<DocumentDiff editor={makeEditor("After")} documentId="draft-1" />)

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Compare with snapshot" })).toBeInTheDocument())
    expect(screen.getAllByText(/Before AI: Add introductory section/).length).toBeGreaterThanOrEqual(1)
  })

  it("queries snapshots using local filePath when store contains both UUID and desktop filePath", async () => {
    useDocumentStore.setState({
      id: "uuid-123",
      filePath: "/Users/test/Documents/report.underleaf",
    })
    loadSnapshotsMock.mockResolvedValue([])

    render(<DocumentDiff editor={makeEditor()} documentId="uuid-123" />)

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledTimes(1))
    expect(loadSnapshotsMock).toHaveBeenCalledWith("/Users/test/Documents/report.underleaf")
  })

  it("reacts and reloads snapshots when filePath becomes available on the store", async () => {
    useDocumentStore.setState({
      id: "new-doc-uuid",
      filePath: null,
    })
    loadSnapshotsMock.mockResolvedValue([])

    render(<DocumentDiff editor={makeEditor()} documentId="new-doc-uuid" />)

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledTimes(1))
    expect(loadSnapshotsMock).toHaveBeenLastCalledWith("new-doc-uuid")

    // Simulate first local save assigning a filePath
    act(() => {
      useDocumentStore.setState({
        filePath: "/Users/test/Documents/created.underleaf",
      })
    })

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledTimes(2))
    expect(loadSnapshotsMock).toHaveBeenLastCalledWith("/Users/test/Documents/created.underleaf")
  })

  it("uses explicitly passed filePath prop if provided", async () => {
    useDocumentStore.setState({
      id: "doc-prop-uuid",
      filePath: null,
    })
    loadSnapshotsMock.mockResolvedValue([])

    render(<DocumentDiff editor={makeEditor()} documentId="doc-prop-uuid" filePath="/Users/test/Documents/prop.underleaf" />)

    await waitFor(() => expect(loadSnapshotsMock).toHaveBeenCalledWith("/Users/test/Documents/prop.underleaf"))
  })
})
