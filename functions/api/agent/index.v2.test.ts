import { beforeEach, describe, expect, it, vi } from "vitest"
import { computeAgentInputHash, type DocumentSnapshotV2 } from "../../../src/types/agent-protocol"

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  isRateLimited: vi.fn(),
  resolveAgentModel: vi.fn(),
  reserveBudget: vi.fn(),
  releaseBudget: vi.fn(),
  startAgentTurn: vi.fn(),
  finishAgentTurn: vi.fn(),
  getAgentTurn: vi.fn(),
  getSessionTurn: vi.fn(),
  resumeAgentTurn: vi.fn(),
  insertChatMessageV3: vi.fn(),
  getSessionV3: vi.fn(),
  runAgentTurnWorker: vi.fn(),
}))

vi.mock("../utils/auth", () => ({
  getSessionUser: mocks.getSessionUser,
  getContextSessionUser: mocks.getSessionUser,
}))
vi.mock("../utils/rate-limit", () => ({ isRateLimited: mocks.isRateLimited }))
vi.mock("../utils/budget", () => ({
  reserveBudget: mocks.reserveBudget,
  releaseBudget: mocks.releaseBudget,
  settleBudget: vi.fn(),
  getBudgetRetryAfter: vi.fn(() => 60),
}))
vi.mock("./model", () => ({
  resolveAgentModel: mocks.resolveAgentModel,
}))
vi.mock("./turns", () => ({
  startAgentTurn: mocks.startAgentTurn,
  getSessionTurn: mocks.getSessionTurn,
  resumeAgentTurn: mocks.resumeAgentTurn,
  getAgentTurn: mocks.getAgentTurn,
  finishAgentTurn: mocks.finishAgentTurn,
}))
vi.mock("./messages", () => ({
  generateConversationTitle: vi.fn(() => "Test Title"),
  insertChatMessageV3: mocks.insertChatMessageV3,
}))
vi.mock("./session", () => ({
  getSessionV3: mocks.getSessionV3,
}))
vi.mock("./run-agent", () => ({
  runAgentTurnWorker: mocks.runAgentTurnWorker,
}))

const { onRequestPost } = await import("./index")

