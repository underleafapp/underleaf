import { describe, expect, it, vi } from "vitest"
import { createAgentEvent, type AgentEvent } from "../../../src/types/agent-protocol"
import { createAgentEventStream } from "./event-stream"

function createWriter() {
  return {
    write: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    abort: vi.fn().mockResolvedValue(undefined),
  }
}

describe("validated agent event stream port", () => {
  it("frames heartbeats and validates direct event emission", async () => {
    const writer = createWriter()
    const stream = createAgentEventStream(writer as unknown as WritableStreamDefaultWriter<Uint8Array>, { sessionId: "session-1", turnId: "turn-1" })

    await stream.heartbeat()
    expect(stream.lastEventId).toBe(1)
    const frame = new TextDecoder().decode(writer.write.mock.calls[0]?.[0])
    expect(frame).toContain("id: 1\n")
    expect(JSON.parse(frame.split("data: ")[1]?.trim() ?? "{}")).toMatchObject({
      type: "heartbeat",
      sessionId: "session-1",
      turnId: "turn-1",
    })

    await stream.emit(createAgentEvent("session-1", "turn-1", 5, "heartbeat", {}))
    expect(stream.lastEventId).toBe(5)
    await expect(stream.emit(createAgentEvent("session-1", "turn-1", 4, "heartbeat", {})))
      .rejects.toThrow("monotonically")
    await expect(stream.emit(createAgentEvent("another-session", "turn-1", 6, "heartbeat", {})))
      .rejects.toThrow("does not belong")
    await expect(stream.emit({} as AgentEvent)).rejects.toThrow()
    expect(writer.write).toHaveBeenCalledTimes(2)
  })

  it("closes the transport at most once", async () => {
    const writer = createWriter()
    const stream = createAgentEventStream(writer as unknown as WritableStreamDefaultWriter<Uint8Array>, { sessionId: "s", turnId: "t" })

    await Promise.all([stream.close(), stream.close(), stream.close()])

    expect(writer.close).toHaveBeenCalledOnce()
    expect(stream.open).toBe(false)
  })

  it("times out blocked writes using the configured backpressure budget", async () => {
    vi.useFakeTimers()
    try {
      const writer = {
        write: vi.fn(() => new Promise<void>(() => {})),
        close: vi.fn().mockResolvedValue(undefined),
        abort: vi.fn().mockResolvedValue(undefined),
      } as unknown as WritableStreamDefaultWriter<Uint8Array>
      const stream = createAgentEventStream(writer, { sessionId: "s", turnId: "t" }, { backpressureTimeoutMs: 5 })
      const sending = stream.sendEvent("heartbeat", {})
      await vi.advanceTimersByTimeAsync(5)
      await sending

      expect(stream.open).toBe(false)
      expect(writer.abort).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
})
