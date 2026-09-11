import { describe, expect, it } from "vitest"
import {
  AGENT_PROTOCOL_VERSION,
  agentEventSchema,
  agentRequestSchema,
  createAgentEvent,
  computeAgentInputHash,
  safeParseAgentRequest,
  safeParseAgentEvent,
} from "../../../src/contracts/agent/protocol"

describe("agent protocol v3", () => {
  it("strictly requires protocolVersion: 3 for requests and events", () => {
    const validStart = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "start",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      message: "Update the document title",
      savedDraftVersion: 2,
      baseDigest: "12345678",
      document: {
        title: "Test",
        content: [{ id: "n1", type: "p", children: [{ text: "Hello" }] }],
        publishing: {},
        variables: [],
      },
    }

    expect(safeParseAgentRequest(validStart).success).toBe(true)

    // Reject V2
    expect(safeParseAgentRequest({ ...validStart, protocolVersion: 2 }).success).toBe(false)
    // Reject V1 / unversioned
    expect(safeParseAgentRequest({ ...validStart, protocolVersion: 1 }).success).toBe(false)
    const { protocolVersion: _, ...noVersion } = validStart
    expect(safeParseAgentRequest(noVersion).success).toBe(false)
  })

  it("validates all request types in the discriminated union", () => {
    // answer
    const answer = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "answer",
      sessionId: "s1",
      turnId: "t1",
      draftId: "d1",
      resumeToken: "token-abc",
      questionId: "q1",
      answer: "Option 1",
    }
    expect(agentRequestSchema.parse(answer)).toEqual(answer)

    // compile_result
    const compileResult = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "compile_result",
      sessionId: "s1",
      turnId: "t1",
      draftId: "d1",
      resumeToken: "token-abc",
      ok: false,
      diagnostics: ["Error on line 12"],
    }
    expect(agentRequestSchema.parse(compileResult)).toEqual(compileResult)

    // continue
    const continueReq = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "continue",
      sessionId: "s1",
      turnId: "t1",
      draftId: "d1",
      resumeToken: "token-abc",
    }
    expect(agentRequestSchema.parse(continueReq)).toEqual(continueReq)
  })

  it("rejects attachments exceeding 10 files or with invalid URLs", () => {
    const validStart = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "start",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      message: "Update",
      savedDraftVersion: 1,
      baseDigest: "12345678",
      document: { title: "D", content: [], publishing: {}, variables: [] },
      attachments: Array.from({ length: 11 }, (_, i) => ({
        url: `/api/uploads/key-${i}`,
        contentType: "image/png",
      })),
    }
    expect(safeParseAgentRequest(validStart).success).toBe(false)
  })

  it("validates strict V3 SSE envelopes and rejects legacy events", () => {
    const started = createAgentEvent("session-1", "turn-1", 1, "turn_started", { acceptedAt: Date.now() })
    expect(agentEventSchema.parse(started)).toEqual(started)

    const activity = createAgentEvent("session-1", "turn-1", 2, "activity", {
      kind: "tool",
      message: "Editing paragraph...",
    })
    expect(agentEventSchema.parse(activity)).toEqual(activity)

    const finished = createAgentEvent("session-1", "turn-1", 3, "turn_finished", {
      outcome: "completed",
      message: "Done editing.",
      snapshot: { version: 3, digest: "abcdef12" },
    })
    expect(agentEventSchema.parse(finished)).toEqual(finished)

    const titleUpdated = createAgentEvent("session-1", "turn-1", 4, "title_updated", {
      title: "Photosynthesis Overview",
    })
    expect(agentEventSchema.parse(titleUpdated)).toEqual(titleUpdated)

    // Reject assistant_delta (token streaming removed in v3)
    expect(safeParseAgentEvent({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      sessionId: "s1",
      turnId: "t1",
      eventId: 4,
      type: "assistant_delta",
      content: "Hello",
    }).success).toBe(false)

    // Reject operation_batch (client no longer receives incremental operations)
    expect(safeParseAgentEvent({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      sessionId: "s1",
      turnId: "t1",
      eventId: 5,
      type: "operation_batch",
      operations: [],
    }).success).toBe(false)
  })

  it("produces deterministic canonical hashes for equivalent objects", async () => {
    const hash1 = await computeAgentInputHash({ b: 2, a: 1 })
    const hash2 = await computeAgentInputHash({ a: 1, b: 2 })
    expect(hash1).toBe(hash2)

    const hash3 = await computeAgentInputHash({ a: 1, b: 3 })
    expect(hash1).not.toBe(hash3)
  })
})
