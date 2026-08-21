// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { runAgentLoop, buildToolResultMessages } from "./run-agent"
import type { Session, Env } from "./types"
import { PREMIUM_AGENT_MODEL } from "./types"

vi.mock("./model", () => ({
  generatePlanningText: vi.fn(),
  selectProvider: vi.fn(() => ({ provider: "openai", modelName: "test-model" })),
  getApiKeys: vi.fn(() => ["test-key"]),
  getDefaultModel: vi.fn(() => "test-model"),
  streamOpenAI: vi.fn(),
  streamGemini: vi.fn(),
  verifyDocumentState: vi.fn(),
}))

vi.mock("./messages", () => ({
  sanitizeMessages: vi.fn((messages) => messages),
  compactPastSetBlocks: vi.fn((messages) => messages),
  extractCleanTitle: vi.fn(() => "Test Chat"),
  generateAccomplishmentSummary: vi.fn(() => "Test Chat"),
  classifyTask: vi.fn(() => "complex"),
  repairToolCallOrdering: vi.fn((messages) => messages),
}))

vi.mock("./tools", () => ({
  TOOL_DEFINITIONS: [],
  executeTool: vi.fn(),
}))

vi.mock("./session", () => ({
  saveSession: vi.fn().mockResolvedValue(true),
  pruneSessions: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("../utils/budget", () => ({
  getBudgetStatus: vi.fn(),
  settleBudget: vi.fn(),
}))

import * as model from "./model"
import * as messages from "./messages"
import * as tools from "./tools"
import * as sessionModule from "./session"
import * as budget from "../utils/budget"

const EMPTY_RESULT = {
  textContent: "",
  reasoningText: "",
  toolCalls: [],
  usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  finishReason: "stop",
}

function makeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), setUserId: vi.fn() }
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

function makeDb(firstImpl?: () => Promise<unknown>) {
  const stmt = {
    run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }),
    first: vi.fn(firstImpl ?? (() => Promise.resolve(null))),
    all: vi.fn().mockResolvedValue({ results: [] }),
  }
  return {
    prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue(stmt) }),
    stmt,
  } as any
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return { AGENT_SESSIONS: {} as any, DB: makeDb(), ...overrides } as Env
}

function makeWriter() {
  return {
    write: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ready: Promise.resolve(undefined),
    closed: Promise.resolve(undefined),
    locked: false,
  } as any
}

function setup(sessionOverrides: Partial<Session> = {}, envOverrides: Partial<Env> = {}) {
  return {
    env: makeEnv(envOverrides),
    session: makeSession(sessionOverrides),
    send: vi.fn().mockResolvedValue(undefined),
    writer: makeWriter(),
    logger: makeLogger(),
  }
}

function run(ctx: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) {
  return runAgentLoop({
    env: ctx.env,
    session: ctx.session,
    userId: "user1",
    send: ctx.send,
    writer: ctx.writer,
    userPlan: "free",
    logger: ctx.logger,
    modelPreference: "auto",
    ...extra,
  } as any)
}

function eventsOf(send: ReturnType<typeof vi.fn>): any[] {
  return send.mock.calls.map((c: any[]) => c[0])
}

function findEvent(send: ReturnType<typeof vi.fn>, type: string): any | undefined {
  return eventsOf(send).find((e) => e?.type === type)
}

function toolCallEvent(send: ReturnType<typeof vi.fn>, type: string): any[] {
  return eventsOf(send).filter((e) => e?.type === type)
}

function hangUntilAborted() {
  return async (params: any) => {
    try {
      await new Promise<void>((_resolve, reject) => {
        const abort = () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))
        if (params.signal?.aborted) {
          abort()
          return
        }
        params.signal?.addEventListener("abort", abort, { once: true })
      })
    } catch (err: any) {
      if (err?.name === "AbortError") return { ...EMPTY_RESULT, finishReason: "aborted" }
      throw err
    }
  }
}

function mutatingAddBlockResult(name: string, _args: any, session: Session) {
  session.blocks = [
    ...(session.blocks ?? []),
    { id: `b${(session.blocks?.length ?? 0) + 1}`, type: "section", data: { heading: "H", content: "C" } },
  ]
  return { toolName: name, success: true, state: { blocks: session.blocks } }
}

