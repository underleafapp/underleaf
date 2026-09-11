import { describe, expect, it } from "vitest"
import {
  mapAgentTurnRowV3,
  mapQueuedSubmissionRow,
  mapSessionRowV3,
  mapTurnSteerRow,
} from "./row-mappers"

describe("agent database row mappers", () => {
  it("maps turn rows with validated status and millisecond timestamps", () => {
    expect(mapAgentTurnRowV3({
      user_id: "user-1",
      turn_id: "turn-1",
      session_id: "session-1",
      draft_id: "draft-1",
      status: "running",
      input_hash: "hash",
      base_draft_version: "3",
      base_draft_digest: "digest",
      resume_kind: "answer",
      resume_payload: JSON.stringify({ questionId: "q-1" }),
      last_event_id: 4,
      cancel_requested: 1,
      lease_expires_at: 100,
      created_at: 10,
      updated_at: 11,
    })).toMatchObject({
      userId: "user-1",
      turnId: "turn-1",
      status: "running",
      baseDraftVersion: 3,
      resumeKind: "answer",
      resumePayload: { questionId: "q-1" },
      cancelRequested: true,
      leaseExpiresAt: 100_000,
      createdAt: 10_000,
      updatedAt: 11_000,
    })

    expect(mapAgentTurnRowV3({ status: "not-a-status" }).status).toBe("failed")
  })

  it("maps sessions and preserves optional references", () => {
    expect(mapSessionRowV3({
      user_id: "user-1",
      id: "session-1",
      draft_id: "draft-1",
      conversation_title: "Chat",
      active_turn_id: "turn-1",
      provider_context_ref: "provider-1",
      created_at: "20",
      updated_at: "21",
    })).toEqual({
      userId: "user-1",
      id: "session-1",
      draftId: "draft-1",
      conversationTitle: "Chat",
      activeTurnId: "turn-1",
      providerContextRef: "provider-1",
      createdAt: 20_000,
      updatedAt: 21_000,
    })
  })

  it("maps queue and steering rows defensively", () => {
    expect(mapQueuedSubmissionRow({
      id: "queued-1",
      session_id: "session-1",
      client_message_id: "client-1",
      message: "queued",
      attachments: JSON.stringify([]),
      reasoning_effort: "high",
      position: -2,
      status: "unknown",
      created_at: 30,
      updated_at: 31,
    })).toMatchObject({
      id: "queued-1",
      message: "queued",
      attachments: [],
      reasoningEffort: "high",
      position: 0,
      status: "pending",
      createdAt: 30_000,
      updatedAt: 31_000,
    })

    expect(mapTurnSteerRow({
      id: "steer-1",
      session_id: "session-1",
      target_turn_id: "turn-1",
      client_message_id: "client-2",
      input: "steer",
      attachments: "not-json",
      status: "unknown",
      claimed_at: "40",
      applied_at: 41,
      created_at: 42,
      updated_at: 43,
    })).toMatchObject({
      id: "steer-1",
      input: "steer",
      attachments: [],
      status: "accepted",
      claimedAt: 40_000,
      appliedAt: 41_000,
    })
  })
})
