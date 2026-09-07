import { describe, expect, it } from "vitest"
import { SseParser, decodeAgentEvent } from "./agent-stream"

describe("SseParser", () => {
  it("handles arbitrary chunk boundaries, CRLF, multiline data and comments", () => {
    const parser = new SseParser()
    const output = [
      parser.feed(": keep-alive\r\n\r\nevent: message\r\ndata: {\"a\":\r"),
      parser.feed("data: 1,\n"),
      parser.feed("data: \"b\"}\r\n\r\n"),
    ].flat()
    expect(output).toEqual([{ event: "message", data: '{"a":\n1,\n"b"}' }])
  })

  it("does not dispatch when CRLF is split between chunks", () => {
    const parser = new SseParser()
    expect(parser.feed("data: first\r")).toEqual([])
    expect(parser.feed("\ndata: second\r\n\r\n")).toEqual([{ data: "first\nsecond" }])
  })

  it("flushes an unterminated final event", () => {
    const parser = new SseParser()
    expect(parser.feed("data: {\"type\":\"heartbeat\"}"),).toEqual([])
    expect(parser.flush()).toEqual([{ data: '{"type":"heartbeat"}' }])
  })

  it("ignores unknown fields and preserves event ids/retry values", () => {
    const parser = new SseParser()
    expect(parser.feed("foo: ignored\nid: 7\nretry: 1000\ndata: ok\n\n")).toEqual([{ data: "ok", id: "7", retry: 1000 }])
  })
})

describe("decodeAgentEvent", () => {
  it("normalizes a validated v3 activity event", () => {
    expect(
      decodeAgentEvent(
        JSON.stringify({
          protocolVersion: 3,
          sessionId: "s",
          turnId: "t",
          eventId: 1,
          type: "activity",
          kind: "text",
          message: "Hello",
        }),
      ),
    ).toMatchObject({
      protocolVersion: 3,
      sessionId: "s",
      turnId: "t",
      eventId: 1,
      type: "activity",
      kind: "text",
      message: "Hello",
    })
  })

  it("accepts a real v3 turn_finished event carrying snapshot", () => {
    expect(
      decodeAgentEvent(
        JSON.stringify({
          protocolVersion: 3,
          sessionId: "s",
          turnId: "t",
          eventId: 2,
          type: "turn_finished",
          outcome: "completed",
          message: "Done.",
          snapshot: { version: 2, digest: "5678abcd" },
        }),
      ),
    ).toMatchObject({
      protocolVersion: 3,
      sessionId: "s",
      turnId: "t",
      eventId: 2,
      type: "turn_finished",
      outcome: "completed",
      message: "Done.",
      snapshot: { version: 2, digest: "5678abcd" },
    })
  })

  it("rejects legacy v2 events, malformed events, and unknown legacy events", () => {
    expect(
      decodeAgentEvent(
        JSON.stringify({
          protocolVersion: 2,
          sessionId: "s",
          turnId: "t",
          eventId: 1,
          type: "assistant_delta",
          content: "Hello",
          kind: "text",
        }),
      ),
    ).toBeNull()
    expect(
      decodeAgentEvent(
        JSON.stringify({
          protocolVersion: 3,
          sessionId: "s",
          turnId: "t",
          eventId: 1,
          type: "activity",
        }),
      ),
    ).toBeNull()
    expect(
      decodeAgentEvent(
        JSON.stringify({
          type: "secret_internal_event",
          content: "do not render",
        }),
      ),
    ).toBeNull()
  })
})
