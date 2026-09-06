import { describe, expect, it, vi } from "vitest"
import { agentEventSchema } from "../../../src/types/agent-protocol"
import { createAgentSseWriter, toAgentProtocolEvent } from "./stream"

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
  it("closes the owned locked writer and emits exactly one completed terminal", async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const sse = createAgentSseWriter(writer, { sessionId: "session-1", turnId: "turn-1" })
    const eventsPromise = readSse(readable)

    await sse.send({ type: "turn_started" })
    await sse.send({ type: "complete", message: "Finished." })
    await sse.send({ type: "text", content: "late output" })
    await sse.close()

    const events = await eventsPromise
    expect(events.map((event) => event.type)).toEqual(["turn_started", "turn_finished"])
    expect(events.filter((event) => event.type === "turn_finished")).toHaveLength(1)
    expect(events.every((event) => agentEventSchema.safeParse(event).success)).toBe(true)
    expect(sse.terminalSent).toBe(true)
    expect(sse.open).toBe(false)
  })

  it("makes question and cancellation boundaries explicit and terminal", async () => {
    const questionStream = new TransformStream<Uint8Array, Uint8Array>()
    const questionSse = createAgentSseWriter(questionStream.writable.getWriter(), { sessionId: "s", turnId: "t" })
    const questionEventsPromise = readSse(questionStream.readable)
    await questionSse.send({ type: "question", questionId: "q-1", resumeToken: "r-1", question: "Which title?" })
    await questionSse.send({ type: "text", content: "ignored" })
    await questionSse.close()
    const questionEvents = await questionEventsPromise
    expect(questionEvents.map((event) => event.type)).toEqual(["question", "turn_finished"])
    expect(questionEvents[1]?.outcome).toBe("waiting_user")

    const cancelStream = new TransformStream<Uint8Array, Uint8Array>()
    const cancelSse = createAgentSseWriter(cancelStream.writable.getWriter(), { sessionId: "s", turnId: "t" })
    const cancelEventsPromise = readSse(cancelStream.readable)
    await cancelSse.send({ type: "cancelled", message: "Stopped." })
    await cancelSse.close()
    const cancelEvents = await cancelEventsPromise
    expect(cancelEvents).toHaveLength(1)
    expect(cancelEvents[0]?.type).toBe("turn_cancelled")
  })

  it("maps provider failures to a versioned stable error without relying on raw text", () => {
    const event = toAgentProtocolEvent({ type: "error", code: "MODEL_UNAVAILABLE", message: "MODEL_UNAVAILABLE", retryable: true }, {
      sessionId: "session-1",
      turnId: "turn-1",
      nextEventId: 4,
    })
    expect(event).toMatchObject({
      protocolVersion: 2,
      sessionId: "session-1",
      turnId: "turn-1",
      eventId: 4,
      type: "turn_failed",
      code: "MODEL_UNAVAILABLE",
      retryable: true,
    })
    expect(agentEventSchema.parse(event).type).toBe("turn_failed")
  })

  it("validates a real terminal snapshot including its turn base digest", () => {
    const event = toAgentProtocolEvent({ type: "complete", message: "Finished.", baseDigest: "1234abcd", documentDigest: "5678abcd" }, {
      sessionId: "session-1", turnId: "turn-1", nextEventId: 2,
    })
    expect(agentEventSchema.parse(event)).toMatchObject({ type: "turn_finished", snapshot: { baseDigest: "1234abcd", documentDigest: "5678abcd" } })
  })

  it("stops accepting queued writes after the first writer failure", async () => {
    const writer = {
      write: vi.fn().mockRejectedValue(new Error("disconnected")),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as WritableStreamDefaultWriter<Uint8Array>
    const sse = createAgentSseWriter(writer, { sessionId: "s", turnId: "t" })
    await expect(sse.send({ type: "turn_started" })).rejects.toThrow("disconnected")
    await expect(sse.send({ type: "heartbeat" })).resolves.toBeUndefined()
    expect(writer.write).toHaveBeenCalledTimes(1)
    expect(sse.open).toBe(false)
  })
})
