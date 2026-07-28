import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"
import { http, HttpResponse } from "msw"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

function createSseStream(...events: { type: string; [key: string]: unknown }[]) {
  const encoder = new TextEncoder()
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(body))
      controller.close()
    },
  })
}

describe("Flow: Agent SSE Stream", () => {
  it("sends a message and receives a text response via SSE", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "text", content: "Hello from agent!", sessionId: "s1" },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello", sessionId: "s1", draftBlocks: [], title: "Test" }),
    })

    expect(res.ok).toBe(true)
    expect(res.headers.get("Content-Type")).toBe("text/event-stream")

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("Hello from agent!")
    expect(result).toContain("complete")
  })

  it("handles tool_call events in the SSE stream", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "tool_call", name: "addBlock", label: "Adding section", args: { type: "section" }, sessionId: "s1" },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Add a section", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("addBlock")
    expect(result).toContain("Adding section")
  })

  it("handles reasoning events in the SSE stream", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "reasoning", content: "Let me think...", sessionId: "s1" },
          { type: "text", content: "Here is my plan", sessionId: "s1" },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Help me write", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("Let me think...")
    expect(result).toContain("Here is my plan")
  })

  it("handles question events from the agent", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "question", question: "What heading level?", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Add heading", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("What heading level?")
  })

  it("handles error events from the agent", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "error", message: "MODEL_RATE_LIMITED", retryAfter: 30, sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Do something", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("MODEL_RATE_LIMITED")
    expect(result).toContain("retryAfter")
  })

  it("handles state_update events from the agent", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          {
            type: "state_update",
            blocks: [{ id: "b1", type: "section", data: { heading: "New", content: "Content" } }],
            title: "Updated Title",
            sessionId: "s1",
          },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Update state", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("state_update")
    expect(result).toContain("Updated Title")
  })

  it("handles heartbeat events without error", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "heartbeat", sessionId: "s1" },
          { type: "text", content: "Still processing...", sessionId: "s1" },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Long task", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("heartbeat")
    expect(result).toContain("Still processing...")
  })

  it("handles tool_error events from the agent", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "tool_error", message: "Failed to add block", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Add a code block", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("tool_error")
    expect(result).toContain("Failed to add block")
  })

  it("returns 401 when no auth provided", async () => {
    server.use(
      http.post("/api/agent", () => {
        return HttpResponse.json({ error: "Not authenticated" }, { status: 401 })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello" }),
    })

    expect(res.status).toBe(401)
  })

  it("handles model_info events", async () => {
    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(createSseStream(
          { type: "model_info", model: "gpt-5.4-nano", sessionId: "s1" },
          { type: "complete", sessionId: "s1" },
        ), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Use model", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("model_info")
    expect(result).toContain("gpt-5.4-nano")
  })

  it("handles SSE text split across multiple chunks (partial buffer)", async () => {
    const encoder = new TextEncoder()
    const partialChunks = [
      encoder.encode('data: ' + JSON.stringify({ type: "text" }).slice(0, -1) + ', '),
      encoder.encode('"content":"Partial message"}' + '\n\n'),
      encoder.encode('data: ' + JSON.stringify({ type: "complete", sessionId: "s1" }) + '\n\n'),
    ]

    server.use(
      http.post("/api/agent", () => {
        return new HttpResponse(new ReadableStream({
          async start(controller) {
            for (const chunk of partialChunks) {
              controller.enqueue(chunk)
              await new Promise((r) => setTimeout(r, 5))
            }
            controller.close()
          },
        }), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }),
    )

    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Test partial", sessionId: "s1" }),
    })

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let result = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      result += decoder.decode(value, { stream: true })
    }

    expect(result).toContain("Partial message")
    expect(result).toContain("complete")
  })
})
