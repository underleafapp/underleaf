import { afterEach, describe, expect, it, vi } from "vitest"
import { consumeAgentStream, postAgentRequest, readSessionPayload, readTurnRecovery, readTurnSnapshotRecovery } from "./agent-client"

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as unknown as { underleafDesktop?: unknown }).underleafDesktop
})

const recoveryPayload = {
  protocolVersion: 3,
  sessionId: "session-1",
  turnId: "turn-1",
  draftId: "draft-1",
  status: "completed",
  acknowledged: false,
  lastEventId: 0,
  snapshotMetadata: { baseDraftVersion: 0, baseDraftDigest: "00000000" },
  stagedSnapshot: null,
  messages: [],
}

describe("agent response contracts", () => {
  it("includes credentials for desktop agent requests whose API has another origin", async () => {
    ;(window as unknown as { underleafDesktop?: unknown }).underleafDesktop = {}
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"))
    vi.stubGlobal("fetch", fetchMock)

    await postAgentRequest({ type: "start", sessionId: "session-1", draftId: "draft-1", message: "Hello" }, "user-1", new AbortController().signal)

    expect(fetchMock).toHaveBeenCalledWith("https://underleaf.xyz/api/agent", expect.objectContaining({ credentials: "include", headers: expect.objectContaining({ "x-user-id": "user-1" }) }))
  })
  it("rejects legacy recovery payloads and malformed messages", async () => {
    await expect(readTurnRecovery(new Response(JSON.stringify({ ...recoveryPayload, turn: { status: "completed" } })))).rejects.toThrow()
    await expect(readTurnRecovery(new Response(JSON.stringify({ ...recoveryPayload, messages: [{ id: "message-1", content: { question: "legacy" } }] })))).rejects.toThrow()
  })

  it("rejects malformed snapshot-only payloads", async () => {
    await expect(readTurnSnapshotRecovery(new Response(JSON.stringify({ stagedSnapshot: { content: [], title: "Document", publishing: {}, variables: [], cloudVersion: "2", digest: "deadbeef" } })))).rejects.toThrow()
    await expect(readTurnSnapshotRecovery(new Response(JSON.stringify({ status: "completed", turn: { status: "completed" } })))).rejects.toThrow()
  })

  it("rejects legacy session message content", async () => {
    await expect(readSessionPayload(new Response(JSON.stringify({
      messages: [{
        id: "message-1",
        turnId: "turn-1",
        sequence: 1,
        role: "assistant",
        displayKind: "question",
        content: { question: "legacy" },
        createdAt: 1,
      }],
    })))).rejects.toThrow()
  })

  it("reports an empty or malformed stream instead of treating it as an accepted turn", async () => {
    const signal = new AbortController().signal
    const empty = await consumeAgentStream(new Response(null), { sessionId: "session-1", signal, onEvent: () => undefined })
    expect(empty).toMatchObject({ turnId: "", receivedTerminal: false, receivedEvent: false })

    const malformed = await consumeAgentStream(new Response("data: {\"not\":\"an agent event\"}\n\n"), {
      sessionId: "session-1",
      signal,
      onEvent: () => undefined,
    })
    expect(malformed).toMatchObject({ receivedTerminal: false, receivedEvent: false, malformedEvents: 1 })
  })

  it("keeps the first valid turn id when the start request did not include one", async () => {
    const events: unknown[] = []
    const result = await consumeAgentStream(new Response(`data: ${JSON.stringify({
      protocolVersion: 3,
      sessionId: "session-1",
      turnId: "turn-1",
      eventId: 1,
      type: "turn_started",
      acceptedAt: 1,
    })}\n\n`), {
      sessionId: "session-1",
      signal: new AbortController().signal,
      onEvent: (event) => events.push(event),
    })
    expect(result).toMatchObject({ turnId: "turn-1", receivedEvent: true })
    expect(events).toHaveLength(1)
  })
})
