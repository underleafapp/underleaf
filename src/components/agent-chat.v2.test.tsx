import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AgentChat } from "./agent-chat"
import { computeDocumentDigest } from "@/lib/document-digest"
import { useDocumentStore, resetDocumentStore } from "@/editor/document/store"
import type { PlateEditor } from "platejs/react"

const authState: { effectiveUserId: string; user: { id?: string; plan: string } | null } = { effectiveUserId: "user-1", user: { plan: "free" } }
vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

const initialContent = [{ id: "a", type: "p", children: [{ text: "A" }] }]
const finalContent = [...initialContent, { id: "b", type: "p", children: [{ text: "B" }] }]
const initialStagedSnapshot = {
  title: "Document",
  content: initialContent,
  publishing: {},
  variables: [],
  cloudVersion: 1,
  digest: computeDocumentDigest({ title: "Document", content: initialContent, publishing: {}, variables: [] }),
}

function makeEvent(type: string, payload: Record<string, unknown>, eventId = 1, sid = "session-1", tid = "turn-1") {
  return {
    protocolVersion: 3,
    sessionId: sid,
    turnId: tid,
    eventId,
    type,
    ...payload,
  }
}

function sseString(event: Record<string, unknown>) {
  return `id: ${event.eventId}\ndata: ${JSON.stringify(event)}\n\n`
}

function makeTestEditor(value = initialContent): PlateEditor {
  const editor = {
    children: [...value],
    history: { undos: [], redos: [] },
    undo: vi.fn(),
    redo: vi.fn(),
    tf: {
      withNewBatch: (fn: () => void) => fn(),
      withoutNormalizing: (fn: () => void) => fn(),
      removeNodes: ({ at }: { at: [number] }) => {
        editor.children.splice(at[0], 1)
      },
      insertNodes: (nodes: unknown[], { at }: { at?: [number] } = {}) => {
        editor.children.splice(at?.[0] ?? editor.children.length, 0, ...nodes as typeof editor.children)
      },
    },
  }
  return editor as unknown as PlateEditor
}

