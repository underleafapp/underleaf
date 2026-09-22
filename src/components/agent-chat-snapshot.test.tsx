import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AgentChat } from "./agent-chat"
import { useDocumentStore, resetDocumentStore } from "@/editor/document/store"
import { saveDocumentSnapshot } from "@/editor/document/storage"

const authState = { effectiveUserId: "user-1", user: { plan: "free" } }
vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

vi.mock("@/editor/document/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/editor/document/storage")>()
  return {
    ...actual,
    saveDocumentSnapshot: vi.fn(),
  }
})

const saveDocumentSnapshotMock = vi.mocked(saveDocumentSnapshot)

const initialContent = [{ id: "p1", type: "p", children: [{ text: "Pre-turn text" }] }]

beforeEach(() => {
  authState.user = { plan: "free" }
  resetDocumentStore()
  saveDocumentSnapshotMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("AgentChat pre-turn snapshot capture", () => {
  it("captures a pre-turn snapshot before initiating an agent turn", async () => {
    saveDocumentSnapshotMock.mockResolvedValue("snap-123")
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ code: "BUDGET_EXHAUSTED", message: "AI budget exhausted." }), { status: 402 })),
    )
    vi.stubGlobal("fetch", fetchMock)

    useDocumentStore.setState({
      id: "doc-abc",
      title: "My Document",
      publishing: { fontFamily: "inter" },
    })

    render(
      <AgentChat
        embedded
        active
        draftId="doc-abc"
        content={initialContent}
        title="My Document"
        publishing={{ fontFamily: "inter" }}
        variables={[]}
        onTitleChange={vi.fn()}
      />,
    )

    const initialRevision = useDocumentStore.getState().snapshotRevision

    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Please format the headings" } })
    fireEvent.click(screen.getByRole("button", { name: "Send message" }))

    await waitFor(() => expect(saveDocumentSnapshotMock).toHaveBeenCalledTimes(1))

    expect(saveDocumentSnapshotMock).toHaveBeenCalledWith(
      "doc-abc",
      expect.objectContaining({
        content: initialContent,
        title: "My Document",
        publishing: { fontFamily: "inter" },
      }),
      expect.objectContaining({
        type: "manual_save",
        label: "Before AI: Please format the headings",
      }),
    )

    // Verify snapshotRevision was bumped
    await waitFor(() => expect(useDocumentStore.getState().snapshotRevision).toBe(initialRevision + 1))
  })

  it("proceeds with turn even if pre-turn snapshot capture fails", async () => {
    saveDocumentSnapshotMock.mockRejectedValue(new Error("Storage service unavailable"))
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ code: "BUDGET_EXHAUSTED", message: "AI budget exhausted." }), { status: 402 })),
    )
    vi.stubGlobal("fetch", fetchMock)

    useDocumentStore.setState({ id: "doc-fail", title: "Fail Doc" })

    render(
      <AgentChat
        embedded
        active
        draftId="doc-fail"
        content={initialContent}
        title="Fail Doc"
        publishing={{}}
        variables={[]}
        onTitleChange={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Test error resilience" } })
    fireEvent.click(screen.getByRole("button", { name: "Send message" }))

    // Turn should still dispatch the HTTP request despite snapshot failure
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole("alert")).toHaveTextContent("Your AI usage limit has been reached. Please try again later.")
  })

  it("skips snapshot capture when document has no id", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ code: "BUDGET_EXHAUSTED", message: "AI budget exhausted." }), { status: 402 })),
    )
    vi.stubGlobal("fetch", fetchMock)

    // store.id is empty and no draftId prop passed
    useDocumentStore.setState({ id: "", filePath: null })

    render(
      <AgentChat
        embedded
        active
        content={initialContent}
        title="Ephemeral"
        publishing={{}}
        variables={[]}
        onTitleChange={vi.fn()}
      />,
    )

    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Hello" } })
    fireEvent.click(screen.getByRole("button", { name: "Send message" }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(saveDocumentSnapshotMock).not.toHaveBeenCalled()
  })
})
