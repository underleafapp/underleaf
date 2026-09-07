import { beforeEach, describe, expect, it, vi } from "vitest"
import { runAgentTurnWorker } from "./run-agent"
import { streamOpenAI } from "./model"
import { createAgentSseWriter } from "./stream"
import type { DocumentSnapshotV2 } from "../../../src/types/agent-protocol"

vi.mock("./model", () => ({
  AgentModelError: class AgentModelError extends Error {},
  createAgentAbortError: vi.fn(() => new Error("AGENT_ABORTED")),
  normalizeAgentModelError: vi.fn((error: unknown) => error),
  resolveAgentModelCandidates: vi.fn(() => [{ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] }]),
  streamGemini: vi.fn(),
  streamOpenAI: vi.fn(),
}))

vi.mock("./media", () => ({
  hydrateImageReferences: vi.fn(async (_db: unknown, _bucket: unknown, _user: unknown, messages: unknown[]) => messages),
}))

vi.mock("./turns", () => ({
  acquireAgentTurnLease: vi.fn(async () => ({ ok: true, leaseId: "lease-1" })),
  finishAgentTurn: vi.fn(async () => true),
  isAgentTurnCancellationRequested: vi.fn(async () => false),
  renewAgentTurnLease: vi.fn(async () => true),
  setAgentTurnWaiting: vi.fn(async () => true),
}))

vi.mock("./session", () => ({
  updateSessionProviderContextRef: vi.fn(async () => undefined),
}))

vi.mock("./messages", async () => {
  const actual = await vi.importActual("./messages")
  return {
    ...actual,
    insertChatMessageV3: vi.fn(async () => undefined),
  }
})

