import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  isRateLimited: vi.fn(),
  resolveAgentModel: vi.fn(),
  normalizeAgentModelError: vi.fn(),
  runAgentLoop: vi.fn(),
  loadSession: vi.fn(),
  createSession: vi.fn(),
  saveSession: vi.fn(),
  claimSessionWrite: vi.fn(),
  releaseSessionWrite: vi.fn(),
  claimContinuation: vi.fn(),
  releaseContinuationClaim: vi.fn(),
  commitContinuationClaim: vi.fn(),
  getAgentTurn: vi.fn(),
  startAgentTurn: vi.fn(),
  acquireAgentTurn: vi.fn(),
  incrementCompileAttempt: vi.fn(),
  finishAgentTurn: vi.fn(),
  recordAgentEvent: vi.fn(),
  mirrorAgentTurnOnSession: vi.fn(),
  isAgentTurnCancellationRequested: vi.fn(),
}))

vi.mock("../utils/auth", () => ({ getSessionUser: mocks.getSessionUser }))
vi.mock("../utils/rate-limit", () => ({ isRateLimited: mocks.isRateLimited }))
vi.mock("../utils/budget", () => ({
  getBudgetRetryAfter: vi.fn(() => 60),
  releaseBudget: vi.fn(),
  reserveBudget: vi.fn(async () => ({ userReserved: true })),
}))
vi.mock("./model", () => ({
  resolveAgentModel: mocks.resolveAgentModel,
  normalizeAgentModelError: mocks.normalizeAgentModelError,
}))
vi.mock("./run-agent", () => ({ runAgentLoop: mocks.runAgentLoop }))
vi.mock("./messages", () => ({
  compactPastDocument: vi.fn((messages: unknown[]) => messages),
  extractCleanTitle: vi.fn(() => "Untitled Chat"),
  repairToolCallOrdering: vi.fn((messages: unknown[]) => messages),
}))
vi.mock("./document", () => ({
  computeAgentDocumentDigest: vi.fn(() => "1234abcd"),
  validateAgentContent: vi.fn((content: unknown) => ({ success: true, data: content })),
  validateAgentState: vi.fn((state: Record<string, unknown>) => ({ success: true, data: state })),
}))
vi.mock("./session", () => ({
  claimContinuation: mocks.claimContinuation,
  claimSessionWrite: mocks.claimSessionWrite,
  commitContinuationClaim: mocks.commitContinuationClaim,
  createSession: mocks.createSession,
  loadSession: mocks.loadSession,
  releaseContinuationClaim: mocks.releaseContinuationClaim,
  releaseSessionWrite: mocks.releaseSessionWrite,
  saveSession: mocks.saveSession,
}))
vi.mock("./turns", () => ({
  acquireAgentTurn: mocks.acquireAgentTurn,
  finishAgentTurn: mocks.finishAgentTurn,
  recordAgentEvent: mocks.recordAgentEvent,
  getAgentTurn: mocks.getAgentTurn,
  incrementCompileAttempt: mocks.incrementCompileAttempt,
  isAgentTurnCancellationRequested: mocks.isAgentTurnCancellationRequested,
  mirrorAgentTurnOnSession: mocks.mirrorAgentTurnOnSession,
  startAgentTurn: mocks.startAgentTurn,
}))

const { onRequestPost } = await import("./index")

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    revision: 1,
    draftId: "draft-1",
    messages: [],
    content: [],
    title: "Untitled",
    publishing: {},
    variables: [],
    status: "active" as const,
    updatedAt: Date.now(),
    ...overrides,
  }
}

function setup(overrides: { session?: Record<string, unknown>; run?: (params: any) => Promise<void> } = {}) {
  const session = overrides.session ?? makeSession()
  mocks.getSessionUser.mockResolvedValue({ user: { id: "user-1", plan: "free" } })
  mocks.isRateLimited.mockResolvedValue({ limited: false })
  mocks.resolveAgentModel.mockReturnValue({ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] })
  mocks.normalizeAgentModelError.mockImplementation((error: unknown) => ({
    code: "MODEL_UNAVAILABLE",
    message: "The AI model is temporarily unavailable.",
    retryable: true,
    status: (error as { status?: number })?.status,
  }))
  mocks.claimSessionWrite.mockResolvedValue({ exists: true, claimId: "session-claim" })
  mocks.releaseSessionWrite.mockResolvedValue(undefined)
  mocks.claimContinuation.mockResolvedValue("continuation-claim")
  mocks.releaseContinuationClaim.mockResolvedValue(undefined)
  mocks.commitContinuationClaim.mockResolvedValue(true)
  mocks.loadSession.mockResolvedValue(session)
  mocks.createSession.mockImplementation((body: Record<string, unknown>) => makeSession({ id: "session-1", draftId: body.draftId }))
  mocks.saveSession.mockResolvedValue(true)
  mocks.getAgentTurn.mockResolvedValue(null)
  mocks.startAgentTurn.mockResolvedValue({ ok: true, created: true, turn: { status: "queued", sessionId: "session-1", turnId: "turn-1" } })
  mocks.acquireAgentTurn.mockResolvedValue({ ok: true, leaseId: "lease-1", turn: { status: "running", sessionId: "session-1", turnId: "turn-1" } })
  mocks.incrementCompileAttempt.mockResolvedValue(1)
  mocks.finishAgentTurn.mockResolvedValue(true)
  mocks.recordAgentEvent.mockResolvedValue(true)
  mocks.mirrorAgentTurnOnSession.mockResolvedValue(true)
  mocks.isAgentTurnCancellationRequested.mockResolvedValue(false)
  mocks.runAgentLoop.mockImplementation(overrides.run ?? (async (params: any) => {
    await params.send({ type: "complete", message: "Finished." })
    await params.closeWriter?.()
  }))
  return session
}