beforeEach(() => {
  authState.user = { plan: "free" }
  resetDocumentStore()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("V3 agent stream reconciliation", () => {
  it("shows Send, not Stop, before an agent turn starts", () => {
    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)

    expect(screen.getByRole("button", { name: "Send message" })).toBeInTheDocument()
    expect(screen.queryByTitle("Stop")).not.toBeInTheDocument()
  })

  it.each(["Enter", "Send"] as const)("shows a pre-ack HTTP error, preserves the draft, and submits once via %s", async (submitMode) => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ code: "BUDGET_EXHAUSTED", message: "AI budget exhausted." }), { status: 402 })))
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "hello" } })
    if (submitMode === "Enter") fireEvent.keyDown(input, { key: "Enter" })
    else fireEvent.click(screen.getByRole("button", { name: "Send message" }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole("alert")).toHaveTextContent("Your AI usage limit has been reached. Please try again later.")
    expect(input).toHaveValue("hello")
    const firstTurnId = (JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { turnId: string }).turnId

    if (submitMode === "Enter") fireEvent.keyDown(input, { key: "Enter" })
    else fireEvent.click(screen.getByRole("button", { name: "Send message" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const secondTurnId = (JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { turnId: string }).turnId
    expect(secondTurnId).not.toBe(firstTurnId)
    expect(input).toHaveValue("hello")
    vi.unstubAllGlobals()
  })

  it("applies operation snapshots and compiles the reconciled final state", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onOperation = vi.fn()
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            const events = [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", {
                outcome: "completed",
                message: "Done",
                stagedSnapshotKey: "key-1",
                document: final,
              }, 2, sid, tid),
            ]
            for (const event of events) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onOperation={onOperation} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("Document", {}, finalContent, []))
    expect(onOperation).not.toHaveBeenCalled()
    expect(onStateSnapshot).toHaveBeenCalledWith(final)
    vi.unstubAllGlobals()
  })

  it("accepts the editor's normalized state after an agent operation", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onOperation = vi.fn()
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            const events = [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", {
                outcome: "completed",
                message: "Done",
                stagedSnapshotKey: "key-1",
                document: final,
              }, 2, sid, tid),
            ]
            for (const event of events) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onOperation={onOperation} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalled())
    expect(onStateSnapshot).toHaveBeenCalledWith(final)
    vi.unstubAllGlobals()
  })

  it("does not reject a valid snapshot when Plate adds its trailing paragraph", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const editor = makeTestEditor()
    const insertNodes = editor.tf.insertNodes.bind(editor.tf)
    editor.tf.insertNodes = ((nodes: unknown[], options?: { at?: [number] }) => {
      insertNodes(nodes as any, options as any)
      editor.children.push({ id: "fresh-trailing-id", type: "p", children: [{ text: "" }] } as any)
    }) as typeof editor.tf.insertNodes
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", document: final }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active editor={editor} content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Apply an edit" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalled())
    expect(screen.queryByText(/could not be verified after it was applied/i)).not.toBeInTheDocument()
    expect(editor.children.at(-1)).toMatchObject({ id: "fresh-trailing-id", type: "p" })
    vi.unstubAllGlobals()
  })

  it("verifies editor and store state instead of trusting a stale snapshot callback", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const editor = makeTestEditor()
    const onStateSnapshot = vi.fn(() => ({
      content: initialContent,
      title: "stale callback title",
      publishing: {},
      variables: [],
    }))
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", document: final }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active editor={editor} content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onStateSnapshot={onStateSnapshot} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Apply an edit" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("Document", {}, finalContent, []))
    expect(onStateSnapshot).toHaveBeenCalledTimes(1)
    expect(editor.children).toEqual(finalContent)
    vi.unstubAllGlobals()
  })

  it("retries terminal snapshot recovery until the staged document is readable", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const stagedSnapshot = { ...final, cloudVersion: 2, digest: computeDocumentDigest(final) }
    const onComplete = vi.fn(async () => ({ success: true }))
    let recoveryReads = 0
    let acknowledgements = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Added the paragraph" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        acknowledgements += 1
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      if (url.includes("/turns/")) {
        recoveryReads += 1
        const payload = recoveryReads === 1
          ? { status: "completed", stagedSnapshot: null }
          : { status: "completed", stagedSnapshot, snapshotMetadata: { baseDraftDigest: computeDocumentDigest({ content: initialContent, title: "Untitled document", publishing: {}, variables: [] }) } }
        return Promise.resolve(new Response(JSON.stringify(payload), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("Document", {}, finalContent, []))
    expect(recoveryReads).toBe(2)
    expect(acknowledgements).toBe(1)
    expect(screen.getByText("Added the paragraph")).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("does not acknowledge a turn when final compilation fails", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onComplete = vi.fn(async () => ({ success: false, error: "PDF compilation failed" }))
    let acknowledgements = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", document: final }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        acknowledgements += 1
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Make a PDF" } })
    fireEvent.keyDown(input, { key: "Enter" })

    expect(await screen.findByRole("alert")).toHaveTextContent("PDF compilation failed. Your AI edits were saved; retry compilation when ready.")
    expect(acknowledgements).toBe(0)
    expect(screen.queryByText("Done")).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("rejects a terminal snapshot when the live state digest differs after application", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const editor = makeTestEditor()
    const onStateSnapshot = vi.fn(() => {
      editor.children = [...initialContent]
      return { content: initialContent, title: "Document", publishing: {}, variables: [] }
    })
    const onComplete = vi.fn(async () => ({ success: true }))
    let acknowledgements = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", document: final }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        acknowledgements += 1
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Untitled document" publishing={{}} variables={[]} editor={editor} onTitleChange={vi.fn()} onStateSnapshot={onStateSnapshot} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Apply an edit" } })
    fireEvent.keyDown(input, { key: "Enter" })

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be verified after it was applied/i)
    expect(onComplete).not.toHaveBeenCalled()
    expect(acknowledgements).toBe(0)
    vi.unstubAllGlobals()
  })

  it("rejects a snapshot whose server base differs from the document sent for the turn", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            const events = [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", {
                outcome: "completed",
                message: "Done",
                stagedSnapshotKey: "key-1",
              }, 2, sid, tid),
            ]
            for (const event of events) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          status: "completed",
          stagedSnapshot: final,
          snapshotMetadata: { baseDraftDigest: "deadbeef" },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await screen.findByText(/The document changed while the AI was working/i)
    expect(onStateSnapshot).not.toHaveBeenCalled()
    expect(onComplete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("force-applies a conflict after media migration using the normalized live state", async () => {
    const rawMedia = {
      id: "media-1",
      type: "img",
      url: "https://example.test/figure.png",
      caption: " Figure ",
      children: [{ text: "" }],
    }
    const final = {
      content: [rawMedia],
      title: "Document",
      publishing: {},
      variables: [],
    }
    const stagedSnapshot = { ...final, cloudVersion: 2, digest: computeDocumentDigest(final) }
    const editor = makeTestEditor()
    const onStateSnapshot = vi.fn(() => ({ content: initialContent, title: "stale", publishing: {}, variables: [] }))
    const saveBarrier = vi.fn(async () => ({ success: true, version: 2 }))
    let acknowledgements = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            useDocumentStore.getState().setTitle("Locally Edited Title")
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        acknowledgements += 1
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          status: "completed",
          stagedSnapshot,
          snapshotMetadata: { baseDraftDigest: "deadbeef" },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active editor={editor} content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onStateSnapshot={onStateSnapshot} saveBarrier={saveBarrier} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Apply media" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await screen.findByText(/The document changed while the AI was working/i)
    fireEvent.click(screen.getByRole("button", { name: "Apply AI result anyway" }))

    await waitFor(() => expect(acknowledgements).toBe(1))
    expect(onStateSnapshot).toHaveBeenCalledTimes(1)
    expect(editor.children).toEqual([{
      ...rawMedia,
      caption: [{ text: "Figure" }],
    }])
    vi.unstubAllGlobals()
  })

  it("rejects a tampered staged digest before applying or retrying it", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const stagedSnapshot = { ...final, cloudVersion: 2, digest: "deadbeef" }
    const editor = makeTestEditor()
    let recoveryReads = 0
    let acknowledgements = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        acknowledgements += 1
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      if (url.includes("/turns/")) {
        recoveryReads += 1
        return Promise.resolve(new Response(JSON.stringify({ status: "completed", stagedSnapshot }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active editor={editor} content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Apply tampered result" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await expect(screen.findByRole("alert")).resolves.toHaveTextContent(/invalid document snapshot/i)
    expect(recoveryReads).toBe(1)
    expect(acknowledgements).toBe(0)
    expect(editor.children).toEqual(initialContent)
    vi.unstubAllGlobals()
  })

  it("keeps a conflict turn recoverable when discarding it cannot be acknowledged", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", stagedSnapshotKey: "key-1" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({ error: "Acknowledgement unavailable" }), { status: 503 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          status: "completed",
          stagedSnapshot: final,
          snapshotMetadata: { baseDraftDigest: "deadbeef" },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await screen.findByText(/The document changed while the AI was working/i)
    fireEvent.click(screen.getByRole("button", { name: "Discard AI result" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be acknowledged/i)
    expect(screen.getByText(/The document changed while the AI was working/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Discard AI result" })).toBeInTheDocument()
  })

  it("does not let a stale conflict acknowledgement settle a newly selected session", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    let firstTurnId = ""
    let resolveAcknowledgement: (response: Response) => void = () => undefined
    const acknowledgement = new Promise<Response>((resolve) => {
      resolveAcknowledgement = resolve
    })
    const agentRequests: Array<Record<string, unknown>> = []

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        agentRequests.push(body)
        if (body.type === "answer") return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
        firstTurnId = String(body.turnId)
        const sid = String(body.sessionId)
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, firstTurnId))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", stagedSnapshotKey: "key-1" }, 2, sid, firstTurnId))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/sessions/session-a/turns/") && init?.method === "POST") {
        return acknowledgement
      }
      if (url.includes("/sessions/session-a/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          status: "completed",
          stagedSnapshot: final,
          snapshotMetadata: { baseDraftDigest: "deadbeef" },
        }), { status: 200 }))
      }
      if (url.endsWith("/sessions/session-b")) {
        return Promise.resolve(new Response(JSON.stringify({ messages: [], activeTurnId: "turn-b" }), { status: 200 }))
      }
      if (url.includes("/sessions/session-b/turns/turn-b")) {
        return Promise.resolve(new Response(JSON.stringify({
          protocolVersion: 3,
          sessionId: "session-b",
          turnId: "turn-b",
          draftId: "draft",
          status: "waiting_user",
          acknowledged: false,
          lastEventId: 0,
          snapshotMetadata: { baseDraftVersion: 1, baseDraftDigest: "00000000" },
          stagedSnapshot: null,
          resumeState: { kind: "answer", token: "resume-b", questionId: "question-b", question: "Continue in the new chat?", options: ["Use new chat"] },
          messages: [{ id: "question-b", turnId: "turn-b", sequence: 1, role: "assistant", displayKind: "question", content: "Continue in the new chat?", createdAt: 1 }],
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    }))

    const rendered = render(<AgentChat embedded active sessionId="session-a" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await screen.findByText(/The document changed while the AI was working/i)
    fireEvent.click(screen.getByRole("button", { name: "Discard AI result" }))
    await waitFor(() => expect(firstTurnId).not.toBe(""))

    rendered.rerender(<AgentChat embedded active sessionId="session-b" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    expect(await screen.findByText("Continue in the new chat?")).toBeInTheDocument()

    resolveAcknowledgement(new Response(JSON.stringify({ ok: true, acknowledged: true }), { status: 200 }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    fireEvent.click(screen.getByRole("button", { name: "Use new chat" }))

    await waitFor(() => expect(agentRequests.some((request) => request.type === "answer" && request.turnId === "turn-b")).toBe(true))
  })

  it("does not apply a terminal snapshot after a concurrent local edit", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            useDocumentStore.getState().setTitle("Locally Edited Title")
            const events = [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", {
                outcome: "completed",
                message: "Done",
                stagedSnapshotKey: "key-1",
                document: final,
              }, 2, sid, tid),
            ]
            for (const event of events) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Continue" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await screen.findByText(/The document changed while the AI was working/i)
    expect(onStateSnapshot).not.toHaveBeenCalled()
    expect(onComplete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("keeps the composer until turn_started and dispatches one queued message after completion", async () => {
    const encoder = new TextEncoder()
    let closeFirst: (() => void) | undefined
    let requestCount = 0

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body)) as { sessionId: string; turnId: string }
        const sid = body.sessionId
        const tid = body.turnId
        requestCount++

        if (requestCount === 1) {
          const first = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
              closeFirst = () => {
                controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done", stagedSnapshotKey: "k-1" }, 2, sid, tid))))
                controller.close()
              }
            },
          })
          return Promise.resolve(new Response(first, { status: 200 }))
        } else {
          const second = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done second", stagedSnapshotKey: "k-2" }, 2, sid, tid))))
              controller.close()
            },
          })
          return Promise.resolve(new Response(second, { status: 200 }))
        }
      }
      if (url.includes("/queue") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { clientMessageId: string; message: string }
        return Promise.resolve(new Response(JSON.stringify({
          ok: true,
          queueRevision: 1,
          submission: {
            id: "queued-second",
            sessionId: "00000000-0000-4000-8000-000000000000",
            clientMessageId: body.clientMessageId,
            message: body.message,
            attachments: [],
            position: 0,
            status: "pending",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ stagedSnapshot: { title: "Document", content: initialContent, publishing: {}, variables: [], cloudVersion: 1, digest: computeDocumentDigest({ title: "Document", content: initialContent, publishing: {}, variables: [] }) } }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "First" } })
    fireEvent.keyDown(input, { key: "Enter" })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(requestCount).toBe(1))
    await waitFor(() => expect(input).toHaveValue(""))

    fireEvent.change(input, { target: { value: "Second" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(await screen.findByLabelText("Queued message")).toBeInTheDocument()
    expect(requestCount).toBe(1)

    closeFirst?.()
    await waitFor(() => expect(requestCount).toBe(2))
    expect(screen.queryByLabelText("Queued message")).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("does not acknowledge the composer before turn_started", async () => {
    const encoder = new TextEncoder()
    let sid = "", tid = ""
    let acknowledge: (() => void) | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Status is emitted once the request identity is known below.
        acknowledge = () => {
          controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
          controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done.", stagedSnapshotKey: "k" }, 2, sid, tid))))
          controller.close()
        }
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        sid = body.sessionId; tid = body.turnId
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Keep this draft" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(input).toHaveValue("Keep this draft")
    await waitFor(() => expect(tid).not.toBe(""))
    acknowledge?.()
    await waitFor(() => expect(input).toHaveValue(""))
  })

  it("hydrates a waiting askUser prompt without rendering protocol markers", async () => {
    const messages = [
      { id: "heartbeat", turnId: "turn-1", sequence: 1, role: "assistant", displayKind: "text", content: "heartbeat", createdAt: 1 },
      { id: "question", turnId: "turn-1", sequence: 2, role: "assistant", displayKind: "question", content: "Which source should I use?", createdAt: 2 },
    ]
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          protocolVersion: 3,
          sessionId: "session-1",
          turnId: "turn-1",
          draftId: "draft",
          status: "waiting_user",
          acknowledged: false,
          lastEventId: 2,
          snapshotMetadata: { baseDraftVersion: 1, baseDraftDigest: "00000000" },
          stagedSnapshot: null,
          resumeState: { kind: "answer", question: "Which source should I use?", questionId: "q-1", token: "resume-1" },
          messages,
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ id: "session-1", draftId: "draft", messages, activeTurnId: "turn-1", activeTurnStatus: "waiting_user" }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active sessionId="session-1" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)

    expect(await screen.findByText("Which source should I use?")).toBeInTheDocument()
    expect(screen.queryByText("heartbeat")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Send message" })).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    vi.unstubAllGlobals()
  })

  it("does not lose a new-session response when the route is acknowledged", async () => {
    const encoder = new TextEncoder()
    const onSessionIdChange = vi.fn()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Created", stagedSnapshotKey: "k" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [], stagedSnapshot: initialStagedSnapshot, status: "completed" }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onSessionIdChange={onSessionIdChange} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Create a session" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(screen.getByText(/Created/)).toBeInTheDocument())
    expect(onSessionIdChange).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("recovers a disconnected stream from durable turn status", async () => {
    const encoder = new TextEncoder()
    let sid = ""
    let tid = ""
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        sid = body.sessionId
        tid = body.turnId
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          protocolVersion: 3,
          sessionId: sid,
          turnId: tid,
          draftId: "draft",
          status: "completed",
          acknowledged: false,
          lastEventId: 1,
          snapshotMetadata: { baseDraftVersion: 1, baseDraftDigest: "00000000" },
          stagedSnapshot: initialStagedSnapshot,
          messages: [{ id: "persisted-answer", turnId: tid, sequence: 1, role: "assistant", displayKind: "text", content: "Recovered answer", createdAt: 1 }],
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Recover this" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/turns/"))).toBe(true))
    expect(await screen.findByText("Recovered answer")).toBeInTheDocument()
    expect(screen.queryByText(/connection ended before completion/i)).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("resumes compilation with a strict compile_result request", async () => {
    const encoder = new TextEncoder()
    let firstTurnId = ""
    let compileRequest: Record<string, unknown> | undefined
    let calls = 0

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        const sid = String(body.sessionId)
        const tid = String(body.turnId)

        if (calls++ === 0) {
          firstTurnId = tid
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("compile_requested", { resumeToken: "compile-1", attempt: 1 }, 2, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "waiting_compile" }, 3, sid, tid))))
              controller.close()
            },
          })
          return Promise.resolve(new Response(stream, { status: 200 }))
        } else {
          compileRequest = body
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 4, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Compiled", stagedSnapshotKey: "k" }, 5, sid, tid))))
              controller.close()
            },
          })
          return Promise.resolve(new Response(stream, { status: 200 }))
        }
      }
      return Promise.resolve(new Response(JSON.stringify({ stagedSnapshot: { title: "Document", content: initialContent, publishing: {}, variables: [], cloudVersion: 1, digest: computeDocumentDigest({ title: "Document", content: initialContent, publishing: {}, variables: [] }) } }), { status: 200 }))
    }))

    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onComplete={vi.fn(async () => ({ success: true }))} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Compile it" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(compileRequest).toBeDefined())
    expect(compileRequest).toMatchObject({ protocolVersion: 3, type: "compile_result", turnId: firstTurnId, resumeToken: "compile-1", ok: true, diagnostics: [] })
    expect(compileRequest).not.toHaveProperty("message")
    expect(compileRequest).not.toHaveProperty("attachments")
  })

  it("surfaces an explicit interrupted-stream error when durable recovery is unresolved", async () => {
    let tid = ""
    let sid = ""
    const encoder = new TextEncoder()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        sid = body.sessionId
        tid = body.turnId
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          protocolVersion: 3,
          sessionId: sid,
          turnId: tid,
          draftId: "draft",
          status: "failed",
          acknowledged: false,
          lastEventId: 1,
          snapshotMetadata: { baseDraftVersion: 1, baseDraftDigest: "00000000" },
          stagedSnapshot: null,
          messages: [],
          error: { code: "TURN_STATE_UNAVAILABLE", message: "The agent connection was interrupted." },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Do not lose this" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(await screen.findByRole("alert")).toHaveTextContent(/The agent connection was interrupted/i)
    vi.unstubAllGlobals()
  })

  it("keeps a question turn resumable and sends an answer on the same turn", async () => {
    const encoder = new TextEncoder()
    let firstTurnId = ""
    let secondRequest: Record<string, unknown> | undefined
    let calls = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        const sid = String(body.sessionId)
        const tid = String(body.turnId)
        if (calls++ === 0) {
          firstTurnId = tid
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("question", { questionId: "question-1", question: "Which heading?", options: ["Intro", "Summary"], resumeToken: "resume-1" }, 2, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "waiting_user" }, 3, sid, tid))))
              controller.close()
            },
          })
          return Promise.resolve(new Response(stream, { status: 200 }))
        } else {
          secondRequest = body
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 4, sid, tid))))
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Answer received", stagedSnapshotKey: "k" }, 5, sid, tid))))
              controller.close()
            },
          })
          return Promise.resolve(new Response(stream, { status: 200 }))
        }
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [], stagedSnapshot: initialStagedSnapshot, status: "completed" }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Help me decide" } })
    fireEvent.keyDown(input, { key: "Enter" })

    expect(await screen.findByText("Which heading?")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Summary" }))
    await waitFor(() => expect(secondRequest).toBeDefined())
    expect(secondRequest?.type).toBe("answer")
    expect(secondRequest?.turnId).toBe(firstTurnId)
    expect(secondRequest?.questionId).toBe("question-1")
    expect(secondRequest?.resumeToken).toBe("resume-1")
    expect(secondRequest?.answer).toBe("Summary")
    expect(await screen.findByText("Answer received")).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("waits for durable cancellation before unlocking the composer", async () => {
    const encoder = new TextEncoder()
    let closeStream: (() => void) | undefined
    let sid = ""
    let tid = ""
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        sid = body.sessionId
        tid = body.turnId
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            closeStream = () => controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/cancel")) return Promise.resolve(new Response(JSON.stringify({ status: "cancelled" }), { status: 200 }))
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          protocolVersion: 3,
          sessionId: sid,
          turnId: tid,
          draftId: "draft",
          status: "cancelled",
          acknowledged: false,
          lastEventId: 1,
          messages: [],
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Stop this" } })
    fireEvent.keyDown(input, { key: "Enter" })
    const stop = await screen.findByRole("button", { name: "Stop agent" })
    fireEvent.click(stop)
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/cancel"))).toBe(true))
    await waitFor(() => expect(input).not.toBeDisabled())
    expect(screen.queryByText("Turn cancelled.")).not.toBeInTheDocument()
    closeStream?.()
    vi.unstubAllGlobals()
  })

  it("opens the sign-in dialog and preserves the draft before authentication", async () => {
    authState.user = null
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Authenticate me" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(await screen.findByText("Sign in to use the AI agent")).toBeInTheDocument()
    expect(input).toHaveValue("Authenticate me")
    expect(fetchMock).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("sends the selected reasoning effort and renders completion-only output", async () => {
    authState.user = { plan: "premium" }
    const encoder = new TextEncoder()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        const sid = body.sessionId
        const tid = body.turnId
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Completion-only result", stagedSnapshotKey: "k" }, 2, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ stagedSnapshot: initialStagedSnapshot, status: "completed" }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} reasoningEffort="xhigh" onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Use deep reasoning" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>
    expect(request.reasoningEffort).toBe("xhigh")
    expect(await screen.findByText("Completion-only result")).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("keeps tool activity markers in the transcript", async () => {
    const encoder = new TextEncoder()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body))
        const sid = body.sessionId
        const tid = body.turnId
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("activity", { kind: "tool", message: "Reviewing the document" }, 2, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("activity", { kind: "tool", message: "Adding content to the document" }, 3, sid, tid))))
            controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Fixed the equation.", stagedSnapshotKey: "k" }, 4, sid, tid))))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [], stagedSnapshot: initialStagedSnapshot, status: "completed" }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add an equation" } })
    fireEvent.keyDown(input, { key: "Enter" })

    expect(await screen.findByText("Fixed the equation.")).toBeInTheDocument()
    expect(screen.getByText("Reviewing the document")).toBeInTheDocument()
    expect(screen.getByText("Adding content to the document")).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it("stages title_updated until the completed snapshot is committed", async () => {
    const onTitleChange = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))
    const final = {
      content: finalContent,
      title: "Osmosis Lab Report",
      publishing: {},
      variables: [],
    }
    const stagedSnapshot = {
      ...final,
      cloudVersion: 1,
      digest: computeDocumentDigest(final),
    }
    const baseDigest = computeDocumentDigest({
      content: initialContent,
      title: "Untitled document",
      publishing: {},
      variables: [],
    })
    let releaseTerminal!: () => void
    const terminalReleased = new Promise<void>((resolve) => {
      releaseTerminal = resolve
    })
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            for (const event of [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("title_updated", { title: "Osmosis Lab Report" }, 2, sid, tid),
              makeEvent("activity", { kind: "title", message: "Titled document \"Osmosis Lab Report\"" }, 3, sid, tid),
            ]) controller.enqueue(encoder.encode(sseString(event)))
            void terminalReleased.then(() => {
              controller.enqueue(encoder.encode(sseString(makeEvent("turn_finished", { outcome: "completed", message: "Done" }, 4, sid, tid))))
              controller.close()
            })
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      if (url.includes("/turns/")) {
        return Promise.resolve(new Response(JSON.stringify({
          status: "completed",
          stagedSnapshot,
          snapshotMetadata: { baseDraftVersion: 0, baseDraftDigest: baseDigest },
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={onTitleChange} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Draft lab report" } })
    fireEvent.keyDown(input, { key: "Enter" })

    // The title progress event has been received, but the terminal snapshot
    // has not been released yet. It must not mutate the live document.
    expect(await screen.findByText('Titled document "Osmosis Lab Report"')).toBeInTheDocument()
    expect(useDocumentStore.getState().title).toBe("Untitled document")
    expect(onTitleChange).not.toHaveBeenCalled()

    releaseTerminal()
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("Osmosis Lab Report", {}, finalContent, []))
    expect(useDocumentStore.getState().title).toBe("Osmosis Lab Report")
    expect(onTitleChange).toHaveBeenCalledWith("Osmosis Lab Report")
    expect(onTitleChange).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/The document changed while the AI was working/i)).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it.each([
    ["failed", "turn_failed"],
    ["cancelled", "turn_cancelled"],
  ] as const)("does not commit a streamed auto-title when the turn is %s", async (_label, terminalType) => {
    const onTitleChange = vi.fn()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const terminal = terminalType === "turn_failed"
          ? makeEvent(terminalType, { code: "MODEL_TIMEOUT", message: "The provider timed out.", retryable: true }, 3, sid, tid)
          : makeEvent(terminalType, { message: "Turn cancelled." }, 3, sid, tid)
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            for (const event of [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("title_updated", { title: "Osmosis Lab Report" }, 2, sid, tid),
              terminal,
            ]) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Untitled document" publishing={{}} variables={[]} onTitleChange={onTitleChange} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Draft lab report" } })
    fireEvent.keyDown(input, { key: "Enter" })

    if (terminalType === "turn_failed") {
      await screen.findByRole("alert", { name: "", hidden: false })
      expect(screen.getByRole("alert")).toHaveTextContent("The AI provider timed out. Your message is preserved; retry when ready.")
    } else {
      await screen.findByText("Turn cancelled.")
    }
    await waitFor(() => expect(useDocumentStore.getState().isMutationLocked).toBe(false))
    expect(useDocumentStore.getState().title).toBe("Untitled document")
    expect(onTitleChange).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("does not duplicate metadata revisions when terminal callbacks are store actions", async () => {
    const final = {
      content: finalContent,
      title: "Committed title",
      publishing: { margin: "wide" },
      variables: [{ key: "author", value: "Ada" }],
    }
    const onComplete = vi.fn(async () => ({ success: true }))
    const storeActions = useDocumentStore.getState()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            for (const event of [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", { outcome: "completed", message: "Done", document: final }, 2, sid, tid),
            ]) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(
      <AgentChat
        embedded
        active
        sessionId="s"
        content={initialContent}
        title="Untitled document"
        publishing={{}}
        variables={[]}
        onTitleChange={storeActions.setTitle}
        onPublishingChange={storeActions.setPublishing}
        onVariablesChange={storeActions.setVariables}
        onComplete={onComplete}
      />,
    )
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Commit metadata" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalled())
    expect(useDocumentStore.getState().globalRevision).toBe(3)
    expect(useDocumentStore.getState().title).toBe("Committed title")
    expect(useDocumentStore.getState().publishing).toEqual({ margin: "wide" })
    expect(useDocumentStore.getState().variables).toEqual([{ key: "author", value: "Ada" }])
    vi.unstubAllGlobals()
  })

  it("settles turn and unlocks editor mutations when saveBarrier fails during queued turn start", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/queue")) {
        return Promise.resolve(new Response(JSON.stringify({
          queueRevision: 1,
          submissions: [
            {
              id: "sub-1",
              sessionId: "sess-queued",
              clientMessageId: "cm-1",
              message: "Queued prompt",
              attachments: [],
              position: 0,
              status: "pending",
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          ],
        }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    const failingBarrier = vi.fn().mockResolvedValue({ success: false, version: 0 })

    render(
      <AgentChat
        embedded
        active
        sessionId="sess-queued"
        draftId="draft-1"
        content={initialContent}
        title="Document"
        publishing={{}}
        variables={[]}
        onTitleChange={vi.fn()}
        saveBarrier={failingBarrier}
      />,
    )

    await waitFor(() => expect(failingBarrier).toHaveBeenCalled())
    await waitFor(() => expect(useDocumentStore.getState().isMutationLocked).toBe(false))

    // Composer input should not be stuck busy
    const input = screen.getByPlaceholderText("Ask for document edits…")
    expect(input).not.toBeDisabled()
    expect(screen.getByRole("button", { name: "Send message" })).toBeInTheDocument()
    // The queued prompt message should not have been added to the chat messages
    expect(screen.queryByText("Queued prompt")).not.toBeInTheDocument()

    vi.unstubAllGlobals()
  })

  it("settles turn and does not infinite loop when saveBarrier fails on completed turn", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const onComplete = vi.fn(async () => ({ success: true }))

    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body))
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder()
            const events = [
              makeEvent("turn_started", { acceptedAt: Date.now() }, 1, sid, tid),
              makeEvent("turn_finished", {
                outcome: "completed",
                message: "Done",
                stagedSnapshotKey: "key-1",
                document: final,
              }, 2, sid, tid),
            ]
            for (const event of events) controller.enqueue(encoder.encode(sseString(event)))
            controller.close()
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    }))

    const failingBarrier = vi.fn().mockResolvedValue({ success: false, version: 0 })

    render(
      <AgentChat
        embedded
        active
        content={initialContent}
        title="Document"
        publishing={{}}
        variables={[]}
        onTitleChange={vi.fn()}
        onComplete={onComplete}
        saveBarrier={failingBarrier}
      />
    )

    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Make edits" } })
    fireEvent.keyDown(input, { key: "Enter" })

    // Wait for saveBarrier to be called
    await waitFor(() => expect(failingBarrier).toHaveBeenCalled())

    // Ensure mutation lock is unlocked and not stuck in completed loop
    await waitFor(() => expect(useDocumentStore.getState().isMutationLocked).toBe(false))

    // Wait a brief moment to verify failingBarrier is NOT spammed
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(failingBarrier).toHaveBeenCalledTimes(1)

    // Composer input should be ready and not disabled
    expect(input).not.toBeDisabled()
    expect(screen.getByRole("button", { name: "Send message" })).toBeInTheDocument()

    vi.unstubAllGlobals()
  })
})