const initialDoc: DocumentSnapshotV2 = {
  title: "Document",
  content: [{ id: "n-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: {},
  variables: [],
}

function makeWorkerContext() {
  const events: any[] = []
  const mockWriter = {
    write: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  } as unknown as WritableStreamDefaultWriter<Uint8Array>
  const sseWriter = createAgentSseWriter(mockWriter, {
    sessionId: "session-1",
    turnId: "turn-1",
  })

  // Capture events sent through sseWriter
  const origSend = sseWriter.send.bind(sseWriter)
  sseWriter.send = async (event) => {
    events.push(event)
    return origSend(event)
  }

  const bucket = {
    put: vi.fn().mockResolvedValue(undefined),
    get: vi.fn().mockResolvedValue(null),
    delete: vi.fn().mockResolvedValue(undefined),
  } as unknown as R2Bucket

  const db = {
    prepare: vi.fn(() => ({
      bind: vi.fn(() => ({
        first: vi.fn().mockResolvedValue(null),
        run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
        all: vi.fn().mockResolvedValue({ results: [] }),
      })),
    })),
  } as unknown as D1Database

  return {
    events,
    sseWriter,
    bucket,
    db,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("runAgentTurnWorker V3 lifecycle", () => {
  it("completes turn and emits turn_finished when complete tool is invoked", async () => {
    vi.mocked(streamOpenAI).mockResolvedValueOnce({
      textContent: "All done",
      reasoningText: "",
      toolCalls: [
        {
          id: "call-1",
          name: "complete",
          args: {
            changesMade: ["Updated introduction"],
            validation: "Valid syntax",
            message: "Finished updating introduction",
          },
        },
      ],
      usage: { totalTokens: 10 },
      finishReason: "stop",
    })

    const { events, sseWriter, bucket, db } = makeWorkerContext()

    await runAgentTurnWorker({
      env: { DB: db, DATA_BUCKET: bucket } as any,
      userId: "user-1",
      userPlan: "free",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      modelPreference: "auto",
      writer: sseWriter,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any,
      initialSnapshot: initialDoc,
      baseDraftVersion: 1,
      baseDraftDigest: "1234abcd",
      userPrompt: "Update intro",
    })

    expect(events.map((e) => e.type)).toContain("turn_started")
    expect(events.map((e) => e.type)).toContain("turn_finished")
    const finishEvent = events.find((e) => e.type === "turn_finished")
    expect(finishEvent?.outcome).toBe("completed")
    expect(bucket.put).toHaveBeenCalled() // staged snapshot saved to R2
  })

  it("handles askUser tool call by transitioning to waiting_user and emitting question event", async () => {
    vi.mocked(streamOpenAI).mockResolvedValueOnce({
      textContent: "",
      reasoningText: "",
      toolCalls: [
        {
          id: "call-1",
          name: "askUser",
          args: {
            question: "Which style do you prefer?",
            options: ["Formal", "Informal"],
            questionId: "q-1",
          },
        },
      ],
      usage: { totalTokens: 10 },
      finishReason: "stop",
    })

    const { events, sseWriter, bucket, db } = makeWorkerContext()

    await runAgentTurnWorker({
      env: { DB: db, DATA_BUCKET: bucket } as any,
      userId: "user-1",
      userPlan: "free",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      modelPreference: "auto",
      writer: sseWriter,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any,
      initialSnapshot: initialDoc,
      baseDraftVersion: 1,
      baseDraftDigest: "1234abcd",
      userPrompt: "Help write essay",
    })

    expect(events.map((e) => e.type)).toContain("question")
    const questionEvent = events.find((e) => e.type === "question")
    expect(questionEvent?.question).toBe("Which style do you prefer?")
    expect(questionEvent?.options).toEqual(["Formal", "Informal"])
    expect(questionEvent?.resumeToken).toBeDefined()
  })

  it("handles compileDocument tool call by transitioning to waiting_compile and emitting compile_requested", async () => {
    vi.mocked(streamOpenAI).mockResolvedValueOnce({
      textContent: "",
      reasoningText: "",
      toolCalls: [
        {
          id: "call-1",
          name: "compileDocument",
          args: {},
        },
      ],
      usage: { totalTokens: 10 },
      finishReason: "stop",
    })

    const { events, sseWriter, bucket, db } = makeWorkerContext()

    await runAgentTurnWorker({
      env: { DB: db, DATA_BUCKET: bucket } as any,
      userId: "user-1",
      userPlan: "free",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      modelPreference: "auto",
      writer: sseWriter,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any,
      initialSnapshot: initialDoc,
      baseDraftVersion: 1,
      baseDraftDigest: "1234abcd",
      userPrompt: "Compile document",
    })

    expect(events.map((e) => e.type)).toContain("compile_requested")
    const compileEvent = events.find((e) => e.type === "compile_requested")
    expect(compileEvent?.resumeToken).toBeDefined()
    expect(compileEvent?.attempt).toBe(1)
  })

  it("injects attachment manifest into prompt text and system prompt when attachments are provided", async () => {
    vi.mocked(streamOpenAI).mockResolvedValueOnce({
      textContent: "Arranged images",
      reasoningText: "",
      toolCalls: [
        {
          id: "call-1",
          name: "complete",
          args: {
            changesMade: ["Inserted attachments"],
            validation: "Valid",
            message: "Done",
          },
        },
      ],
      usage: { totalTokens: 10 },
      finishReason: "stop",
    })

    const { events, sseWriter, bucket, db } = makeWorkerContext()

    await runAgentTurnWorker({
      env: { DB: db, DATA_BUCKET: bucket } as any,
      userId: "user-1",
      userPlan: "free",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      modelPreference: "auto",
      writer: sseWriter,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any,
      initialSnapshot: initialDoc,
      baseDraftVersion: 1,
      baseDraftDigest: "1234abcd",
      userPrompt: "Arrange these images in order",
      attachments: [
        {
          filename: "SCR-question-1.png",
          contentType: "image/png",
          size: 1024,
          url: "https://example.com/uploads/q1.png",
        },
      ],
    })

    expect(streamOpenAI).toHaveBeenCalled()
    const callArgs = vi.mocked(streamOpenAI).mock.calls[0][0]
    expect(callArgs.systemPrompt).toContain("ATTACHMENTS AVAILABLE IN THIS TURN")
    expect(callArgs.systemPrompt).toContain("insertNodes")
    const userMessage = callArgs.messages.find((m: any) => m.role === "user")
    const userText = typeof userMessage.content === "string"
      ? userMessage.content
      : userMessage.content.map((c: any) => c.text || "").join(" ")
    expect(userText).toContain("SCR-question-1.png")
    expect(userText).toContain("https://example.com/uploads/q1.png")
  })
})