describe("runAgentLoop", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    if (!vi.isMockFunction(crypto.randomUUID)) vi.spyOn(crypto, "randomUUID")
    let counter = 0
    vi.mocked(crypto.randomUUID).mockImplementation(() => `run-uuid-${++counter}`)
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getApiKeys).mockReturnValue(["key-1"])
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-mini")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.verifyDocumentState).mockResolvedValue({ ok: true, issues: [] })
    vi.mocked(model.streamOpenAI).mockResolvedValue({ ...EMPTY_RESULT })
    vi.mocked(model.streamGemini).mockResolvedValue({ ...EMPTY_RESULT })
    vi.mocked(messages.sanitizeMessages).mockImplementation((m: any[]) => m)
    vi.mocked(messages.compactPastSetBlocks).mockImplementation((m: any[]) => m)
    vi.mocked(messages.extractCleanTitle).mockReturnValue("Test Chat")
    vi.mocked(messages.generateAccomplishmentSummary).mockReturnValue("Test Chat")
    vi.mocked(messages.classifyTask).mockReturnValue("complex")
    vi.mocked(messages.repairToolCallOrdering).mockImplementation((m: any[]) => m)
    vi.mocked(tools.executeTool).mockImplementation(((name: string, _args: any, session: any) => {
      if (name === "complete") session.status = "complete"
      return { toolName: name, success: true, state: {} }
    }) as any)
    vi.mocked(sessionModule.saveSession).mockResolvedValue(true)
    vi.mocked(sessionModule.pruneSessions).mockResolvedValue(undefined)
    vi.mocked(budget.settleBudget).mockResolvedValue(undefined)
    vi.mocked(budget.getBudgetStatus).mockResolvedValue({ userRemaining: 1000, userDailyRemaining: 500 } as any)
  })

  it("throws when no API keys are available for the selected provider", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue([])
    const ctx = setup({ messages: [{ role: "user", content: "hello" }] })

    await expect(run(ctx)).rejects.toThrow("No API keys available for openai")
    expect(sessionModule.saveSession).not.toHaveBeenCalled()
  })

  it("pins premium auto routing to Luna and forwards reasoning effort", async () => {
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: PREMIUM_AGENT_MODEL })
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      ...EMPTY_RESULT,
      textContent: "Hello!",
      finishReason: "stop",
    })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx, { userPlan: "premium", reasoningEffort: "high" })

    expect(model.selectProvider).toHaveBeenCalledWith(
      "auto",
      expect.objectContaining({ hasDeepSeek: false, hasOpenAI: expect.any(Boolean), hasGemini: expect.any(Boolean), userPlan: "premium" }),
    )
    expect(model.streamOpenAI).toHaveBeenCalledWith(expect.objectContaining({
      provider: "openai",
      modelName: PREMIUM_AGENT_MODEL,
      reasoningEffort: "high",
    }))
    expect(model.streamGemini).not.toHaveBeenCalled()
  })

  it("ends the turn conversationally on a text-only response", async () => {
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      ...EMPTY_RESULT,
      textContent: "Hello! How can I help you today?",
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
    })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx)

    expect(findEvent(ctx.send, "model_info")).toMatchObject({ type: "model_info", provider: "openai" })
    expect(ctx.session.status).toBe("waiting")
    const lastMsg = ctx.session.messages[ctx.session.messages.length - 1]
    expect(lastMsg).toMatchObject({ role: "assistant", content: "Hello! How can I help you today?" })
    expect(findEvent(ctx.send, "question")).toMatchObject({ options: ["Continue"], allowCustom: true })
  })

  it("executes document tools and streams tool_call/state_update events", async () => {
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        textContent: "Let me add a section",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        finishReason: "tool_calls",
      })
    const ctx = setup({
      messages: [{ role: "user", content: "add a section called Intro" }],
      blocks: [{ id: "b1", type: "section", data: { heading: "Intro", content: "Unique preamble text" } }],
    })

    await run(ctx)

    expect(findEvent(ctx.send, "tool_call")).toMatchObject({ type: "tool_call", name: "addBlock" })
    expect(findEvent(ctx.send, "state_update")).toMatchObject({ type: "state_update" })
    const firstCall = vi.mocked(model.streamOpenAI).mock.calls[0][0]
    expect(firstCall.systemPrompt).toContain("Unique preamble text")
    expect(firstCall.systemPrompt).toContain("preview")
    const assistantMsg = ctx.session.messages.find((m) => m.role === "assistant" && Array.isArray(m.content))
    expect(assistantMsg).toBeDefined()
    expect((assistantMsg!.content as any[])[0]).toMatchObject({ type: "tool-call", toolName: "addBlock" })
    expect(ctx.session.messages.filter((m) => m.role === "tool").length).toBeGreaterThan(0)
    expect(ctx.session.status).toBe("complete")
  })

  it("hydrates chat image attachments from R2 before the first model call", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4])
    const db = makeDb(() => Promise.resolve({ r2_key: "chat-images/abc.png" }))
    const dataBucket = {
      get: vi.fn().mockResolvedValue({
        arrayBuffer: async () => bytes.buffer,
        httpMetadata: { contentType: "image/png" },
      }),
    }
    vi.mocked(model.streamOpenAI).mockResolvedValue({ ...EMPTY_RESULT, textContent: "Nice picture!" })
    const ctx = setup(
      {
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "What is in this picture?" },
            { type: "image_ref", url: "https://underleaf.local/api/uploads/2e049c40-e865-4856-8c07-b5e3c34ce495", filename: "pic.png" },
          ],
        }],
      },
      { DB: db, DATA_BUCKET: dataBucket as any },
    )

    await run(ctx)

    expect(db.prepare).toHaveBeenCalledWith(expect.stringContaining("uploads"))
    expect(dataBucket.get).toHaveBeenCalledWith("chat-images/abc.png")
    const part = (ctx.session.messages[0].content as any[])[1]
    expect(part.type).toBe("image_data")
    expect(part.data).toBe("data:image/png;base64,AQIDBA==")
    const firstCall = vi.mocked(model.streamOpenAI).mock.calls[0][0]
    expect(firstCall.messages[0].content).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "image_data" })]),
    )
  })

  it("leaves non-upload image references untouched", async () => {
    const dataBucket = { get: vi.fn() }
    vi.mocked(model.streamOpenAI).mockResolvedValue({ ...EMPTY_RESULT, textContent: "ok" })
    const ctx = setup(
      {
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image_ref", url: "https://cdn.example.com/pic.png" },
          ],
        }],
      },
      { DATA_BUCKET: dataBucket as any },
    )

    await run(ctx)

    expect(dataBucket.get).not.toHaveBeenCalled()
    const part = (ctx.session.messages[0].content as any[])[1]
    expect(part.type).toBe("image_ref")
    expect(part.data).toBeUndefined()
  })

  it("keeps the turn alive when image hydration fails", async () => {
    const db = makeDb(() => Promise.resolve({ r2_key: "chat-images/abc.png" }))
    const dataBucket = { get: vi.fn().mockRejectedValue(new Error("R2 down")) }
    vi.mocked(model.streamOpenAI).mockResolvedValue({ ...EMPTY_RESULT, textContent: "ok" })
    const ctx = setup(
      {
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image_ref", url: "https://underleaf.local/api/uploads/2e049c40-e865-4856-8c07-b5e3c34ce495" },
          ],
        }],
      },
      { DB: db, DATA_BUCKET: dataBucket as any },
    )

    await run(ctx)

    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("Failed to materialize chat image"),
      expect.objectContaining({ error: expect.anything() }),
    )
    const part = (ctx.session.messages[0].content as any[])[1]
    expect(part.type).toBe("image_ref")
    expect(ctx.session.status).toBe("waiting")
  })

  it("rotates to the next OpenAI key on a 429", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["key-1", "key-2"])
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error("429 rate limit exceeded"), { status: 429 }))
      .mockResolvedValueOnce({ ...EMPTY_RESULT, textContent: "Here you go" })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx)

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(vi.mocked(model.streamOpenAI).mock.calls[1][0].apiKey).toBe("key-2")
    expect(model.streamGemini).not.toHaveBeenCalled()
    expect(ctx.session.status).toBe("waiting")
  })

  it("falls back to Gemini when OpenAI keys are exhausted (free plan)", async () => {
    vi.mocked(model.getApiKeys).mockImplementation((_env, provider) =>
      provider === "gemini" ? ["gem-key"] : ["key-1"])
    vi.mocked(model.streamOpenAI).mockRejectedValue(Object.assign(new Error("429 rate limit"), { status: 429 }))
    vi.mocked(model.streamGemini).mockResolvedValue({ ...EMPTY_RESULT, textContent: "Falling back." })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx)

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).toHaveBeenCalledTimes(1)
    expect(vi.mocked(model.streamGemini).mock.calls[0][0].apiKey).toBe("gem-key")
    const lastMsg = ctx.session.messages[ctx.session.messages.length - 1]
    expect(lastMsg).toMatchObject({ role: "assistant", content: "Falling back." })
    expect(ctx.session.status).toBe("waiting")
  })

  it("throws MODEL_RATE_LIMITED when premium OpenAI keys are exhausted", async () => {
    vi.mocked(model.getApiKeys).mockImplementation((_env, provider) =>
      provider === "gemini" ? ["gem-key"] : ["key-1"])
    vi.mocked(model.streamOpenAI).mockRejectedValue(Object.assign(new Error("429 rate limit"), { status: 429 }))
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await expect(run(ctx, { userPlan: "premium" })).rejects.toThrow("MODEL_RATE_LIMITED")
    expect(model.streamGemini).not.toHaveBeenCalled()
    expect(ctx.session.status).toBe("waiting")
    expect(sessionModule.saveSession).toHaveBeenCalled()
  })

  it("treats a Cloudflare 524 as transient and retries in place", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["key-1", "key-2"])
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error('{"error":{"message":"error code: 524\\n","code":524}}'), { status: 524 }))
      .mockResolvedValueOnce({ ...EMPTY_RESULT, textContent: "Recovered after the timeout." })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx)

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).not.toHaveBeenCalled()
    expect(ctx.session.status).toBe("waiting")
  })

  it("repairs tool-call ordering on a provider 400 and retries the step", async () => {
    const brokenHistory = [
      { role: "user", content: "add a section" },
      {
        role: "tool",
        content: [{ type: "tool-result", toolCallId: "orphan", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } }],
      },
    ]
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce({
        status: 400,
        message: "400 Invalid parameter: messages with role 'tool' must be a response to a preceeding message with 'tool_calls'",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "H", content: "C" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
    const ctx = setup({ messages: brokenHistory })

    await run(ctx)

    expect(messages.repairToolCallOrdering).toHaveBeenCalled()
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("tool-call ordering"),
      expect.objectContaining({ userPlan: "free", provider: "openai", model: "gpt-5.4-nano" }),
    )
    expect(model.streamOpenAI).toHaveBeenCalledTimes(3)
    expect(ctx.session.messages.filter((m) => m.role === "tool").length).toBeGreaterThan(0)
    expect(ctx.session.status).toBe("complete")
  })

  it("breaks after 3 consecutive tool errors", async () => {
    vi.mocked(tools.executeTool).mockImplementation(((name: string) => ({
      toolName: name, success: false, error: "boom",
    })) as any)
    let call = 0
    vi.mocked(model.streamOpenAI).mockImplementation(async () => ({
      ...EMPTY_RESULT,
      toolCalls: [{ id: `tc-${++call}`, name: "addBlock", args: { type: "section", data: {} } }],
      finishReason: "tool_calls",
    }))
    const ctx = setup({ messages: [{ role: "user", content: "add a section" }] })

    await run(ctx)

    expect(toolCallEvent(ctx.send, "tool_error")).toHaveLength(3)
    expect(findEvent(ctx.send, "question")).toMatchObject({ options: ["Continue"], allowCustom: true })
    expect(ctx.session.status).toBe("waiting")
    expect(ctx.session.agentContinuationToken ?? null).toBeNull()
  })

  it("records lessons from tool errors and injects them into the next prompt", async () => {
    vi.mocked(tools.executeTool).mockImplementation(((name: string, args: any) => {
      if (name === "removeBlock") return { toolName: name, success: false, error: `Block ${args?.blockId} not found` }
      return { toolName: name, success: true, state: {} }
    }) as any)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "removeBlock", args: { blockId: "nonexistent" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "addBlock", args: { type: "section", data: { heading: "New", content: "Text" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc3", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
    const ctx = setup({
      messages: [{ role: "user", content: "clean up the document" }],
      blocks: [{ id: "b1", type: "section", data: { heading: "A", content: "" } }],
    })

    await run(ctx)

    expect(ctx.session.lessons?.some((l) => l.includes("removeBlock") && l.includes("readBlocks"))).toBe(true)
    const secondCall = vi.mocked(model.streamOpenAI).mock.calls[1][0]
    expect(secondCall.systemPrompt).toContain("LESSONS LEARNED")
    expect(secondCall.systemPrompt).toContain("never guess or invent them")
    expect(toolCallEvent(ctx.send, "tool_error").length).toBeGreaterThan(0)
    expect(ctx.session.messages.some(
      (m) => typeof m.content === "string" && m.content.includes("reported an error"),
    )).toBe(true)
  })

  it("caps recorded lessons at MAX_LESSONS", async () => {
    vi.mocked(tools.executeTool).mockImplementation(((name: string, args: any) => {
      if (args?.fail) return { toolName: name, success: false, error: args.error as string }
      return { toolName: name, success: true, state: {} }
    }) as any)
    let call = 0
    vi.mocked(model.streamOpenAI).mockImplementation(async () => {
      const n = call++
      if (n % 2 === 0) {
        return {
          ...EMPTY_RESULT,
          toolCalls: [{ id: `tc-fail-${n}`, name: "addBlock", args: { fail: true, error: `boom #${n}` } }],
          finishReason: "tool_calls",
        }
      }
      return {
        ...EMPTY_RESULT,
        toolCalls: [{ id: `tc-ok-${n}`, name: "addBlock", args: { type: "section", data: { heading: `S${n}`, content: "C" } } }],
        finishReason: "tool_calls",
      }
    })
    const ctx = setup({ messages: [{ role: "user", content: "create a report" }] })

    await run(ctx)

    expect(ctx.session.lessons).toHaveLength(12)
    expect(ctx.session.lessons![0]).toContain("#30")
    expect(ctx.session.lessons![0]).toContain("addBlock failed")
    const secondCall = vi.mocked(model.streamOpenAI).mock.calls[1][0]
    expect(secondCall.systemPrompt).toContain("LESSONS LEARNED")
    expect(secondCall.systemPrompt).toContain("#0")
  })

  it("rejects completion when verification fails, then accepts after fixes", async () => {
    vi.mocked(model.verifyDocumentState)
      .mockResolvedValueOnce({ ok: false, issues: ["Missing title", "No conclusion section"] })
      .mockResolvedValueOnce({ ok: true, issues: [] })
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Hello" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc3", name: "setTitle", args: { title: "My Report" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc4", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
    vi.mocked(tools.executeTool).mockImplementation(((name: string, _args: any, session: any) => {
      if (name === "complete") session.status = "complete"
      if (name === "setTitle") return { toolName: name, success: true, state: { title: "My Report" } }
      return { toolName: name, success: true, state: {} }
    }) as any)
    const ctx = setup({ messages: [{ role: "user", content: "create a report" }] })

    await run(ctx)

    expect(model.verifyDocumentState).toHaveBeenCalledTimes(2)
    expect(ctx.session.status).toBe("complete")
    expect(findEvent(ctx.send, "tool_error")).toMatchObject({ type: "tool_error", toolName: "complete" })
    const updates = toolCallEvent(ctx.send, "state_update")
    expect(updates.some((e) => e.title === "My Report")).toBe(true)
    expect(ctx.session.lessons?.some((l) => l.includes("verification"))).toBe(true)
    expect(ctx.session.messages.some(
      (m) => typeof m.content === "string" && m.content.includes("failed verification"),
    )).toBe(true)
  })

  it("accepts completion when the critic fails (fail-open)", async () => {
    vi.mocked(model.verifyDocumentState).mockRejectedValue(new Error("critic API down"))
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Hello" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
    const ctx = setup({ messages: [{ role: "user", content: "add a section" }] })

    await run(ctx)

    expect(ctx.session.status).toBe("complete")
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("critic call failed"),
      expect.objectContaining({ error: expect.anything() }),
    )
  })

  it("verifies completion even when no doc edits were made this turn", async () => {
    vi.mocked(model.verifyDocumentState)
      .mockResolvedValueOnce({ ok: false, issues: ["No changes were made to the document"] })
      .mockResolvedValueOnce({ ok: true, issues: [] })
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Hello" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc3", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
    const ctx = setup({ messages: [{ role: "user", content: "add a section to my document" }] })

    await run(ctx)

    expect(model.verifyDocumentState).toHaveBeenCalledTimes(2)
    expect(ctx.session.status).toBe("complete")
    expect(findEvent(ctx.send, "tool_error")).toMatchObject({
      type: "tool_error", toolName: "complete",
      error: expect.stringContaining("No changes were made"),
    })
    expect(ctx.session.lessons?.some((l) => l.includes("verification"))).toBe(true)
  })

  it("continues silently when askUser arrives in approval mode", async () => {
    vi.mocked(messages.classifyTask).mockReturnValue("approval")
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "q1", name: "askUser", args: { question: "Apply this plan?", options: ["Yes", "No"] } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "addBlock", args: { type: "section", data: { heading: "Approved", content: "Text" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
    const ctx = setup({
      messages: [
        { role: "user", content: "add a section" },
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc0", toolName: "askUser", input: { question: "Shall I add a section?" } }] },
        { role: "user", content: "yes" },
      ],
    })

    await run(ctx)

    expect(findEvent(ctx.send, "model_info")).toMatchObject({ complexity: "approval", max_steps: 20 })
    const continueText = eventsOf(ctx.send).find((e) => e?.type === "text" && String(e.content).startsWith("[Continuing with approved plan]"))
    expect(continueText).toBeDefined()
    expect(findEvent(ctx.send, "question")).toBeUndefined()
    expect(findEvent(ctx.send, "tool_call")).toMatchObject({ name: "addBlock" })
    expect(ctx.session.status).toBe("complete")
  })

  it("pauses with a question when askUser arrives outside approval mode", async () => {
    vi.mocked(model.streamOpenAI).mockResolvedValueOnce({
      ...EMPTY_RESULT,
      toolCalls: [{ id: "q1", name: "askUser", args: { question: "Which format?", options: ["APA", "MLA"], allowCustom: true } }],
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      finishReason: "tool_calls",
    })
    const ctx = setup({ messages: [{ role: "user", content: "format my citations" }] })

    await run(ctx)

    expect(findEvent(ctx.send, "question")).toEqual({
      type: "question",
      question: "Which format?",
      options: ["APA", "MLA"],
      allowCustom: true,
    })
    expect(ctx.session.status).toBe("waiting")
    expect(ctx.session.agentContinuationToken ?? null).toBeNull()
    const lastMsg = ctx.session.messages[ctx.session.messages.length - 1]
    expect(lastMsg.role).toBe("tool")
    expect(((lastMsg.content as any[])[0]).output.value).toMatchObject({ status: "waiting" })
  })

  it("serves a compile_request without entering the tool loop again", async () => {
    vi.mocked(model.streamOpenAI).mockResolvedValueOnce({
      ...EMPTY_RESULT,
      toolCalls: [{ id: "c1", name: "compileDocument", args: {} }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    })
    const ctx = setup({ messages: [{ role: "user", content: "compile it" }] })

    await run(ctx)

    expect(findEvent(ctx.send, "compile_request")).toMatchObject({
      type: "compile_request",
      blocks: ctx.session.blocks,
      title: ctx.session.title,
      pdfOptions: ctx.session.pdfOptions,
    })
    expect(ctx.session.status).toBe("waiting")
    expect(ctx.session.agentContinuationToken ?? null).toBeNull()
  })

  it("carries a string title on the complete event (never a Promise)", async () => {
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Hello" } } }],
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        finishReason: "tool_calls",
      })
    const ctx = setup({ messages: [{ role: "user", content: "add a section called Intro" }] })

    await run(ctx)

    expect(ctx.session.status).toBe("complete")
    expect(typeof ctx.session.title).toBe("string")
    const completeEvent = findEvent(ctx.send, "complete")
    expect(completeEvent).toBeDefined()
    expect(completeEvent.title).toBe("Added section")
    expect(typeof completeEvent.sessionTitle).toBe("string")
    expect(JSON.parse(JSON.stringify(completeEvent)).title).toEqual(completeEvent.title)
  })

  it("emits persistence_error and skips terminal events when the save fails", async () => {
    vi.mocked(sessionModule.saveSession).mockResolvedValue(false)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Hello" } } }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        toolCalls: [{ id: "tc2", name: "complete", args: { message: "Done" } }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
    const ctx = setup({ messages: [{ role: "user", content: "add a section" }] })

    await run(ctx)

    expect(findEvent(ctx.send, "persistence_error")).toBeDefined()
    expect(findEvent(ctx.send, "complete")).toBeUndefined()
    expect(sessionModule.pruneSessions).not.toHaveBeenCalled()
  })

  it("offers one persisted continuation after the complex step budget", async () => {
    vi.mocked(tools.executeTool).mockImplementation(mutatingAddBlockResult as any)
    let call = 0
    vi.mocked(model.streamOpenAI).mockImplementation(async () => ({
      ...EMPTY_RESULT,
      textContent: "Editing the document.",
      toolCalls: [{
        id: `add-${++call}`,
        name: "addBlock",
        args: { type: "section", data: { heading: `Section ${call}`, content: "Content" }, reasoning: "Adding progress" },
      }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    }))
    const ctx = setup({ messages: [{ role: "user", content: "create a detailed report" }] })

    await run(ctx)

    expect(call).toBe(16)
    expect(ctx.session.status).toBe("waiting")
    expect(ctx.session.agentContinuationToken).toEqual(expect.any(String))
    expect(ctx.session.agentContinuationReason).toBe("step_limit")
    expect(findEvent(ctx.send, "model_info")).toMatchObject({ complexity: "complex", max_steps: 16 })
    expect(findEvent(ctx.send, "continuation_available")).toMatchObject({
      type: "continuation_available",
      reason: "step_limit",
      continuationToken: ctx.session.agentContinuationToken,
    })
  })

  it("does not offer a second automatic continuation", async () => {
    vi.mocked(tools.executeTool).mockImplementation(mutatingAddBlockResult as any)
    let call = 0
    vi.mocked(model.streamOpenAI).mockImplementation(async () => ({
      ...EMPTY_RESULT,
      textContent: "Editing.",
      toolCalls: [{ id: `add-${++call}`, name: "addBlock", args: { type: "section", data: { heading: "More", content: "Content" } } }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    }))
    const ctx = setup({
      messages: [{ role: "user", content: "continue the report" }],
      agentContinuationCount: 1,
      agentContinuationToken: "already-used",
    })

    await run(ctx)

    expect(ctx.session.agentContinuationToken ?? null).toBeNull()
    expect(findEvent(ctx.send, "continuation_available")).toBeUndefined()
    expect(findEvent(ctx.send, "question")).toMatchObject({ options: ["Continue"] })
  })

  it("offers a continuation after a timeout only when partial edits were saved", async () => {
    vi.mocked(tools.executeTool).mockImplementation(mutatingAddBlockResult as any)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        ...EMPTY_RESULT,
        textContent: "Adding a section.",
        toolCalls: [{ id: "add-1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Saved" } } }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
      .mockImplementationOnce(hangUntilAborted() as any)
    const ctx = setup({ messages: [{ role: "user", content: "create a report" }] })

    await run(ctx, { overallTimeoutMs: 25 })

    expect(ctx.session.blocks).toHaveLength(1)
    expect(ctx.session.agentContinuationToken).toEqual(expect.any(String))
    expect(ctx.session.agentContinuationReason).toBe("timeout")
    expect(findEvent(ctx.send, "continuation_available")).toMatchObject({ type: "continuation_available", reason: "timeout" })
  })

  it("does not claim saved progress when the overall timeout fires before any edit", async () => {
    vi.mocked(model.streamOpenAI).mockImplementation(hangUntilAborted() as any)
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx, { overallTimeoutMs: 25 })

    expect(ctx.session.status).toBe("waiting")
    expect(findEvent(ctx.send, "question")).toBeDefined()
    expect(ctx.session.agentContinuationToken ?? null).toBeNull()
    expect(ctx.session.messages).toHaveLength(1)
  })

  it("exits immediately without saving when the client disconnects", async () => {
    const clientSignal = new AbortController()
    clientSignal.abort()
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await expect(run(ctx, { clientSignal: clientSignal.signal })).rejects.toThrow("AGENT_ABORTED")

    expect(sessionModule.saveSession).not.toHaveBeenCalled()
    expect(sessionModule.pruneSessions).not.toHaveBeenCalled()
    expect(findEvent(ctx.send, "tool_call")).toBeUndefined()
    expect(findEvent(ctx.send, "state_update")).toBeUndefined()
  })

  it("surfaces AGENT_ABORTED and skips persistence when the client disconnects mid-stream", async () => {
    const client = new AbortController()
    vi.mocked(model.streamOpenAI).mockImplementation((async (params: any) => {
      client.abort() // disconnect while the provider call is in flight
      return hangUntilAborted()(params)
    }) as any)
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await expect(run(ctx, { clientSignal: client.signal })).rejects.toThrow("AGENT_ABORTED")

    expect(sessionModule.saveSession).not.toHaveBeenCalled()
    expect(findEvent(ctx.send, "tool_call")).toBeUndefined()
  })

  it("saves the session (status waiting) when the loop fails mid-turn", async () => {
    vi.mocked(model.streamOpenAI).mockRejectedValue(new Error("stream failed mid-way"))
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await expect(run(ctx)).rejects.toThrow("stream failed mid-way")

    expect(ctx.session.status).toBe("waiting")
    expect(sessionModule.saveSession).toHaveBeenCalledWith(expect.anything(), "user1", ctx.session, expect.anything())
    expect(budget.settleBudget).not.toHaveBeenCalled()
  })

  it("logs userPlan/provider/model context on stream errors", async () => {
    vi.mocked(model.streamOpenAI).mockRejectedValueOnce(Object.assign(new Error("provider exploded"), { status: 500 }))
    const ctx = setup({ messages: [{ role: "user", content: "hello there" }] })

    await expect(run(ctx)).rejects.toThrow("provider exploded")

    const streamErrorCall = ctx.logger.error.mock.calls.find((c: any[]) => c[0] === "Stream error")
    expect(streamErrorCall).toBeDefined()
    expect(streamErrorCall![1]).toMatchObject({
      userPlan: "free",
      provider: "openai",
      model: "gpt-5.4-nano",
      sessionId: "sess_1",
    })
  })

  it("repairs a dangling trailing tool-call group before persisting after a turn error", async () => {
    vi.mocked(model.streamOpenAI).mockRejectedValueOnce({ status: 500, message: "provider exploded" })
    vi.mocked(messages.repairToolCallOrdering).mockImplementation(((msgs: any[]) =>
      msgs.filter((m, i) => !(
        m.role === "assistant"
        && Array.isArray(m.content)
        && m.content.some((p: any) => p?.type === "tool-call")
        && i === msgs.length - 1
      ))
    ) as any)
    const ctx = setup({
      messages: [
        { role: "user", content: "hello there" },
        { role: "assistant", content: [{ type: "tool-call", toolCallId: "tc-x", toolName: "addBlock", input: { type: "section" } }] },
      ],
    })

    await expect(run(ctx)).rejects.toThrow("provider exploded")

    expect(messages.repairToolCallOrdering).toHaveBeenCalled()
    expect(ctx.session.messages.some(
      (m) => m.role === "assistant" && Array.isArray(m.content) && (m.content as any[]).some((p) => p?.type === "tool-call"),
    )).toBe(false)
    expect(ctx.session.status).toBe("waiting")
    expect(sessionModule.saveSession).toHaveBeenCalled()
  })

  it("settles budget with actual usage including planning tokens", async () => {
    vi.mocked(model.generatePlanningText).mockImplementation(async (...args: any[]) => {
      args[6]?.(25)
      return ""
    })
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      ...EMPTY_RESULT,
      textContent: "Hello!",
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
    })
    const ctx = setup({ messages: [{ role: "user", content: "build a report" }] })

    await run(ctx, {
      userPlan: "premium",
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true, freeWeeklyReserved: false },
      skipTotalSettlement: false,
    })

    expect(findEvent(ctx.send, "model_info")).toMatchObject({ budget_remaining: 500 })
    expect(budget.settleBudget).toHaveBeenCalledWith(ctx.env, "premium", "user1", 50_000, 55, { skipTotal: false })
  })

  it("settles budget even when the provider reports zero tokens", async () => {
    vi.mocked(model.streamOpenAI).mockResolvedValue({ ...EMPTY_RESULT, textContent: "Hello!" })
    const ctx = setup({ messages: [{ role: "user", content: "hi" }] })

    await run(ctx, {
      userPlan: "premium",
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true, freeWeeklyReserved: false },
      skipTotalSettlement: false,
    })

    expect(budget.settleBudget).toHaveBeenCalledWith(ctx.env, "premium", "user1", 50_000, 0, { skipTotal: false })
  })

  it("settles tokens consumed before an error instead of refunding everything", async () => {
    vi.mocked(model.generatePlanningText).mockImplementation(async (...args: any[]) => {
      args[6]?.(25)
      return ""
    })
    vi.mocked(model.streamOpenAI).mockRejectedValue(new Error("stream failed mid-way"))
    const ctx = setup({ messages: [{ role: "user", content: "build a report" }] })

    await expect(run(ctx, {
      userPlan: "premium",
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true, freeWeeklyReserved: false },
      skipTotalSettlement: false,
    })).rejects.toThrow("stream failed mid-way")

    expect(budget.settleBudget).toHaveBeenCalledWith(ctx.env, "premium", "user1", 50_000, 25, { skipTotal: false })
    expect(ctx.session.status).toBe("waiting")
    expect(sessionModule.saveSession).toHaveBeenCalled()
  })
})

