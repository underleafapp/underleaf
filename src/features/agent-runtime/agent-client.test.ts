import { describe, expect, it } from "vitest"
import { readSessionPayload, readTurnRecovery, readTurnSnapshotRecovery } from "./agent-client"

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
})
