import { describe, expect, it } from "vitest"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import {
  AI_ANSWER_REQUEST_SCHEMA,
  AI_APPLY_TURN_RESULT_SCHEMA,
  AI_RESUME_REQUEST_SCHEMA,
  AI_TURN_READ_RESULT_SCHEMA,
  AI_TURN_SUMMARY_SCHEMA,
} from "./runtime-workflows"

const waitingTurn = {
  sessionId: "session-1",
  turnId: "turn-1",
  status: "waiting_user",
  createdAt: "2026-10-11T12:00:00.000Z",
  updatedAt: "2026-10-11T12:01:00.000Z",
  canCancel: false,
  resume: {
    handle: "opaque-resume-handle",
    kind: "answer",
    questionId: "question-1",
    question: "Which style should I use?",
    options: ["formal", "concise"],
  },
  snapshot: { baseDraftVersion: 3, staged: false, acknowledged: false },
}

describe("shared AI turn contracts", () => {
  it("exposes only sanitized question resume handles and bounded recovery metadata", () => {
    expect(AI_TURN_SUMMARY_SCHEMA.safeParse(waitingTurn).success).toBe(true)
    expect(AI_TURN_SUMMARY_SCHEMA.safeParse({
      ...waitingTurn,
      resume: { ...waitingTurn.resume, resumeToken: "server-bearer-token" },
    }).success).toBe(false)
    expect(AI_TURN_SUMMARY_SCHEMA.safeParse({
      ...waitingTurn,
      resume: { handle: "opaque", kind: "answer" },
    }).success).toBe(false)
  })

  it("keeps answer, compile-result, and continuation payloads distinct", () => {
    expect(AI_ANSWER_REQUEST_SCHEMA.safeParse({
      profile: "work", sessionId: "session-1", turnId: "turn-1", resumeHandle: "opaque",
      questionId: "question-1", answer: "Formal.",
    }).success).toBe(true)
    expect(AI_RESUME_REQUEST_SCHEMA.safeParse({
      profile: "work", sessionId: "session-1", turnId: "turn-1", resumeHandle: "opaque",
      type: "compile_result", ok: false, diagnostics: ["Missing font"],
    }).success).toBe(true)
    expect(AI_RESUME_REQUEST_SCHEMA.safeParse({
      profile: "work", sessionId: "session-1", turnId: "turn-1", resumeHandle: "opaque", type: "continue",
    }).success).toBe(true)
    expect(AI_RESUME_REQUEST_SCHEMA.safeParse({
      profile: "work", sessionId: "session-1", turnId: "turn-1", resumeHandle: "opaque",
      type: "answer", questionId: "question-1", answer: "Formal.",
    }).success).toBe(false)
  })

  it("bounds turn transcript pages and returns the applied shared operation result", () => {
    expect(AI_TURN_READ_RESULT_SCHEMA.safeParse({
      turn: waitingTurn,
      messages: [{ id: "message-1", turnId: "turn-1", sequence: 1, role: "assistant", displayKind: "question", content: "Choose a style.", createdAt: "2026-10-11T12:00:00.000Z" }],
      truncated: false,
    }).success).toBe(true)
    expect(AI_TURN_READ_RESULT_SCHEMA.safeParse({ turn: waitingTurn, messages: Array(101).fill({}), truncated: true }).success).toBe(false)
    expect(AI_APPLY_TURN_RESULT_SCHEMA.safeParse({
      turn: { ...waitingTurn, status: "completed", resume: undefined, snapshot: { ...waitingTurn.snapshot, staged: false, acknowledged: true } },
      operation: {
        apiVersion: AGENT_API_VERSION,
        ok: true,
        operationId: "apply-turn-1",
        target: { kind: "cloud", profile: "work", documentId: "doc-1" },
        applied: true,
        persisted: true,
        writeKnown: true,
        revision: "r4",
        changes: { inserted: [], updated: ["paragraph-1"], removed: [] },
        diagnostics: [],
      },
    }).success).toBe(true)
  })
})