describe("buildToolResultMessages", () => {
  it("returns error status when tool result fails", () => {
    const toolCalls = [{ id: "tc1", name: "removeBlock", args: { blockId: "x" } }]
    const toolResults = new Map()
    toolResults.set("tc1", { toolName: "removeBlock", success: false, error: "Block not found" })

    const msgs = buildToolResultMessages(toolCalls, toolResults)
    expect(msgs).toHaveLength(1)
    const output = msgs[0].content[0].output.value
    expect(output.status).toBe("error")
    expect(output.error).toBe("Block not found")
  })

  it("returns state from tool result on success", () => {
    const toolCalls = [{ id: "tc1", name: "addBlock", args: { type: "section" } }]
    const toolResults = new Map()
    toolResults.set("tc1", { toolName: "addBlock", success: true, state: { blocks: [{ id: "b1" }] } })

    const msgs = buildToolResultMessages(toolCalls, toolResults)
    expect(msgs).toHaveLength(1)
    const output = msgs[0].content[0].output.value
    expect(output.blocks).toEqual([{ id: "b1" }])
  })

  it("falls back to completed when result is not in map", () => {
    const toolCalls = [{ id: "tc1", name: "removeBlock", args: { blockId: "x" } }]
    const toolResults = new Map()

    const msgs = buildToolResultMessages(toolCalls, toolResults)
    expect(msgs).toHaveLength(1)
    const output = msgs[0].content[0].output.value
    expect(output.status).toBe("completed")
  })
})