const initialDoc: DocumentSnapshotV2 = {
  title: "Untitled",
  content: [{ id: "n-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: {},
  variables: [],
}

function setup(overrides: { run?: (params: any) => Promise<void> } = {}) {
  mocks.getSessionUser.mockResolvedValue({ user: { id: "user-1", plan: "free" } })
  mocks.isRateLimited.mockResolvedValue({ limited: false })
  mocks.resolveAgentModel.mockReturnValue({ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] })
  mocks.reserveBudget.mockResolvedValue({ totalReserved: true, userReserved: true })
  mocks.releaseBudget.mockResolvedValue(undefined)
  mocks.getAgentTurn.mockResolvedValue(null)
  mocks.finishAgentTurn.mockResolvedValue(true)
  mocks.startAgentTurn.mockResolvedValue({
    ok: true,
    created: true,
    turn: { status: "queued", sessionId: "session-1", turnId: "turn-1" },
  })
  mocks.getSessionTurn.mockResolvedValue({
    userId: "user-1",
    sessionId: "session-1",
    turnId: "turn-1",
    status: "waiting_user",
    baseDraftVersion: 1,
    baseDraftDigest: "1234abcd",
    resumeToken: "resume-1",
  })
  mocks.resumeAgentTurn.mockResolvedValue({
    ok: true,
    turn: { status: "running", sessionId: "session-1", turnId: "turn-1" },
  })
  mocks.insertChatMessageV3.mockResolvedValue(undefined)
  mocks.getSessionV3.mockResolvedValue({
    id: "session-1",
    providerContextRef: undefined,
  })
  mocks.runAgentTurnWorker.mockImplementation(overrides.run ?? (async (params: any) => {
    await params.writer.sendEvent("turn_started", { acceptedAt: Date.now() })
    await params.writer.sendEvent("turn_finished", {
      outcome: "completed",
      summary: "Finished.",
      stagedSnapshotKey: "key-1",
      document: initialDoc,
      changesMade: ["Done"],
    })
    await params.writer.close()
  }))
}

function request(body: Record<string, unknown>) {
  return new Request("https://underleaf.test/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

async function runRequest(
  body: Record<string, unknown>,
  overrides: { run?: (params: any) => Promise<void>; configure?: () => void } = {},
) {
  const waits: Promise<unknown>[] = []
  setup(overrides)
  overrides.configure?.()
  const context = {
    request: request(body),
    env: {
      DB: {},
      DATA_BUCKET: {
        put: vi.fn(async () => undefined),
        get: vi.fn(async () => null),
      },
    },
    data: { logger: { setUserId: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
  } as any
  const response = await onRequestPost(context)
  return { response, waits }
}

async function runRawRequest(body: string, origin = "https://underleaf.xyz") {
  setup()
  const context = {
    request: new Request("https://underleaf.test/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body,
    }),
    env: {
      DB: {},
      DATA_BUCKET: { put: vi.fn(async () => undefined), get: vi.fn(async () => null) },
    },
    data: { logger: { setUserId: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    waitUntil: vi.fn(),
  } as any
  return onRequestPost(context)
}

async function readEvents(response: Response, waits: Promise<unknown>[]) {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  const events: Record<string, unknown>[] = []
  const read = (async () => {
    let pending = ""
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      pending += decoder.decode(chunk.value, { stream: true })
      const frames = pending.split("\n\n")
      pending = frames.pop() ?? ""
      for (const frame of frames) {
        const line = frame.split("\n").find((candidate) => candidate.startsWith("data: "))
        if (line) events.push(JSON.parse(line.slice(6)) as Record<string, unknown>)
      }
    }
  })()
  await Promise.all(waits)
  await read
  return events
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("agent endpoint v3 lifecycle", () => {
  it("preserves parser status and request CORS for malformed JSON", async () => {
    const response = await runRawRequest("{")
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: "Invalid JSON body" })
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://underleaf.xyz")
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true")
  })

  it("does not create or consume resume state when budget reservation is rejected", async () => {
    const start = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Hello",
      attachments: [],
      document: initialDoc,
    }, {
      configure: () => mocks.reserveBudget.mockResolvedValue({ failure: "user", totalReserved: true }),
    })
    expect(start.response.status).toBe(402)
    expect(mocks.startAgentTurn).not.toHaveBeenCalled()

    const resume = await runRequest({
      protocolVersion: 3,
      type: "answer",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      resumeToken: "resume-1",
      questionId: "q-1",
      answer: "Answer",
    }, {
      configure: () => mocks.reserveBudget.mockResolvedValue({ failure: "user", totalReserved: true }),
    })
    expect(resume.response.status).toBe(402)
    expect(mocks.resumeAgentTurn).not.toHaveBeenCalled()
  })

  it("returns an existing idempotent turn without reserving budget", async () => {
    const inputHash = await computeAgentInputHash({
      draftId: "draft-1",
      message: "Hello",
      attachments: [],
      baseDigest: "1234abcd",
      savedDraftVersion: 1,
      modelPreference: undefined,
      reasoningEffort: undefined,
    })
    const existing = {
      userId: "user-1",
      sessionId: "session-1",
      turnId: "turn-1",
      draftId: "draft-1",
      status: "running",
      inputHash,
    }
    const { response } = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Hello",
      attachments: [],
      document: initialDoc,
    }, { configure: () => mocks.getAgentTurn.mockResolvedValue(existing) })
    expect(response.status).toBe(200)
    expect(mocks.reserveBudget).not.toHaveBeenCalled()
    expect(mocks.startAgentTurn).not.toHaveBeenCalled()
  })

  it("rejects unsupported or missing protocol version with 400 AGENT_PROTOCOL_UNSUPPORTED", async () => {
    const res1 = await runRequest({
      protocolVersion: 2,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Hello",
      attachments: [],
      document: initialDoc,
    })
    expect(res1.response.status).toBe(400)
    expect(await res1.response.json()).toMatchObject({ code: "AGENT_PROTOCOL_UNSUPPORTED" })

    const res2 = await runRequest({
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Hello",
      attachments: [],
      document: initialDoc,
    })
    expect(res2.response.status).toBe(400)
    expect(await res2.response.json()).toMatchObject({ code: "AGENT_PROTOCOL_UNSUPPORTED" })
  })

  it("rejects duplicate turn IDs when startAgentTurn returns idempotency mismatch", async () => {
    const { response } = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "retry with different payload",
      attachments: [],
      document: initialDoc,
    }, {
      configure: () => mocks.startAgentTurn.mockResolvedValue({
        ok: false,
        reason: "idempotency_mismatch",
      }),
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "IDEMPOTENCY_MISMATCH" })
    expect(mocks.insertChatMessageV3).not.toHaveBeenCalled()
    expect(mocks.runAgentTurnWorker).not.toHaveBeenCalled()
  })

  it("rejects a new message before mutating a session with another active turn", async () => {
    const activeTurn = { sessionId: "session-1", turnId: "waiting-turn", status: "waiting_user", resumeToken: "resume-1" }
    const { response } = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "new-turn",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "go on",
      attachments: [],
      document: initialDoc,
    }, {
      configure: () => mocks.startAgentTurn.mockResolvedValue({
        ok: false,
        reason: "session_busy",
        turn: activeTurn,
      }),
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "SESSION_BUSY", activeTurn })
    expect(mocks.insertChatMessageV3).not.toHaveBeenCalled()
    expect(mocks.runAgentTurnWorker).not.toHaveBeenCalled()
  })

  it("emits turn_started, one terminal event, and closes after completion", async () => {
    const { response, waits } = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Hello",
      attachments: [],
      document: initialDoc,
    })
    const events = await readEvents(response, waits)
    expect(events.map((event) => event.type)).toEqual(["turn_started", "turn_finished"])
    expect(events.filter((event) => event.type === "turn_finished")).toHaveLength(1)
    expect(events.map((event) => event.eventId)).toEqual([1, 2])
    expect(mocks.startAgentTurn).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      initialUserMessage: expect.objectContaining({
        content: "Hello",
      }),
      turnId: "turn-1",
    }))
  })

  it("dispatches v3 answer and compile_result to the same durable turn", async () => {
    let result = await runRequest({
      protocolVersion: 3,
      type: "answer",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      resumeToken: "resume-1",
      questionId: "q-1",
      answer: "Use this title",
    })
    await readEvents(result.response, result.waits)
    expect(mocks.runAgentTurnWorker.mock.calls.at(-1)?.[0].resumeInput).toMatchObject({
      type: "answer",
      questionId: "q-1",
      resumeToken: "resume-1",
      answer: "Use this title",
    })
    expect(mocks.insertChatMessageV3).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      role: "user",
      content: "Use this title",
      turnId: "turn-1",
    }))

    result = await runRequest({
      protocolVersion: 3,
      type: "compile_result",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      resumeToken: "resume-1",
      ok: false,
      diagnostics: ["bad syntax"],
    })
    await readEvents(result.response, result.waits)
    expect(mocks.runAgentTurnWorker.mock.calls.at(-1)?.[0].resumeInput).toMatchObject({
      type: "compile_result",
      resumeToken: "resume-1",
      ok: false,
      diagnostics: ["bad syntax"],
    })
  })

  it("preserves the existing turn modelPreference and reasoningEffort when resuming", async () => {
    const result = await runRequest({
      protocolVersion: 3,
      type: "answer",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      resumeToken: "resume-1",
      questionId: "q-1",
      answer: "Custom response",
    }, {
      configure: () => {
        mocks.getSessionTurn.mockResolvedValue({
          userId: "user-1",
          sessionId: "session-1",
          turnId: "turn-1",
          status: "waiting_user",
          baseDraftVersion: 1,
          baseDraftDigest: "1234abcd",
          resumeToken: "resume-1",
          modelPreference: "gpt-5.4-mini",
          reasoningEffort: "low",
        })
      },
    })
    await readEvents(result.response, result.waits)

    expect(mocks.resolveAgentModel).toHaveBeenCalledWith("gpt-5.4-mini", "free", expect.anything())
    expect(mocks.runAgentTurnWorker).toHaveBeenCalledWith(expect.objectContaining({
      modelPreference: "gpt-5.4-mini",
      reasoningEffort: "low",
    }))
  })

  it("surfaces durable cancellation and failure events", async () => {
    const cancelled = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Stop",
      attachments: [],
      document: initialDoc,
    }, {
      run: async (params: any) => {
        await params.writer.sendEvent("turn_started", { acceptedAt: Date.now() })
        await params.writer.sendEvent("turn_cancelled", { reason: "Turn cancelled by user" })
        await params.writer.close()
      },
    })
    const cancelledEvents = await readEvents(cancelled.response, cancelled.waits)
    expect(cancelledEvents.map((event) => event.type)).toEqual(["turn_started", "turn_cancelled"])

    const failed = await runRequest({
      protocolVersion: 3,
      type: "start",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-2",
      savedDraftVersion: 1,
      baseDigest: "1234abcd",
      message: "Fail",
      attachments: [],
      document: initialDoc,
    }, {
      run: async (params: any) => {
        await params.writer.sendEvent("turn_started", { acceptedAt: Date.now() })
        await params.writer.sendEvent("turn_failed", {
          code: "MODEL_UNAVAILABLE",
          message: "The AI model is temporarily unavailable.",
          retryable: true,
        })
        await params.writer.close()
      },
    })
    const failedEvents = await readEvents(failed.response, failed.waits)
    expect(failedEvents.at(-1)).toMatchObject({
      type: "turn_failed",
      code: "MODEL_UNAVAILABLE",
      message: "The AI model is temporarily unavailable.",
    })
  })
})

