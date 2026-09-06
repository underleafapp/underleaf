import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AgentChat } from "./agent-chat"
import { computeDocumentDigest } from "@/lib/document-digest"

const authState: { effectiveUserId: string; user: { id?: string; plan: string } | null } = { effectiveUserId: "user-1", user: { plan: "free" } }
vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

const initialContent = [{ id: "a", type: "p", children: [{ text: "A" }] }]
const finalContent = [...initialContent, { id: "b", type: "p", children: [{ text: "B" }] }]

beforeEach(() => { authState.user = { plan: "free" } })
afterEach(() => { vi.unstubAllGlobals() })

describe("V2 agent stream reconciliation", () => {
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
    expect(await screen.findByRole("alert")).toHaveTextContent("AI budget exhausted.")
    expect(input).toHaveValue("hello")
    const firstTurnId = (JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { turnId: string }).turnId

    // A failed HTTP request is terminal, so retrying the preserved draft must
    // create a new idempotency key. The composer also guards each interaction
    // against duplicate submissions.
    if (submitMode === "Enter") fireEvent.keyDown(input, { key: "Enter" })
    else fireEvent.click(screen.getByRole("button", { name: "Send message" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const secondTurnId = (JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { turnId: string }).turnId
    expect(secondTurnId).not.toBe(firstTurnId)
    expect(input).toHaveValue("hello")
    vi.unstubAllGlobals()
  })

  it("applies operation snapshots and compiles the reconciled final state", async () => {
    const base = { content: initialContent, title: "Document", publishing: {}, variables: [] }
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const baseDigest = computeDocumentDigest(base)
    const finalDigest = computeDocumentDigest(final)
    const onOperation = vi.fn()
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder()
        const events = [
          { type: "operation", baseDigest, operation: { type: "insertNodes", nodes: [finalContent[1]] } },
          { type: "operations_applied", baseDigest, documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [] },
          { type: "complete", baseDigest, documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [], message: "Done" },
        ]
        for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        controller.close()
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onOperation={onOperation} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("Document", {}))
    expect(onOperation).not.toHaveBeenCalled()
    expect(onStateSnapshot).toHaveBeenCalledWith(final)
    vi.unstubAllGlobals()
  })

  it("accepts the editor's normalized state after an agent operation", async () => {
    const base = { content: initialContent, title: "Document", publishing: {}, variables: [] }
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const baseDigest = computeDocumentDigest(base)
    const finalDigest = computeDocumentDigest(final)
    const normalized = [{ id: "a", type: "p", children: [{ text: "A" }], normalized: true }, finalContent[1]]
    const onOperation = vi.fn(() => ({ ...final, content: normalized }))
    const onStateSnapshot = vi.fn(() => ({ ...final, content: normalized }))
    const onComplete = vi.fn(async () => ({ success: true }))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder()
        const events = [
          { type: "operation", baseDigest, operation: { type: "insertNodes", nodes: [finalContent[1]] } },
          { type: "operations_applied", baseDigest, documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [] },
          { type: "complete", baseDigest, documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [] },
        ]
        for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        controller.close()
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onOperation={onOperation} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onComplete).toHaveBeenCalled())
    vi.unstubAllGlobals()
  })

  it("rejects a snapshot whose server base differs from the document sent for the turn", async () => {
    const final = { content: finalContent, title: "Document", publishing: {}, variables: [] }
    const finalDigest = computeDocumentDigest(final)
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder()
        const events = [
          { type: "operation", baseDigest: "deadbeef", operation: { type: "insertNodes", nodes: [finalContent[1]] } },
          { type: "operations_applied", baseDigest: "deadbeef", documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [] },
          { type: "complete", baseDigest: "deadbeef", documentDigest: finalDigest, content: finalContent, title: "Document", publishing: {}, variables: [] },
        ]
        for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        controller.close()
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a paragraph" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onStateSnapshot).not.toHaveBeenCalled())
    expect(onComplete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("does not apply a terminal snapshot after a concurrent local edit", async () => {
    const base = { content: initialContent, title: "Document", publishing: {}, variables: [] }
    const changedContent = [{ id: "a", type: "p", children: [{ text: "Local edit" }] }]
    const staleFinal = [...initialContent, { id: "b", type: "p", children: [{ text: "Agent edit" }] }]
    const baseDigest = computeDocumentDigest(base)
    const staleDigest = computeDocumentDigest({ ...base, content: staleFinal })
    const onStateSnapshot = vi.fn()
    const onComplete = vi.fn(async () => ({ success: true }))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "complete", baseDigest, documentDigest: staleDigest, content: staleFinal, title: "Document", publishing: {}, variables: [] })}\n\n`))
        controller.close()
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))
    render(<AgentChat embedded active content={changedContent} title="Document" publishing={{}} variables={[]} onStateSnapshot={onStateSnapshot} onTitleChange={vi.fn()} onComplete={onComplete} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Continue" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(onStateSnapshot).not.toHaveBeenCalled())
    expect(onComplete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("keeps the composer until turn_started and dispatches one queued message after completion", async () => {
    const encoder = new TextEncoder()
    let closeFirst: (() => void) | undefined
    let firstTurnId = ""
    const first = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        closeFirst = () => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ protocolVersion: 2, sessionId: "s", turnId: firstTurnId, eventId: 1, type: "turn_finished", outcome: "completed", message: "Done" })}\n\n`))
          controller.close()
        }
      },
    })
    let secondTurnId = ""
    const second = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ protocolVersion: 2, sessionId: "s", turnId: secondTurnId, eventId: 0, type: "turn_started", acceptedAt: Date.now() })}\n\n`))
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ protocolVersion: 2, sessionId: "s", turnId: secondTurnId, eventId: 1, type: "turn_finished", outcome: "completed", message: "Done" })}\n\n`))
        controller.close()
      },
    })
    let requestCount = 0
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (!init?.body) return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
      const body = JSON.parse(String(init?.body)) as { turnId: string }
      if (requestCount++ === 0) firstTurnId = body.turnId
      else secondTurnId = body.turnId
      return Promise.resolve(new Response(requestCount === 1 ? first : second, { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "First" } })
    fireEvent.keyDown(input, { key: "Enter" })
    // A rapid duplicate Enter must not create a second durable turn.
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

  it("does not acknowledge the composer from a delta before turn_started", async () => {
    const encoder = new TextEncoder()
    let acknowledge: (() => void) | undefined
    let turnId = ""
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"text\",\"content\":\"Early output\"}\n\n"))
        acknowledge = () => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ protocolVersion: 2, sessionId: "s", turnId, eventId: 0, type: "turn_started", acceptedAt: Date.now() })}\n\n`))
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ protocolVersion: 2, sessionId: "s", turnId, eventId: 1, type: "turn_finished", outcome: "completed", message: "Done." })}\n\n`))
          controller.close()
        }
      },
    })
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      turnId = JSON.parse(String(init?.body)).turnId
      return Promise.resolve(new Response(stream, { status: 200 }))
    }))

    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Keep this draft" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await screen.findByText("Early output")
    expect(input).toHaveValue("Keep this draft")
    acknowledge?.()
    await waitFor(() => expect(input).toHaveValue(""))
  })

  it("does not lose a new-session response when the route is acknowledged", async () => {
    let turnId = ""
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        queueMicrotask(() => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "text", sessionId: "new-session", content: "Created" })}\n\n`))
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "complete", sessionId: "new-session", message: "Done" })}\n\n`))
          controller.close()
        })
      },
    })
    const onSessionIdChange = vi.fn()
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        turnId = JSON.parse(String(init?.body)).turnId
        return Promise.resolve(new Response(stream, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active content={initialContent} title="Document" publishing={{}} variables={[]} onSessionIdChange={onSessionIdChange} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Create a session" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(screen.getByText(/Created/)).toBeInTheDocument())
    expect(onSessionIdChange).toHaveBeenCalledWith("new-session")
    expect(turnId).toBeTruthy()
    vi.unstubAllGlobals()
  })

  it("recovers a disconnected stream from durable turn status", async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n")); controller.close() } })
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) return Promise.resolve(new Response(stream, { status: 200 }))
      if (url.includes("/turns/")) return Promise.resolve(new Response(JSON.stringify({ turn: { status: "completed" }, messages: [{ id: "persisted-answer", role: "assistant", content: "Recovered answer" }] }), { status: 200 }))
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
    const streams = [
      new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        controller.enqueue(encoder.encode("data: {\"type\":\"compile_request\",\"token\":\"compile-1\"}\n\n"))
        controller.close()
      } }),
      new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        controller.enqueue(encoder.encode("data: {\"type\":\"complete\",\"message\":\"Compiled\"}\n\n"))
        controller.close()
      } }),
    ]
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (calls === 0) firstTurnId = String(body.turnId)
      else compileRequest = body
      return Promise.resolve(new Response(streams[calls++], { status: 200 }))
    }))

    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} onComplete={vi.fn(async () => ({ success: true }))} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Compile it" } })
    fireEvent.keyDown(input, { key: "Enter" })
    await waitFor(() => expect(compileRequest).toBeDefined())
    expect(compileRequest).toMatchObject({ type: "compile_result", turnId: firstTurnId, resumeToken: "compile-1", ok: true, diagnostics: [] })
    expect(compileRequest).not.toHaveProperty("message")
    expect(compileRequest).not.toHaveProperty("attachments")
  })

  it("surfaces an explicit interrupted-stream error when durable recovery is unresolved", async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n")); controller.close() } })
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/api/agent")) return Promise.resolve(new Response(stream, { status: 200 }))
      if (url.includes("/turns/")) return Promise.resolve(new Response(JSON.stringify({ turn: { status: "running" } }), { status: 200 }))
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Do not lose this" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(await screen.findByRole("alert")).toHaveTextContent(/connection ended before completion/i)
    vi.unstubAllGlobals()
  })

  it("keeps a question turn resumable and sends an answer on the same turn", async () => {
    const encoder = new TextEncoder()
    let firstTurnId = ""
    let secondRequest: Record<string, unknown> | undefined
    const first = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "question", questionId: "question-1", question: "Which heading?", options: ["Intro", "Summary"], resumeToken: "resume-1" })}\n\n`))
        controller.close()
      },
    })
    const second = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        controller.enqueue(encoder.encode("data: {\"type\":\"complete\",\"message\":\"Answer received\"}\n\n"))
        controller.close()
      },
    })
    let calls = 0
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (calls++ === 0) firstTurnId = String(body.turnId)
        else secondRequest = body
        return Promise.resolve(new Response(calls === 1 ? first : second, { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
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

  it("cancels an active turn locally and persists the cancellation", async () => {
    const encoder = new TextEncoder()
    let closeStream: (() => void) | undefined
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        closeStream = () => controller.close()
      },
    })
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/api/agent")) return Promise.resolve(new Response(stream, { status: 200 }))
      if (url.includes("/cancel")) return Promise.resolve(new Response(JSON.stringify({ status: "cancelled" }), { status: 200 }))
      return Promise.resolve(new Response(JSON.stringify({ messages: [] }), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AgentChat embedded active sessionId="s" content={initialContent} title="Document" publishing={{}} variables={[]} onTitleChange={vi.fn()} />)
    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Stop this" } })
    fireEvent.keyDown(input, { key: "Enter" })
    const stop = await screen.findByRole("button", { name: "Stop agent" })
    fireEvent.click(stop)
    expect(await screen.findByText("Turn cancelled.")).toBeInTheDocument()
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/cancel"))).toBe(true))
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
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: {\"type\":\"turn_started\"}\n\n"))
        controller.enqueue(encoder.encode("data: {\"type\":\"complete\",\"message\":\"Completion-only result\"}\n\n"))
        controller.close()
      },
    })
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, { status: 200 }))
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
})
