import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import { ChatSidebar } from "./chat-sidebar"
import { resetDocumentStore } from "@/editor/document/store"

const authState = { effectiveUserId: "user-1", user: { id: "user-1", plan: "free" } }

vi.mock("@/lib/auth", () => ({
  useAuth: () => authState,
}))

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

vi.mock("@/editor/export/typst/compile", () => ({
  compilePlateToPdf: vi.fn(async () => ({ sourceMap: [], diagnostics: [] })),
}))

const initialContent = [{ id: "initial", type: "p", children: [{ text: "Before" }] }]

function makeEditor(): PlateEditor {
  const editor = {
    children: [...initialContent],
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

function makeEvent(type: string, payload: Record<string, unknown>, eventId = 1, sid = "session-1", tid = "turn-1") {
  return { protocolVersion: 3, sessionId: sid, turnId: tid, eventId, type, ...payload }
}

function sseString(event: Record<string, unknown>) {
  return `id: ${event.eventId}\ndata: ${JSON.stringify(event)}\n\n`
}

beforeEach(() => {
  resetDocumentStore()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("ChatSidebar completed agent reconciliation", () => {
  it("keeps migrated media canonical through a normal completed turn", async () => {
    const editor = makeEditor()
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
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/api/agent")) {
        const { sessionId: sid, turnId: tid } = JSON.parse(String(init?.body)) as { sessionId: string; turnId: string }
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
      if (url.includes("/api/sessions?") || url.includes("/api/sessions/")) {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }))
      }
      if (url.includes("/turns/") && init?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({ acknowledged: true }), { status: 200 }))
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    })
    vi.stubGlobal("fetch", fetchMock)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <ChatSidebar editor={editor} open onOpenChange={vi.fn()} contentOnly />
      </QueryClientProvider>,
    )

    const input = screen.getByPlaceholderText("Ask for document edits…")
    fireEvent.change(input, { target: { value: "Add a figure" } })
    fireEvent.keyDown(input, { key: "Enter" })

    await waitFor(() => expect(editor.children).toEqual([{
      ...rawMedia,
      caption: [{ text: "Figure" }],
    }]))
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes("/turns/") && (init as RequestInit | undefined)?.method === "POST")).toBe(true)
  })
})