function request(body: Record<string, unknown>) {
  return new Request("https://underleaf.test/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

async function runRequest(body: Record<string, unknown>, overrides: { session?: Record<string, unknown>; run?: (params: any) => Promise<void>; configure?: () => void } = {}) {
  const waits: Promise<unknown>[] = []
  setup(overrides)
  overrides.configure?.()
  const context = {
    request: request(body),
    env: { DB: {}, AGENT_SESSIONS: {} },
    data: { logger: { setUserId: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } },
    waitUntil: (promise: Promise<unknown>) => { waits.push(promise) },
  } as any
  const response = await onRequestPost(context)
  return { response, waits }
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

describe("agent endpoint v2 lifecycle", () => {
  it("rejects duplicate turn IDs before mutating history or saving", async () => {
    const session = makeSession({ messages: [{ id: "existing", role: "user", content: "already sent" }] })
    const { response } = await runRequest({
      protocolVersion: 2,
      type: "user_message",
      sessionId: "session-1",
      draftId: "draft-1",
      turnId: "turn-1",
      message: "retry",
      content: [],
    }, {
      session,
      configure: () => mocks.getAgentTurn.mockResolvedValue({ sessionId: "session-1", turnId: "turn-1", status: "completed", requestHash: "a".repeat(64) }),
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "TURN_ALREADY_EXISTS" })
    expect(session.messages).toHaveLength(1)
    expect(mocks.saveSession).not.toHaveBeenCalled()
    expect(mocks.runAgentLoop).not.toHaveBeenCalled()
  })

  it("emits turn_started, one terminal event, and closes after completion", async () => {
    const { response, waits } = await runRequest({
      protocolVersion: 2,
      type: "user_message",
      draftId: "draft-1",
      turnId: "turn-1",
      message: "Hello",
      content: [],
    })
    const events = await readEvents(response, waits)
    expect(events.map((event) => event.type)).toEqual(["turn_started", "turn_finished"])
    expect(events.filter((event) => event.type === "turn_finished")).toHaveLength(1)
    expect(events.map((event) => event.eventId)).toEqual([0, 1])
  })

  it("dispatches v2 answer and compile-result to the same durable turn", async () => {
    const session = makeSession({ activeTurnId: "turn-1", agentContinuationToken: "resume-1", messages: [
      { id: "assistant-1", role: "assistant", content: [{ type: "tool-call", toolCallId: "call-1", toolName: "askUser", input: { questionId: "q-1" } }] },
      { id: "tool-1", role: "tool", content: [{ type: "tool-result", toolCallId: "call-1", toolName: "askUser", output: { type: "json", value: { status: "pending", questionId: "q-1" } } }] },
    ] })
    let result = await runRequest({ protocolVersion: 2, type: "answer", sessionId: "session-1", draftId: "draft-1", turnId: "turn-1", questionId: "q-1", answer: "Use this title", resumeToken: "resume-1" }, {
      session,
      configure: () => mocks.getAgentTurn.mockResolvedValue({ sessionId: "session-1", turnId: "turn-1", status: "waiting_user", resumeToken: "resume-1", requestHash: "a".repeat(64) }),
    })
    await readEvents(result.response, result.waits)
    expect(mocks.runAgentLoop.mock.calls.at(-1)?.[0].resumeInput).toMatchObject({ type: "answer", questionId: "q-1", resumeToken: "resume-1", answer: "Use this title" })

    result = await runRequest({ protocolVersion: 2, type: "compile_result", sessionId: "session-1", draftId: "draft-1", turnId: "turn-1", resumeToken: "resume-1", ok: false, diagnostics: ["bad syntax"] }, {
      session,
      configure: () => mocks.getAgentTurn.mockResolvedValue({ sessionId: "session-1", turnId: "turn-1", status: "waiting_compile", resumeToken: "resume-1", requestHash: "a".repeat(64) }),
    })
    await readEvents(result.response, result.waits)
    expect(mocks.runAgentLoop.mock.calls.at(-1)?.[0].resumeInput).toMatchObject({ type: "compile_result", resumeToken: "resume-1", ok: false, diagnostics: ["bad syntax"] })
    expect(mocks.incrementCompileAttempt).toHaveBeenCalled()
    expect(mocks.acquireAgentTurn.mock.calls.at(-1)?.[7]).toBe("resume-1")
  })

  it("surfaces durable cancellation and sanitizes provider failures", async () => {
    const cancelled = await runRequest({ protocolVersion: 2, type: "user_message", draftId: "draft-1", turnId: "turn-1", message: "Stop", content: [] }, {
      run: async () => { throw new Error("AGENT_ABORTED") },
      configure: () => mocks.isAgentTurnCancellationRequested.mockResolvedValue(true),
    })
    const cancelledEvents = await readEvents(cancelled.response, cancelled.waits)
    expect(cancelledEvents.map((event) => event.type)).toEqual(["turn_started", "turn_cancelled"])

    const failed = await runRequest({ protocolVersion: 2, type: "user_message", draftId: "draft-1", turnId: "turn-2", message: "Fail", content: [] }, {
      run: async () => { throw Object.assign(new Error("provider secret token"), { status: 503 }) },
    })
    const failedEvents = await readEvents(failed.response, failed.waits)
    expect(failedEvents.at(-1)).toMatchObject({ type: "turn_failed", code: "MODEL_UNAVAILABLE", message: "The AI model is temporarily unavailable." })
    expect(JSON.stringify(failedEvents)).not.toContain("provider secret token")
  })
})