it("releases the reservation if consuming a resume token throws", async () => {
  await expect(runRequest({ protocolVersion: 3, type: "compile_result", sessionId: "session-1", draftId: "draft-1", turnId: "turn-1", resumeToken: "resume-1", ok: false, diagnostics: [] }, {
    configure: () => { mocks.resumeAgentTurn.mockRejectedValueOnce(new Error("D1 unavailable")) },
  })).rejects.toThrow("D1 unavailable")
  expect(mocks.releaseBudget).toHaveBeenCalledOnce()
  expect(mocks.runAgentTurnWorker).not.toHaveBeenCalled()
})

it("compensates a created turn and releases budget when session loading fails", async () => {
  await expect(runRequest({ protocolVersion: 3, type: "start", sessionId: "session-1", draftId: "draft-1", turnId: "turn-1", savedDraftVersion: 1, baseDigest: "1234abcd", message: "Hello", attachments: [], document: initialDoc }, {
    configure: () => { mocks.getSessionV3.mockRejectedValueOnce(new Error("D1 unavailable")) },
  })).rejects.toThrow("D1 unavailable")
  expect(mocks.releaseBudget).toHaveBeenCalledOnce()
  expect(mocks.finishAgentTurn).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: "failed", errorCode: "SESSION_LOAD_FAILED" }))
  expect(mocks.runAgentTurnWorker).not.toHaveBeenCalled()
})

it("rejects unavailable checkpoint storage before charging or creating a turn", async () => {
  setup()
  const response = await onRequestPost({
    request: request({ protocolVersion: 3, type: "start", sessionId: "session-1", draftId: "draft-1", turnId: "turn-1", savedDraftVersion: 1, baseDigest: "1234abcd", message: "Hello", document: initialDoc }),
    env: { DB: {} }, data: { logger: {} }, waitUntil: vi.fn(),
  } as any)
  expect(response.status).toBe(503)
  expect(mocks.reserveBudget).not.toHaveBeenCalled()
  expect(mocks.startAgentTurn).not.toHaveBeenCalled()
})
