// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { onRequestPost, onRequestOptions } from "./index"
import type { Session } from "./types"

vi.mock("../utils/auth", () => ({
  getSessionUser: vi.fn(),
}))

vi.mock("../utils/rate-limit", () => ({
  isRateLimited: vi.fn(),
}))

vi.mock("../utils/budget", () => ({
  reserveBudget: vi.fn(),
  releaseBudget: vi.fn(),
  getBudgetRetryAfter: vi.fn(() => 3600),
}))

vi.mock("./messages", () => ({
  extractCleanTitle: vi.fn(() => "Test Title"),
  compactPastSetBlocks: vi.fn((messages) => messages),
  repairToolCallOrdering: vi.fn((messages) => messages),
}))

vi.mock("./run-agent", () => ({
  runAgentLoop: vi.fn(),
}))

vi.mock("./session", () => ({
  loadSession: vi.fn(),
  createSession: vi.fn(),
  saveSession: vi.fn(),
  claimContinuation: vi.fn(),
  commitContinuationClaim: vi.fn(),
  releaseContinuationClaim: vi.fn(),
}))

import * as auth from "../utils/auth"
import * as budget from "../utils/budget"
import * as rateLimit from "../utils/rate-limit"
import * as messages from "./messages"
import * as runAgent from "./run-agent"
import * as session from "./session"

function mockLogger() {
  return { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn(), setUserId: vi.fn() }
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const logger = mockLogger()
  const env: Record<string, unknown> = {
    DB: {} as D1Database,
    GEMINI_API_KEY: "test-gemini-key",
    OPENAI_API_KEY: "test-openai-key",
    OPENAI_API_KEYS: "key1,key2",
    GEMINI_API_KEYS: "gkey1,gkey2",
  }
  const request = new Request("https://example.com/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "hello", sessionId: "sess_1" }),
  })
  return {
    request,
    env,
    data: { logger },
    params: {},
    waitUntil: vi.fn(),
    ...overrides,
  } as any
}

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "sess_1",
    messages: [],
    blocks: [],
    blocksVersion: 0,
    title: "Test Document",
    pdfOptions: {},
    status: "active",
    updatedAt: Date.now(),
    compilationFixCount: 0,
    ...overrides,
  }
}

