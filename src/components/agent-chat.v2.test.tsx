import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { AgentChat } from "./agent-chat"
import { computeDocumentDigest } from "@/lib/document-digest"

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ effectiveUserId: "user-1", user: { plan: "free" } }),
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

const initialContent = [{ id: "a", type: "p", children: [{ text: "A" }] }]
const finalContent = [...initialContent, { id: "b", type: "p", children: [{ text: "B" }] }]

describe("V2 agent stream reconciliation", () => {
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
})
