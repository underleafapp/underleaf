import { describe, expect, it, vi } from "vitest"
import { agentEventSchema } from "../../../src/types/agent-protocol"
import { createAgentSseWriter } from "./stream"

async function readSse(readable: ReadableStream<Uint8Array>): Promise<Record<string, unknown>[]> {
  const reader = readable.getReader()
  const decoder = new TextDecoder()
  const events: Record<string, unknown>[] = []
  let buffer = ""
  while (true) {
    const next = await reader.read()
    if (next.done) break
    buffer += decoder.decode(next.value, { stream: true })
    for (const frame of buffer.split("\n\n").slice(0, -1)) {
      const line = frame.split("\n").find((entry) => entry.startsWith("data: "))
      if (line) events.push(JSON.parse(line.slice(6)) as Record<string, unknown>)
    }
    const frames = buffer.split("\n\n")
    buffer = frames[frames.length - 1] ?? ""
  }
  return events
}

describe("agent SSE lifecycle", () => {
  it("emits strictly validated V3 events with monotonic sequence and terminal status", async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const sse = createAgentSseWriter(writer, { sessionId: "session-1", turnId: "turn-1" })
    const eventsPromise = readSse(readable)

    await sse.sendEvent("turn_started", { acceptedAt: Date.now() })
    await sse.sendEvent("activity", { kind: "edit", message: "Inserting section heading" })
    await sse.sendEvent("turn_finished", { outcome: "completed", message: "Done." })
    // Extra terminal event should be ignored
    await sse.sendEvent("turn_failed", { code: "LATE_ERROR", message: "Late error" })
    await sse.close()

    const events = await eventsPromise
    expect(events.map((event) => event.type)).toEqual(["turn_started", "activity", "turn_finished"])
    expect(events[0].eventId).toBe(1)
    expect(events[1].eventId).toBe(2)
    expect(events[2].eventId).toBe(3)
    expect(events.every((event) => agentEventSchema.safeParse(event).success)).toBe(true)
    expect(sse.terminalSent).toBe(true)
    expect(sse.open).toBe(false)
  })

  it("handles question events with resumeToken and options", async () => {
    const stream = new TransformStream<Uint8Array, Uint8Array>()
    const sse = createAgentSseWriter(stream.writable.getWriter(), { sessionId: "s", turnId: "t" })
    const eventsPromise = readSse(stream.readable)

    await sse.sendEvent("question", {
      questionId: "q-1",
      question: "Which citation format?",
      options: ["IEEE", "APA"],
      resumeToken: "resume-1",
    })
    await sse.close()

    const events = await eventsPromise
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: "question",
      questionId: "q-1",
      question: "Which citation format?",
      options: ["IEEE", "APA"],
      resumeToken: "resume-1",
    })
    expect(agentEventSchema.safeParse(events[0]).success).toBe(true)
  })

  it("handles turn_cancelled event as a terminal envelope", async () => {
    const stream = new TransformStream<Uint8Array, Uint8Array>()
    const sse = createAgentSseWriter(stream.writable.getWriter(), { sessionId: "s", turnId: "t" })
    const eventsPromise = readSse(stream.readable)

    await sse.sendEvent("turn_cancelled", { message: "Cancelled by user" })
    await sse.close()

    const events = await eventsPromise
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: "turn_cancelled",
      message: "Cancelled by user",
    })
    expect(sse.terminalSent).toBe(true)
  })

  it("gracefully absorbs writer failure on client disconnect without crashing", async () => {
    const writer = {
      write: vi.fn().mockRejectedValue(new Error("client disconnected")),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as WritableStreamDefaultWriter<Uint8Array>

    const sse = createAgentSseWriter(writer, { sessionId: "s", turnId: "t" })
    await expect(sse.sendEvent("turn_started", { acceptedAt: 123 })).resolves.toBeUndefined()
    expect(sse.open).toBe(false)
    // Subsequent write is a no-op
    await expect(sse.sendEvent("heartbeat", {})).resolves.toBeUndefined()
    expect(writer.write).toHaveBeenCalledTimes(1)
  })
})

it("continues background execution when a client stops consuming SSE", async () => {
  vi.useFakeTimers()
  try {
    const writer = { write: vi.fn(() => new Promise(() => {})), abort: vi.fn(async () => {}), close: vi.fn(async () => {}) } as any
    const stream = createAgentSseWriter(writer, { sessionId: "s", turnId: "t" })
    const sending = stream.sendEvent("turn_started", { acceptedAt: 1 })
    await vi.advanceTimersByTimeAsync(10_000)
    await sending
    expect(stream.open).toBe(false)
    await stream.sendEvent("turn_finished", { outcome: "completed" })
    expect(stream.lastEventId).toBe(2)
    expect(writer.write).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})