describe("runAgentLoop Plan mode", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "test-model" })
    vi.mocked(model.getApiKeys).mockReturnValue(["test-key"])
    vi.mocked(model.getDefaultModel).mockReturnValue("test-model")
    vi.mocked(messages.classifyTask).mockReturnValue("complex")
    vi.mocked(sessionModule.saveSession).mockResolvedValue(true)
    vi.mocked(sessionModule.pruneSessions).mockResolvedValue(undefined)
    vi.mocked(model.generatePlanningText).mockResolvedValue("1. Add an introduction section.")
  })

  it("returns a saved read-only plan without entering the tool loop", async () => {
    const session = makeSession({ id: "session-1", messages: [{ role: "user", content: "Add an introduction" }] })
    const events: unknown[] = []
    const writer = { locked: false, close: vi.fn().mockResolvedValue(undefined) } as any

    await runAgentLoop({
      env: { DB: {} } as any,
      session,
      userId: "user-1",
      send: async (event) => { events.push(event) },
      writer,
      userPlan: "free",
      mode: "plan",
      logger: makeLogger(),
      modelPreference: "auto",
    })

    expect(events).toEqual([
      { type: "model_info", model: "test-model", provider: "openai", budget_remaining: 0, complexity: "complex", max_steps: 16 },
      { type: "plan", content: "1. Add an introduction section.", sessionId: "session-1" },
      { type: "plan_complete", sessionId: "session-1" },
    ])
    expect(session.messages.at(-1)).toEqual({ role: "assistant", content: "1. Add an introduction section." })
    expect(session.status).toBe("waiting")
    expect(model.streamOpenAI).not.toHaveBeenCalled()
    expect(sessionModule.saveSession).toHaveBeenCalledWith(expect.anything(), "user-1", session, expect.anything())
    expect(sessionModule.pruneSessions).toHaveBeenCalledWith(expect.anything(), "user-1", "free")
    expect(writer.close).toHaveBeenCalled()
  })
})