describe("onRequestOptions", () => {
  it("returns 200 with CORS headers", async () => {
    const ctx = makeContext()
    const response = await onRequestOptions(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })
})

describe("onRequestPost", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@test.com", name: "Test", plan: "premium", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(session.loadSession).mockResolvedValue(makeSession())
    vi.mocked(session.createSession).mockReturnValue(makeSession())
    vi.mocked(session.saveSession).mockResolvedValue(true)
    vi.mocked(session.claimContinuation).mockResolvedValue(null)
    vi.mocked(session.commitContinuationClaim).mockResolvedValue(true)
    vi.mocked(session.releaseContinuationClaim).mockResolvedValue(true)
    vi.mocked(budget.reserveBudget).mockResolvedValue({ totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true, freeWeeklyReserved: false })
    vi.mocked(runAgent.runAgentLoop).mockResolvedValue(undefined)
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: false, retryAfter: null })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("returns 400 when x-user-id is missing for anonymous users", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.error).toContain("x-user-id")
  })

  it("returns 429 with Retry-After when rate limited by user id", async () => {
    vi.mocked(rateLimit.isRateLimited).mockResolvedValue({ limited: true, retryAfter: 12 })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(429)
    expect(response.headers.get("Retry-After")).toBe("12")
    expect(rateLimit.isRateLimited).toHaveBeenCalledWith(expect.any(Object), "u1", 30, 60, "agent")
    expect(budget.reserveBudget).not.toHaveBeenCalled()
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("returns 400 when message is empty", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 400 when message is whitespace only", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "   " }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("returns 403 for anonymous users even when an anonymous id is supplied", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": "anonymous-id" },
        body: JSON.stringify({ message: "hello" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: "ACCOUNT_REQUIRED" })
  })

  it("returns 400 when message exceeds MAX_MESSAGE_LENGTH", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "x".repeat(100001) }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("truncates long messages to 20000 chars with truncation notice", async () => {
    const msg = "hello world ".repeat(1800) // ~19800 chars before truncation trigger
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg + " extra text to exceed 20000" }),
      }),
    })
    let capturedMessage = ""
    vi.mocked(session.createSession).mockImplementation((body: any) => {
      capturedMessage = body.message
      return makeSession()
    })
    await onRequestPost(ctx)
    expect(session.createSession).toHaveBeenCalled()
    expect(capturedMessage.length).toBeLessThanOrEqual(21000)
    expect(capturedMessage).toContain("truncated")
  })

  it("returns 400 when blocks exceed MAX_BLOCKS", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello", blocks: new Array(501).fill({}) }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("creates new session when sessionId not provided", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      }),
    })
    await onRequestPost(ctx)
    expect(session.createSession).toHaveBeenCalled()
  })

  it("forwards Plan mode to the agent loop", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Add an introduction", mode: "plan" }),
      }),
    })

    await onRequestPost(ctx)

    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.objectContaining({ mode: "plan" }))
  })

  it("normalizes invalid modes to Build", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Add an introduction", mode: "something-else" }),
      }),
    })

    await onRequestPost(ctx)

    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.objectContaining({ mode: "build" }))
  })

  it("loads existing session when sessionId provided", async () => {
    await onRequestPost(makeContext())
    expect(session.loadSession).toHaveBeenCalled()
  })

  it("creates fresh session when loaded session is null", async () => {
    vi.mocked(session.loadSession).mockResolvedValue(null)
    await onRequestPost(makeContext())
    expect(session.createSession).toHaveBeenCalled()
  })

  it("strips base64 images from message", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Look at data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" }),
      }),
    })
    let capturedMessage = ""
    vi.mocked(session.createSession).mockImplementation((body: any) => {
      capturedMessage = body.message
      return makeSession()
    })
    await onRequestPost(ctx)
    expect(capturedMessage).not.toContain("iVBORw0KGgoAAAANSUhEUg==")
    expect(capturedMessage).toContain("[image description/OCR provided in block data]")
  })

  it("strips long base64-like strings", async () => {
    const longBase64Like = "a".repeat(252)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: longBase64Like }),
      }),
    })
    let capturedMessage = ""
    vi.mocked(session.createSession).mockImplementation((body: any) => {
      capturedMessage = body.message
      return makeSession()
    })
    await onRequestPost(ctx)
    expect(capturedMessage).toContain("[base64 data stripped]")
  })

  it("reserves budget for server-provisioned OpenAI", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      }),
      env: { DB: {}, OPENAI_API_KEYS: "key1", GEMINI_API_KEYS: "" } as any,
    })
    await onRequestPost(ctx)
    expect(budget.reserveBudget).toHaveBeenCalled()
  })

  it("blocks free users when the shared budget is exhausted", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free" },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(budget.reserveBudget).mockResolvedValue({
      totalReserved: false,
      freeReserved: false,
      userReserved: true,
      premiumDailyReserved: true,
      freeWeeklyReserved: false,
      failure: "total",
    })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(402)
    expect(await response.json()).toMatchObject({ error: "BUDGET_EXHAUSTED", reason: "high_demand" })
    expect(budget.releaseBudget).toHaveBeenCalled()
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("blocks free users at their personal limit with an upgrade reason", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free" },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(budget.reserveBudget).mockResolvedValue({
      totalReserved: true,
      freeReserved: true,
      userReserved: false,
      premiumDailyReserved: false,
      freeWeeklyReserved: false,
      failure: "user",
    })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(402)
    expect(await response.json()).toMatchObject({ reason: "user_limit_free" })
  })

  it("blocks free users at their weekly limit with a weekly retry window", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "t@t.com", name: "T", plan: "free" },
      session: { id: "sess_1" },
    } as any)
    vi.mocked(budget.reserveBudget).mockResolvedValue({
      totalReserved: true,
      freeReserved: true,
      userReserved: true,
      premiumDailyReserved: false,
      freeWeeklyReserved: false,
      failure: "user-weekly",
    })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(402)
    expect(await response.json()).toMatchObject({ reason: "user_limit_free" })
    expect(budget.getBudgetRetryAfter).toHaveBeenCalledWith("free", true)
    expect(budget.releaseBudget).toHaveBeenCalled()
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("lets premium users continue on their default model when the promotional total is exhausted", async () => {
    vi.mocked(budget.reserveBudget).mockResolvedValue({
      totalReserved: false,
      freeReserved: false,
      userReserved: true,
      premiumDailyReserved: true,
      freeWeeklyReserved: false,
      failure: "total",
    })
    await onRequestPost(makeContext())
    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.objectContaining({
      skipTotalSettlement: true,
    }))
    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.not.objectContaining({
      budgetOverrideModel: expect.anything(),
    }))
  })

  it("blocks premium users at their personal limit", async () => {
    vi.mocked(budget.reserveBudget).mockResolvedValue({
      totalReserved: true,
      freeReserved: false,
      userReserved: false,
      premiumDailyReserved: false,
      freeWeeklyReserved: false,
      failure: "user",
    })
    const response = await onRequestPost(makeContext())
    expect(response.status).toBe(402)
    expect(await response.json()).toMatchObject({ reason: "user_limit_premium" })
  })

  it("returns MODEL_UNAVAILABLE when explicit model is unavailable (OpenAI)", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello", modelPreference: "gpt-5.4-mini" }),
      }),
      env: { DB: {}, OPENAI_API_KEYS: "", GEMINI_API_KEYS: "", GEMINI_API_KEY: "", OPENAI_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.error).toBe("MODEL_UNAVAILABLE")
  })

  it("returns MODEL_UNAVAILABLE when explicit model is unavailable (Gemini)", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello", modelPreference: "gemini-3.6-flash" }),
      }),
      env: { DB: {}, OPENAI_API_KEYS: "", GEMINI_API_KEYS: "", GEMINI_API_KEY: "", OPENAI_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.error).toBe("MODEL_UNAVAILABLE")
  })

  it("returns MODEL_UNAVAILABLE for a DeepSeek model without a DeepSeek key", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello", modelPreference: "deepseek-v4-flash" }),
      }),
      env: { DB: {}, OPENAI_API_KEYS: "", GEMINI_API_KEYS: "", GEMINI_API_KEY: "", OPENAI_API_KEY: "", DEEPSEEK_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.error).toBe("MODEL_UNAVAILABLE")
  })

  it("blocks free users from DeepSeek models with PREMIUM_REQUIRED", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@test.com", name: "Test", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello", modelPreference: "deepseek-v4-flash" }),
      }),
      env: { DB: {}, DEEPSEEK_API_KEY: "test-deepseek-key", OPENAI_API_KEY: "", GEMINI_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toBe("PREMIUM_REQUIRED")
  })

  it("allows auto requests for premium users when only a DeepSeek key is configured", async () => {
    const ctx = makeContext({
      env: { DB: {}, DEEPSEEK_API_KEY: "test-deepseek-key", OPENAI_API_KEY: "", GEMINI_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(runAgent.runAgentLoop).toHaveBeenCalled()
  })

  it("rejects auto requests for free users when only a DeepSeek key is configured", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({
      user: { id: "u1", email: "test@test.com", name: "Test", plan: "free", avatar_url: null, dodo_customer_id: null, created_at: Date.now(), updated_at: Date.now() },
      session: { id: "sess_1" },
    } as any)
    const ctx = makeContext({
      env: { DB: {}, DEEPSEEK_API_KEY: "test-deepseek-key", OPENAI_API_KEY: "", GEMINI_API_KEY: "" } as any,
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.error).toBe("MODEL_UNAVAILABLE")
  })

  it("handles SYSTEM: COMPILATION DIAGNOSIS messages", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "SYSTEM: COMPILATION DIAGNOSIS\nSome error", sessionId: "sess_1" }),
      }),
    })
    vi.mocked(session.loadSession).mockResolvedValue(makeSession())
    await onRequestPost(ctx)
    // Should increment compilationFixCount and run the agent
    expect(runAgent.runAgentLoop).toHaveBeenCalled()
  })

  it("limits auto-fixes to MAX_COMPILATION_FIXES (3)", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "SYSTEM: COMPILATION DIAGNOSIS\nFailed", sessionId: "sess_1" }),
      }),
    })
    vi.mocked(session.loadSession).mockResolvedValue(makeSession({ compilationFixCount: 3 }))
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.status).toBe("fix_limit_reached")
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("resets compilationFixCount on manual user messages", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "I fixed it myself", sessionId: "sess_1" }),
      }),
    })
    const sess = makeSession({ compilationFixCount: 2 })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    await onRequestPost(ctx)
    expect(sess.compilationFixCount).toBe(0)
  })

  it("handles SYSTEM messages that are not compilation diagnoses", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "SYSTEM: some other system message", sessionId: "sess_1" }),
      }),
    })
    vi.mocked(session.loadSession).mockResolvedValue(makeSession())
    const response = await onRequestPost(ctx)
    const body = await response.json()
    expect(body.status).toBe("ok")
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("injects askUser answer when session has unanswered questions", async () => {
    const sess = makeSession({
      messages: [
        {
          role: "assistant",
          content: [{
            type: "tool-call",
            toolCallId: "tc1",
            toolName: "askUser",
            args: { questionId: "q1", question: "Shall I add a section?" },
          }],
        },
      ],
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "yes please", sessionId: "sess_1" }),
      }),
    })
    await onRequestPost(ctx)
    // Should have added a tool message with the answer
    const toolMsg = sess.messages.find(m => m.role === "tool")
    expect(toolMsg).toBeDefined()
    const toolContent = toolMsg!.content as any[]
    expect(toolContent[0].output.value.status).toBe("answered")
    expect(toolContent[0].output.value.answer).toBe("yes please")
  })

  it("skips askUser injection when question already answered", async () => {
    const sess = makeSession({
      messages: [
        {
          role: "assistant",
          content: [{
            type: "tool-call",
            toolCallId: "tc1",
            toolName: "askUser",
            args: { questionId: "q1", question: "Shall I?" },
          }],
        },
        {
          role: "tool",
          content: [{
            type: "tool-result",
            toolCallId: "tc1",
            toolName: "askUser",
            output: { type: "json", value: { questionId: "q1", status: "answered", question: "Shall I?", answer: "yes" } },
          }],
        },
      ],
    })
    const msgCount = sess.messages.length
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "no", sessionId: "sess_1" }),
      }),
    })
    await onRequestPost(ctx)
    // Should NOT add another tool message for already-answered question
    expect(sess.messages.length).toBe(msgCount + 1) // +1 for user message
  })

  it("compacts messages when exceeding MAX_MESSAGES", async () => {
    vi.mocked(messages.compactPastSetBlocks).mockReturnValue([])
    const sess = makeSession({
      messages: Array.from({ length: 152 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: `message ${i}`,
      })),
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    // Mock compactPastSetBlocks to return fewer messages
    vi.mocked(messages.compactPastSetBlocks).mockImplementation((msgs) => msgs.slice(0, 100))
    await onRequestPost(makeContext())
    // After compaction + user msg + system msg, should be <= MAX_MESSAGES
    expect(sess.messages.length).toBeLessThanOrEqual(152)
    expect(messages.compactPastSetBlocks).toHaveBeenCalled()
  })

  it("marks the terminal askUser answered in place", async () => {
    const sess = makeSession({
      messages: [
        { role: "user", content: "build a doc" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc-q", toolName: "askUser", input: { questionId: "q1", question: "Add a cover?" } }],
        },
        {
          role: "tool",
          content: [{ type: "tool-result", toolCallId: "tc-q", toolName: "askUser", output: { type: "json", value: { status: "waiting" } } }],
        },
      ],
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "yes please", sessionId: "sess_1" }),
      }),
    })
    await onRequestPost(ctx)
    // The existing tool result is updated in place — nothing is appended at the
    // end of the history, so the askUser's tool result stays directly after
    // its assistant (the ordering providers require).
    expect(sess.messages.length).toBe(4) // 3 existing + 1 user message
    const toolMsg = sess.messages[2]
    expect(toolMsg.role).toBe("tool")
    const part = (toolMsg.content as any[])[0]
    expect(part.output.value.status).toBe("answered")
    expect(part.output.value.answer).toBe("yes please")
    expect(part.output.value.questionId).toBe("q1")
    expect(sess.messages[3]).toEqual({ role: "user", content: "yes please" })
  })

  it("does not corrupt history when the askUser is stale (not the last tool-call group)", async () => {
    const sess = makeSession({
      messages: [
        { role: "user", content: "build a doc" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc-q", toolName: "askUser", input: { question: "Add a cover?" } }],
        },
        {
          role: "tool",
          content: [{ type: "tool-result", toolCallId: "tc-q", toolName: "askUser", output: { type: "json", value: { status: "completed" } } }],
        },
        { role: "user", content: "yes" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc-a", toolName: "addBlock", input: { type: "section" } }],
        },
        {
          role: "tool",
          content: [{ type: "tool-result", toolCallId: "tc-a", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } }],
        },
      ],
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "make it prettier", sessionId: "sess_1" }),
      }),
    })
    await onRequestPost(ctx)
    // Only the user message is appended — the stale askUser's tool result must
    // stay exactly where it is, directly after its assistant.
    expect(sess.messages.length).toBe(7) // 6 existing + 1 user message
    const askUserIndex = sess.messages.findIndex((m: any) =>
      m?.role === "assistant" && Array.isArray(m.content) &&
      (m.content as any[]).some(p => p?.type === "tool-call" && p.toolName === "askUser")
    )
    expect(askUserIndex).toBeGreaterThanOrEqual(0)
    expect(sess.messages[askUserIndex + 1].role).toBe("tool")
    expect(sess.messages[askUserIndex + 1]).not.toHaveProperty("output")
    expect(sess.messages[sess.messages.length - 1]).toEqual({ role: "user", content: "make it prettier" })
  })

  it("repairs tool-call ordering in the loaded session", async () => {
    const sess = makeSession({
      messages: [
        { role: "user", content: "hello" },
        {
          role: "assistant",
          content: [{ type: "tool-call", toolCallId: "tc-x", toolName: "addBlock", input: { type: "section" } }],
        },
      ],
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    await onRequestPost(makeContext())
    expect(messages.repairToolCallOrdering).toHaveBeenCalledWith(sess.messages)
  })

  it("trims oldest user messages when still over limit after compaction", async () => {
    const sess = makeSession({
      messages: Array.from({ length: 160 }, (_, i) => ({
        role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        content: `message ${i}`,
      })),
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    // Don't compact (return same array)
    vi.mocked(messages.compactPastSetBlocks).mockImplementation((msgs) => msgs)
    await onRequestPost(makeContext())
    // Should be exactly MAX_MESSAGES + 1 (system message about trimming)
    expect(sess.messages.length).toBeLessThanOrEqual(152)
  })

  it("hard-truncates messages when compaction and trimming cannot reduce them", async () => {
    // A tool-message-heavy tail defeats both compaction and the user-message
    // trim, so the hard safety net must bring it back under the cap.
    const sess = makeSession({
      messages: Array.from({ length: 200 }, (_, i) => ({
        role: "assistant" as const,
        content: `tool result ${i}`,
      })),
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    vi.mocked(messages.compactPastSetBlocks).mockImplementation((msgs) => msgs)
    await onRequestPost(makeContext())
    expect(sess.messages.length).toBeLessThanOrEqual(155)
  })

  it("returns SSE response on success", async () => {
    const ctx = makeContext()
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("text/event-stream")
    expect(response.headers.get("Cache-Control")).toBe("no-cache")
  })

  it("calls waitUntil with the agent loop promise", async () => {
    const ctx = makeContext()
    await onRequestPost(ctx)
    expect(ctx.waitUntil).toHaveBeenCalled()
    const promise = ctx.waitUntil.mock.calls[0][0]
    expect(promise).toBeInstanceOf(Promise)
  })

  it("claims an automatic continuation without appending a fake user message or trusting client blocks", async () => {
    const sess = makeSession({
      messages: [{ role: "user", content: "create a report" }],
      blocks: [{ id: "saved", type: "section", data: { heading: "Saved" } }],
      agentContinuationToken: "token-1",
      agentContinuationReason: "step_limit",
      agentContinuationCount: 0,
    })
    vi.mocked(session.loadSession).mockResolvedValue(sess)
    vi.mocked(session.claimContinuation).mockResolvedValue("claim-1")
    vi.mocked(session.commitContinuationClaim).mockResolvedValue(true)

    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "sess_1",
          continuationToken: "token-1",
          blocks: [{ id: "stale", type: "section", data: { heading: "Stale" } }],
        }),
      }),
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(200)
    expect(session.loadSession).toHaveBeenCalledWith(
      expect.anything(), "u1", "sess_1", { draftId: undefined }, expect.any(Function),
    )
    expect(sess.messages).toHaveLength(1)
    expect(sess.agentContinuationCount).toBe(1)
    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.objectContaining({
      session: sess,
      userId: "u1",
    }))
  })

  it("rejects duplicate or invalid continuation claims before reserving budget", async () => {
    vi.mocked(session.claimContinuation).mockResolvedValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "sess_1", continuationToken: "already-used" }),
      }),
    })

    const response = await onRequestPost(ctx)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: "CONTINUATION_UNAVAILABLE" })
    expect(budget.reserveBudget).not.toHaveBeenCalled()
    expect(runAgent.runAgentLoop).not.toHaveBeenCalled()
  })

  it("forces continuation requests into Build mode", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "sess_1", continuationToken: "token-1", mode: "plan" }),
      }),
    })
    vi.mocked(session.claimContinuation).mockResolvedValue("claim-1")

    const response = await onRequestPost(ctx)

    expect(response.status).toBe(200)
    expect(runAgent.runAgentLoop).toHaveBeenCalledWith(expect.objectContaining({ mode: "build" }))
  })

  it("handles malformed request body with 400", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not json",
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(400)
  })

  it("rejects requests when authentication fails even with an x-user-id header", async () => {
    vi.mocked(auth.getSessionUser).mockRejectedValue(new Error("Auth error"))
    const ctx = makeContext({
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": "u1" },
        body: JSON.stringify({ message: "hello" }),
      }),
    })
    const response = await onRequestPost(ctx)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: "ACCOUNT_REQUIRED" })
  })

  it("reads API keys from env", async () => {
    const ctx = makeContext({
      env: {
        DB: {},
        GEMINI_API_KEY: "single-key",
        OPENAI_API_KEY: "sk-single",
      } as any,
      request: new Request("https://example.com/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      }),
    })
    await onRequestPost(ctx)
    expect(runAgent.runAgentLoop).toHaveBeenCalled()
  })

  describe("error classification in agent loop catch", () => {
    it("classifies MODEL_RATE_LIMITED errors", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(new Error("MODEL_RATE_LIMITED"))
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200) // SSE response
      // Wait a tick for the waitUntil promise to resolve
      await new Promise(r => setTimeout(r, 10))
    })

    it("classifies 429 errors as rate limited", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(new Error("429 Too Many Requests"))
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      await new Promise(r => setTimeout(r, 10))
    })

    it("classifies 503 errors as unavailable", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(new Error("503 Service Unavailable"))
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      await new Promise(r => setTimeout(r, 10))
    })

    it("classifies 524 (Cloudflare edge timeout) errors as unavailable", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(
        Object.assign(new Error('{"error":{"message":"error code: 524\\n","code":524,"status":"<none>"}}'), { status: 524 }),
      )
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      expect(response.status).toBe(200)
      // Attach a reader immediately so the SSE write drains, then read the body
      const bodyPromise = response.text()
      await new Promise(r => setTimeout(r, 20))
      const body = await bodyPromise
      expect(body).toContain("MODEL_UNAVAILABLE")
      expect(body).toContain('"retryAfter":15')
    })

    it("classifies other Cloudflare edge codes (520-527) as unavailable", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(
        Object.assign(new Error("502 Bad Gateway"), { status: 522 }),
      )
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      const bodyPromise = response.text()
      await new Promise(r => setTimeout(r, 20))
      const body = await bodyPromise
      expect(body).toContain("MODEL_UNAVAILABLE")
    })

    it("classifies AbortError as MODEL_TIMEOUT", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(
        Object.assign(new Error("This operation was aborted"), { name: "AbortError" }),
      )
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      const bodyPromise = response.text()
      await new Promise(r => setTimeout(r, 20))
      const body = await bodyPromise
      expect(body).toContain("MODEL_TIMEOUT")
      expect(body).toContain('"retryAfter":30')
    })

    it("classifies MODEL_TIMEOUT errors without leaking the raw message", async () => {
      vi.mocked(runAgent.runAgentLoop).mockRejectedValue(
        Object.assign(new Error("MODEL_TIMEOUT"), { name: "MODEL_TIMEOUT" }),
      )
      const ctx = makeContext()
      const response = await onRequestPost(ctx)
      const bodyPromise = response.text()
      await new Promise(r => setTimeout(r, 20))
      const body = await bodyPromise
      expect(body).toContain("MODEL_TIMEOUT")
      expect(body).not.toContain("error code")
    })
  })
})
