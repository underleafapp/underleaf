import { beforeEach, describe, expect, it, vi } from "vitest"
import { runAgentTurnWorker } from "./run-agent"
import { streamOpenAI, verifyDocumentState, resolveAgentModelCandidates } from "./model"
import { createAgentSseWriter } from "./stream"
import type { DocumentSnapshotV2 } from "../../../src/types/agent-protocol"

vi.mock("./model", () => ({
  AgentModelError: class AgentModelError extends Error {},
  createAgentAbortError: vi.fn(() => new Error("AGENT_ABORTED")),
  normalizeAgentModelError: vi.fn((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && typeof error.code === "string") return error
    return { code: "MODEL_UNAVAILABLE", message: "model unavailable", retryable: true }
  }),
  shouldRetryModelCandidate: vi.fn(() => true),
  resolveAgentModelCandidates: vi.fn(() => [{ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] }]),
  verifyDocumentState: vi.fn(async () => ({ ok: true, issues: [] })),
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

vi.mock("./title-generator", () => ({
  generateDocumentTitleWithGemini: vi.fn(async () => null),
}))

import { generateDocumentTitleWithGemini } from "./title-generator"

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
            changesMade: [],
            validation: "Valid syntax",
            message: "No changes were needed; the introduction is already present",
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
      userPrompt: "Describe the introduction",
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
            changesMade: [],
            validation: "Valid",
            message: "No changes were needed for this review",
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
      userPrompt: "Review these images",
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


const completeCall = { id: "finish", name: "complete", args: { changesMade: [], validation: "valid", message: "Done" } }
const compileCall = { id: "compile", name: "compileDocument", args: {} }
const modelResult = (toolCalls: any[]) => ({ textContent: "", toolCalls, usage: { totalTokens: 10 }, finishReason: "stop" })
function workerParams(ctx: ReturnType<typeof makeWorkerContext>) {
  return { env: { DB: ctx.db, DATA_BUCKET: ctx.bucket } as any, userId: "user-1", userPlan: "free", sessionId: "session-1", turnId: "turn-1", draftId: "draft-1", modelPreference: "auto", writer: ctx.sseWriter, logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any, initialSnapshot: initialDoc, baseDraftVersion: 1, baseDraftDigest: "1234abcd", userPrompt: "Edit document" }
}

describe("agent execution audit regressions", () => {
  beforeEach(() => { vi.mocked(streamOpenAI).mockReset() })
  it("finalizes a read-only answer when the provider omits the complete tool", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(streamOpenAI).mockResolvedValueOnce({
      textContent: "The document is already valid.",
      toolCalls: [],
      usage: { totalTokens: 10 },
      finishReason: "stop",
    })

    await runAgentTurnWorker({ ...workerParams(ctx), userPrompt: "Is the document valid?" })

    const finishEvent = ctx.events.find((event) => event.type === "turn_finished")
    expect(finishEvent?.outcome).toBe("completed")
    expect(finishEvent?.message).toContain("The document is already valid.")
    expect(ctx.events.find((event) => event.type === "turn_failed")).toBeUndefined()
  })

  it("rotates to a second API key after a transient provider failure", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(resolveAgentModelCandidates).mockReturnValueOnce([{
      ok: true,
      provider: "openai",
      modelName: "gpt-5.4-mini",
      apiKeys: ["key-1", "key-2"],
    }])
    vi.mocked(streamOpenAI)
      .mockRejectedValueOnce({ code: "MODEL_UNAVAILABLE", message: "overloaded", retryable: true })
      .mockResolvedValueOnce(modelResult([completeCall]))

    await runAgentTurnWorker({ ...workerParams(ctx), userPrompt: "Is this document valid?" })

    expect(vi.mocked(streamOpenAI).mock.calls.map(([call]) => call.apiKey)).toEqual(["key-1", "key-2"])
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("completed")
  })

  it("forces the native tool path for mutation requests", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([{
      ...completeCall,
      args: {
        changesMade: [],
        validation: "The requested code is already present; no changes were needed.",
        message: "No changes were needed.",
      },
    }]))

    await runAgentTurnWorker({ ...workerParams(ctx), userPrompt: "add code solutions for the questions" })

    expect(vi.mocked(streamOpenAI).mock.calls[0][0].forceToolChoice).toBe(true)
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("completed")
  })

  it("blocks completion of edited content until that exact snapshot compiles", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([{ id: "edit", name: "setTitle", args: { title: "Edited" } }, completeCall]))
      .mockResolvedValueOnce(modelResult([compileCall]))
    await runAgentTurnWorker(workerParams(ctx))
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("waiting_compile")
    const feedback = JSON.stringify(vi.mocked(streamOpenAI).mock.calls[1][0].messages)
    expect(feedback).toContain("fix any errors before calling complete")
  })
  it("does not execute a completion after a preceding tool fails", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([{ id: "bad-edit", name: "removeNodes", args: { nodeIds: ["missing"] } }, completeCall]))
      .mockResolvedValueOnce(modelResult([{ id: "question", name: "askUser", args: { question: "Which section?" } }]))
    await runAgentTurnWorker(workerParams(ctx))
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("waiting_user")
    expect(JSON.stringify(vi.mocked(streamOpenAI).mock.calls[1][0].messages)).toContain("earlier operation in this batch failed")
  })
  it("rejects claimed changes after a failed edit in an earlier model step", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([{ id: "bad-insert", name: "insertNodes", args: { nodes: [{ id: "n-1", type: "p", children: [{ text: "duplicate" }] }] } }]))
      .mockResolvedValueOnce(modelResult([{ id: "false-complete", name: "complete", args: { changesMade: ["Added code"], validation: "valid", message: "Added the code" } }]))
      .mockResolvedValueOnce(modelResult([{ id: "question", name: "askUser", args: { question: "Which code should be inserted?" } }]))

    await runAgentTurnWorker({ ...workerParams(ctx), userPrompt: "Add code to the document" })

    const feedback = JSON.stringify(vi.mocked(streamOpenAI).mock.calls[2][0].messages)
    expect(feedback).toContain("staged document digest is unchanged")
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("waiting_user")
  })
  it("uses the actual staged diff in the completion message", async () => {
    const ctx = makeWorkerContext()
    const saved = new Map<string, string>()
    vi.mocked(ctx.bucket.put).mockImplementation(async (key: string, body: any) => { saved.set(key, body); return {} as any })
    vi.mocked(ctx.bucket.get).mockImplementation(async (key: string) => saved.has(key) ? { text: async () => saved.get(key)! } as any : null)
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([{ id: "edit", name: "setTitle", args: { title: "Verified title" } }, compileCall]))
    const params = workerParams(ctx)
    await runAgentTurnWorker(params)
    expect(ctx.events.find((event) => event.type === "activity" && event.kind === "edit")?.message).toBe("Updating the document title")

    const resumed = makeWorkerContext()
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([completeCall]))
    await runAgentTurnWorker({ ...params, initialSnapshot: undefined, writer: resumed.sseWriter, resumeInput: { type: "compile_result", resumeToken: "token", ok: true, diagnostics: [] } })

    const finishEvent = resumed.events.find((event) => event.type === "turn_finished")
    expect(finishEvent?.message).toContain("Verified changes: updated the document title")
  })
  it("uses the critic as a secondary gate and feeds failures back to the model", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(verifyDocumentState).mockResolvedValueOnce({ ok: false, issues: ["Requested code is missing"] })
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([completeCall]))
      .mockResolvedValueOnce(modelResult([{ id: "question", name: "askUser", args: { question: "What code should be added?" } }]))

    await runAgentTurnWorker({ ...workerParams(ctx), userPrompt: "Review this document" })

    const feedback = JSON.stringify(vi.mocked(streamOpenAI).mock.calls[1][0].messages)
    expect(feedback).toContain("Final document verification failed")
    expect(ctx.events.find((event) => event.type === "turn_finished")?.outcome).toBe("waiting_user")
  })
  it("retains compile attempt counts and successful verification across resume", async () => {
    const ctx = makeWorkerContext()
    const saved = new Map<string, string>()
    vi.mocked(ctx.bucket.put).mockImplementation(async (key: string, body: any) => { saved.set(key, body); return {} as any })
    vi.mocked(ctx.bucket.get).mockImplementation(async (key: string) => saved.has(key) ? { text: async () => saved.get(key)! } as any : null)
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([{ id: "edit", name: "setTitle", args: { title: "Edited" } }, compileCall]))
    const params = workerParams(ctx)
    await runAgentTurnWorker(params)
    const resumed = makeWorkerContext()
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([completeCall]))
    await runAgentTurnWorker({ ...params, initialSnapshot: undefined, writer: resumed.sseWriter, resumeInput: { type: "compile_result", resumeToken: "token", ok: true, diagnostics: [] } })
    expect(resumed.events.find((event) => event.type === "turn_finished")?.outcome).toBe("completed")
    expect(JSON.parse(saved.get("agent-checkpoints/user-1/session-1/turn-1/staged.json")!).payload.compileAttempts).toBe(1)
  })
  it("does not accept a successful compile after another edit", async () => {
    const ctx = makeWorkerContext()
    const saved = new Map<string, string>()
    vi.mocked(ctx.bucket.put).mockImplementation(async (key: string, body: any) => { saved.set(key, body); return {} as any })
    vi.mocked(ctx.bucket.get).mockImplementation(async (key: string) => saved.has(key) ? { text: async () => saved.get(key)! } as any : null)
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([compileCall]))
    const params = workerParams(ctx)
    await runAgentTurnWorker(params)
    const resumed = makeWorkerContext()
    vi.mocked(streamOpenAI)
      .mockResolvedValueOnce(modelResult([{ id: "edit", name: "setTitle", args: { title: "Changed after verification" } }, completeCall]))
      .mockResolvedValueOnce(modelResult([compileCall]))
    await runAgentTurnWorker({ ...params, initialSnapshot: undefined, writer: resumed.sseWriter, resumeInput: { type: "compile_result", resumeToken: "token", ok: true, diagnostics: [] } })
    expect(resumed.events.find((event) => event.type === "compile_requested")?.attempt).toBe(2)
  })

  it("auto-titles untitled document with Gemini on the first message", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(generateDocumentTitleWithGemini).mockResolvedValueOnce("Quantum Teleportation")
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([completeCall]))

    await runAgentTurnWorker({
      ...workerParams(ctx),
      initialSnapshot: {
        title: "Untitled document",
        content: [{ id: "n-1", type: "p", children: [{ text: "Quantum states correlation" }] }],
        publishing: {},
        variables: [],
      },
      userPrompt: "What is quantum teleportation?",
    })

    // Emits title_updated and activity events
    const titleEvent = ctx.events.find((e) => e.type === "title_updated")
    expect(titleEvent).toBeDefined()
    expect(titleEvent?.title).toBe("Quantum Teleportation")

    const activityEvent = ctx.events.find((e) => e.type === "activity" && e.kind === "title")
    expect(activityEvent?.message).toBe('Titled document "Quantum Teleportation"')

    // Saves stagedSnapshot with the new title
    const putCalls = vi.mocked(ctx.bucket.put).mock.calls
    const firstPut = putCalls.find((c) => (c[0] as string).includes("staged.json"))
    expect(firstPut).toBeDefined()
    const parsedSnapshot = JSON.parse(firstPut![1] as string)
    expect(parsedSnapshot.payload.title).toBe("Quantum Teleportation")
  })

  it("does not auto-title when document already has a custom title", async () => {
    const ctx = makeWorkerContext()
    vi.mocked(generateDocumentTitleWithGemini).mockResolvedValueOnce("Should Not Use")
    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([completeCall]))

    await runAgentTurnWorker({
      ...workerParams(ctx),
      initialSnapshot: {
        title: "My Custom Research Paper",
        content: [{ id: "n-1", type: "p", children: [{ text: "Hello" }] }],
        publishing: {},
        variables: [],
      },
      userPrompt: "Is this document valid?",
    })

    expect(generateDocumentTitleWithGemini).not.toHaveBeenCalled()
    expect(ctx.events.find((e) => e.type === "title_updated")).toBeUndefined()
  })

  it("does not auto-title when it is a subsequent turn in the session", async () => {
    const ctx = makeWorkerContext()
    // Simulate turnsCount > 1
    vi.mocked(ctx.db.prepare).mockReturnValueOnce({
      bind: vi.fn(() => ({
        first: vi.fn().mockResolvedValue({ count: 2 }),
      })),
    } as any)

    vi.mocked(streamOpenAI).mockResolvedValueOnce(modelResult([completeCall]))

    await runAgentTurnWorker({
      ...workerParams(ctx),
      initialSnapshot: {
        title: "Untitled document",
        content: [{ id: "n-1", type: "p", children: [{ text: "Hello" }] }],
        publishing: {},
        variables: [],
      },
      userPrompt: "Second turn prompt",
    })

    expect(generateDocumentTitleWithGemini).not.toHaveBeenCalled()
    expect(ctx.events.find((e) => e.type === "title_updated")).toBeUndefined()
  })
})
