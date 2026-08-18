// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { runAgentLoop } from "./run-agent"
import type { Session, Env } from "./types"

vi.mock("./model", () => ({
  streamOpenAI: vi.fn(),
  streamGemini: vi.fn(),
  selectProvider: vi.fn(),
  getApiKeys: vi.fn(),
  getDefaultModel: vi.fn(),
  generatePlanningText: vi.fn(),
  verifyDocumentState: vi.fn(),
}))

vi.mock("../utils/budget", () => ({
  getBudgetStatus: vi.fn(),
  settleBudget: vi.fn(),
}))

// These are the mocked versions — vitest hoists the mock before imports
import * as model from "./model"
import * as budget from "../utils/budget"

beforeEach(() => {
  vi.restoreAllMocks()
  let counter = 0
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `run-uuid-${++counter}`)
  vi.mocked(model.verifyDocumentState).mockResolvedValue({ ok: true, issues: [] })
  vi.mocked(budget.settleBudget).mockResolvedValue(undefined)
  vi.mocked(budget.getBudgetStatus).mockResolvedValue({ userRemaining: 1000, userDailyRemaining: 500 } as any)
})

const mockLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as any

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

function makeDb() {
  const stmt = { run: vi.fn().mockResolvedValue({ meta: { changes: 1 } }), first: vi.fn(), all: vi.fn().mockResolvedValue({ results: [] }) }
  return { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue(stmt) }) } as any
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return { AGENT_SESSIONS: {} as any, DB: makeDb(), ...overrides }
}

describe("runAgentLoop", () => {
  it("throws error when no API keys available", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue([])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hello" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })).rejects.toThrow("No API keys available for openai")
  })

  it("handles conversational response (text only, no tool calls)", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "Hello! How can I help you today?",
      toolCalls: [],
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      finishReason: "stop",
    })
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Should send model_info event
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "model_info" }))
    // Session should end in "waiting" status
    expect(session.status).toBe("waiting")
  })

  it("executes tool calls and updates session state", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    // First call returns a tool call (addBlock), second returns tool call (complete)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "Let me add a section",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section called Intro" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Should have added a block
    expect(session.blocks.length).toBeGreaterThan(0)
    expect((session.blocks[0] as any).type).toBe("section")
    expect((session.blocks[0] as any).data.heading).toBe("Intro")
    // Should have sent tool_call and state_update events
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "tool_call" }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "state_update" }))
  })

  it("routes DeepSeek through streamOpenAI and persists the reasoning part", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "Adding the section",
        reasoningText: "Let me think about the section.",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        reasoningText: "",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section called Intro" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledWith(expect.objectContaining({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      reasoningEffort: "low",
    }))
    expect(model.streamGemini).not.toHaveBeenCalled()

    // The stored assistant message must carry the reasoning part before the
    // tool call so DeepSeek's round-trip requirement is satisfied.
    const assistantMsg = session.messages.find((m) => m.role === "assistant" && Array.isArray(m.content))
    expect(assistantMsg).toBeDefined()
    expect((assistantMsg!.content as any[])[0]).toEqual({ type: "reasoning", text: "Let me think about the section." })
    expect((assistantMsg!.content as any[])[1]).toMatchObject({ type: "tool-call", toolName: "addBlock" })
    expect(session.status).toBe("complete")
  })

  it("falls back to Gemini when DeepSeek returns a 400", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI).mockRejectedValueOnce(Object.assign(new Error("400 bad request"), { status: 400 }))
    vi.mocked(model.streamGemini).mockResolvedValueOnce({
      textContent: "I can help with that.",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamGemini).toHaveBeenCalled()
    expect(session.status).toBe("waiting")
    const lastMsg = session.messages[session.messages.length - 1]
    expect(lastMsg).toMatchObject({ role: "assistant" })
    expect(JSON.stringify(lastMsg.content)).toContain("I can help with that.")
  })

  it("rotates DeepSeek keys on 429 then falls back to Gemini when exhausted", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-ds-1", "sk-ds-2"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error("429 rate limit"), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error("429 rate limit"), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error("429 rate limit"), { status: 429 }))
    vi.mocked(model.streamGemini).mockResolvedValueOnce({
      textContent: "Falling back.",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledTimes(3)
    expect(model.streamGemini).toHaveBeenCalledTimes(1)
  })

  it("retries once on a DeepSeek 524 (Cloudflare edge timeout), then keeps working", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error('{"error":{"message":"error code: 524\\n","code":524,"status":"<none>"}}'), { status: 524 }))
      .mockResolvedValueOnce({
        textContent: "Recovered after the timeout.",
        reasoningText: "",
        toolCalls: [],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "stop",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).not.toHaveBeenCalled()
    expect(session.status).toBe("waiting")
  })

  it("falls back to Gemini when DeepSeek keeps returning 524s", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const cfError = () => Object.assign(new Error('{"error":{"message":"error code: 524\\n","code":524,"status":"<none>"}}'), { status: 524 })
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(cfError())
      .mockRejectedValueOnce(cfError())
    vi.mocked(model.streamGemini).mockResolvedValueOnce({
      textContent: "Gemini fallback after repeated timeouts.",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).toHaveBeenCalledTimes(1)
    expect(session.status).toBe("waiting")
  })

  it("treats other Cloudflare edge codes (520-527) as transient", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error("502 Bad Gateway"), { status: 522 }))
      .mockRejectedValueOnce(Object.assign(new Error("502 Bad Gateway"), { status: 522 }))
    vi.mocked(model.streamGemini).mockResolvedValueOnce({
      textContent: "Gemini fallback.",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamGemini).toHaveBeenCalledTimes(1)
    expect(session.status).toBe("waiting")
  })

  it("saves the session (status waiting) when the loop fails mid-turn", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockRejectedValue(new Error("stream failed mid-way"))

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })).rejects.toThrow("stream failed mid-way")

    // Partial progress must be persisted so the turn can resume
    expect(session.status).toBe("waiting")
    expect(env.DB.prepare).toHaveBeenCalled()
  })

  it("retries a DeepSeek tool_choice 400 in place instead of falling back to Gemini", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(Object.assign(new Error("400 Thinking mode does not support this tool_choice"), { status: 400 }))
      .mockResolvedValueOnce({
        textContent: "Added the section.",
        reasoningText: "",
        toolCalls: [],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "stop",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).not.toHaveBeenCalled()
    // The first attempt forced tool choice; the retry must not.
    expect(vi.mocked(model.streamOpenAI).mock.calls[0][0].forceToolChoice).toBe(true)
    expect(vi.mocked(model.streamOpenAI).mock.calls[1][0].forceToolChoice).toBe(false)
    expect(session.status).toBe("waiting")
  })

  it("treats per-call MODEL_TIMEOUT as transient and falls back to Gemini", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-deepseek"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "deepseek", modelName: "deepseek-v4-flash" })
    vi.mocked(model.getDefaultModel).mockReturnValue("deepseek-v4-flash")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const timeoutErr = Object.assign(new Error("MODEL_TIMEOUT"), { name: "MODEL_TIMEOUT", status: 524 })
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
    vi.mocked(model.streamGemini).mockResolvedValueOnce({
      textContent: "Gemini fallback after timeout.",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: "low",
    })

    expect(model.streamOpenAI).toHaveBeenCalledTimes(2)
    expect(model.streamGemini).toHaveBeenCalledTimes(1)
    expect(session.status).toBe("waiting")
  })

  it("does not claim saved progress when the overall timeout fires before any edit", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    // Emulate the real streamOpenAI: hang until the signal aborts, then return
    // an empty (aborted) result instead of throwing.
    vi.mocked(model.streamOpenAI).mockImplementation(async (params: any) => {
      try {
        await new Promise<void>((_resolve, reject) => {
          const rejectAbort = () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))
          if (params.signal?.aborted) {
            rejectAbort()
            return
          }
          params.signal?.addEventListener("abort", rejectAbort, { once: true })
        })
      } catch (err: any) {
        if (err?.name === "AbortError") {
          return { textContent: "", reasoningText: "", toolCalls: [], usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, finishReason: "aborted" }
        }
        throw err
      }
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      overallTimeoutMs: 25,
    })

    // No crash — the turn ended visibly instead of closing the stream silently
    expect(session.status).toBe("waiting")
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "question" }))
    expect(session.agentContinuationToken).toBeNull()
    expect(session.messages.some(
      m => typeof m.content === "string" && m.content.includes("processing limit")
    )).toBe(false)
  })

  it("does not save the session when the client disconnects", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "Hello! How can I help you today?",
      toolCalls: [],
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    const clientSignal = new AbortController()
    clientSignal.abort()

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      clientSignal: clientSignal.signal,
    })).rejects.toThrow("AGENT_ABORTED")

    // No DB write on disconnect — nothing to resume
    expect(env.DB.prepare).not.toHaveBeenCalled()
  })

  it("offers one persisted continuation after the complex step budget", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    let call = 0
    vi.mocked(model.streamOpenAI).mockImplementation(async () => ({
      textContent: "Editing the document.",
      reasoningText: "",
      toolCalls: [{
        id: `add-${++call}`,
        name: "addBlock",
        args: { type: "section", data: { heading: `Section ${call}`, content: "Content" }, reasoning: "Adding progress" },
      }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    }))

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "create a detailed report" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    expect(call).toBe(16)
    expect(session.status).toBe("waiting")
    expect(session.agentContinuationToken).toEqual(expect.any(String))
    expect(session.agentContinuationReason).toBe("step_limit")
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      type: "model_info",
      complexity: "complex",
      max_steps: 16,
    }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      type: "continuation_available",
      reason: "step_limit",
      continuationToken: session.agentContinuationToken,
    }))
  })

  it("advertises the larger approved-plan budget", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "",
      reasoningText: "",
      toolCalls: [],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "stop",
    })

    const env = makeEnv()
    const session = makeSession({
      messages: [
        { role: "assistant", content: [{ type: "tool-call", toolName: "askUser", toolCallId: "q1", input: { question: "Apply this plan?" } }] },
        { role: "user", content: "yes" },
      ],
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      type: "model_info",
      complexity: "approval",
      max_steps: 20,
    }))
  })

  it("offers a continuation after a timeout only when partial edits were saved", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "Adding a section.",
        reasoningText: "",
        toolCalls: [{ id: "add-1", name: "addBlock", args: { type: "section", data: { heading: "Intro", content: "Saved" }, reasoning: "Adding progress" } }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
      .mockImplementationOnce(async () => {
        await new Promise<void>(resolve => setTimeout(resolve, 1000))
        return { textContent: "", reasoningText: "", toolCalls: [], usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, finishReason: "aborted" }
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "create a report" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      overallTimeoutMs: 25,
    })

    expect(session.blocks).toHaveLength(1)
    expect(session.agentContinuationToken).toEqual(expect.any(String))
    expect(session.agentContinuationReason).toBe("timeout")
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "continuation_available", reason: "timeout" }))
  })

  it("does not offer a second automatic continuation", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockImplementation(async () => ({
      textContent: "Editing.",
      reasoningText: "",
      toolCalls: [{ id: "add", name: "addBlock", args: { type: "section", data: { heading: "More", content: "Content" }, reasoning: "Adding progress" } }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    }))

    const env = makeEnv()
    const session = makeSession({
      messages: [{ role: "user", content: "continue the report" }],
      agentContinuationCount: 1,
      agentContinuationToken: "already-used",
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    expect(session.agentContinuationToken).toBeNull()
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "continuation_available" }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "question", options: ["Continue"] }))
  })

  it("complete event carries a string title (never a Promise)", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "Let me add a section",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 20, completionTokens: 30, totalTokens: 50 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section called Intro" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    expect(session.status).toBe("complete")
    expect(typeof session.title).toBe("string")
    const completeEvent = send.mock.calls.find((c: any[]) => c[0]?.type === "complete")?.[0]
    expect(completeEvent).toBeDefined()
    expect(typeof completeEvent.title).toBe("string")
    expect(typeof completeEvent.sessionTitle).toBe("string")
    // The complete payload must survive JSON serialization (a Promise would become {})
    expect(JSON.parse(JSON.stringify(completeEvent)).title).toEqual(completeEvent.title)
  })

  it("reports tool errors without crashing", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "removeBlock",
          args: { blockId: "nonexistent" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "Let me fix that",
        toolCalls: [{
          id: "tc2", name: "addBlock",
          args: { reasoning: "fix", type: "section", data: { heading: "New", content: "Text" } },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc3", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({
      messages: [{ role: "user", content: "fix the document" }],
      blocks: [{ id: "b1", type: "section", data: { heading: "A", content: "" } }],
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    const initialMsgCount = session.messages.length

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Should have sent tool_error for the failed removeBlock
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "tool_error" }))
    // Should NOT have sent the raw error text as a user-visible text event
    const textEvents = send.mock.calls.filter((c: any[]) => c[0]?.type === "text")
    const errorTextEvents = textEvents.filter((c: any[]) => c[0]?.content?.includes("SYSTEM ERROR") || c[0]?.content?.includes("Error calling"))
    expect(errorTextEvents.length).toBe(0)
    // Should have recovered and added a new block
    expect(session.blocks.length).toBeGreaterThan(0)
    // Error feedback should be in conversation history
    const errorFeedbackMsgs = session.messages.filter(
      m => typeof m.content === "string" && m.content.includes("Tool") && m.content.includes("reported an error")
    )
    expect(errorFeedbackMsgs.length).toBeGreaterThan(0)
    // Error feedack should be in current turn messages
    const turnMsgs = session.messages.slice(initialMsgCount)
    expect(turnMsgs.some(m => typeof m.content === "string" && m.content.includes("Tool") && m.content.includes("reported an error"))).toBe(true)
  })

  it("handles 3 consecutive errors by breaking loop", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    // Return a tool call with invalid language that will be rejected
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "",
      toolCalls: [{
        id: "tc1", name: "addBlock",
        args: { reasoning: "bad", type: "code", data: { language: "madeuplang", code: "test" } },
      }],
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      finishReason: "tool_calls",
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Should have sent at least one tool_error (after model_info)
    const toolErrorCalls = send.mock.calls.filter((c: any[]) => c[0]?.type === "tool_error")
    expect(toolErrorCalls.length).toBeGreaterThan(0)
  })

  it("updates session from askUser in approval mode", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const pastMsgs = [
      { role: "user", content: "add a section" },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "tc0", toolName: "askUser", input: { question: "Shall I add a section?" } }],
      },
    ]

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding approved section", type: "section", data: { heading: "Approved", content: "Text" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "Done",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({
      messages: [...pastMsgs, { role: "user", content: "yes" }],
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Block should be added (approval was granted)
    expect(session.blocks.length).toBeGreaterThan(0)
  })

  it("handles rate limiting by rotating keys", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["key1", "key2"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    // First call is rate limited, second succeeds, third completes
    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce({ status: 429, message: "rate limit exceeded" })
      .mockResolvedValueOnce({
        textContent: "Here you go",
        toolCalls: [{
          id: "tc2", name: "addBlock",
          args: { reasoning: "test", type: "section", data: { heading: "H", content: "C" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc3", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Should eventually succeed (key rotation worked)
    expect(session.blocks.length).toBeGreaterThan(0)
  })

  // ─── buildToolResultMessages ─────────────────────────────────────────────

describe("buildToolResultMessages", () => {
  it("returns error status when tool result fails", async () => {
    const { buildToolResultMessages } = await import("./run-agent")
    const toolCalls = [{ id: "tc1", name: "removeBlock", args: { blockId: "x" } }]
    const toolResults = new Map()
    toolResults.set("tc1", { toolName: "removeBlock", success: false, error: "Block not found" })

    const messages = buildToolResultMessages(toolCalls, toolResults)
    expect(messages).toHaveLength(1)
    const output = messages[0].content[0].output.value
    expect(output.status).toBe("error")
    expect(output.error).toBe("Block not found")
  })

  it("returns state from tool result on success", async () => {
    const { buildToolResultMessages } = await import("./run-agent")
    const toolCalls = [{ id: "tc1", name: "addBlock", args: { type: "section" } }]
    const toolResults = new Map()
    toolResults.set("tc1", { toolName: "addBlock", success: true, state: { blocks: [{ id: "b1" }] } })

    const messages = buildToolResultMessages(toolCalls, toolResults)
    expect(messages).toHaveLength(1)
    const output = messages[0].content[0].output.value
    expect(output.blocks).toEqual([{ id: "b1" }])
  })

  it("falls back to completed when result is not in map", async () => {
    const { buildToolResultMessages } = await import("./run-agent")
    const toolCalls = [{ id: "tc1", name: "removeBlock", args: { blockId: "x" } }]
    const toolResults = new Map()

    const messages = buildToolResultMessages(toolCalls, toolResults)
    expect(messages).toHaveLength(1)
    const output = messages[0].content[0].output.value
    expect(output.status).toBe("completed")
  })
})

  it("throws error when getDefaultModel returns null", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: null })
    vi.mocked(model.getDefaultModel).mockReturnValue(null)

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })).rejects.toThrow()
  })

  // ─── Critic gate (verification) ─────────────────────────────────────────

  it("rejects completion when verification fails, then accepts after fixes", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    // Step 1: edit, Step 2: complete (critic rejects), Step 3: fix, Step 4: complete (accepted)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc3", name: "setTitle",
          args: { title: "My Report" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc4", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })

    vi.mocked(model.verifyDocumentState)
      .mockResolvedValueOnce({ ok: false, issues: ["Missing title", "No conclusion section"] })
      .mockResolvedValueOnce({ ok: true, issues: [] })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "create a report" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Critic ran twice (reject + accept)
    expect(model.verifyDocumentState).toHaveBeenCalledTimes(2)
    // Session completed after the fix
    expect(session.status).toBe("complete")
    // The rejection was surfaced as a tool_error for complete
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "tool_error", toolName: "complete" }))
    // The fix (setTitle) landed
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "state_update", title: "My Report" }))
    // A lesson was recorded from the rejected completion
    expect(session.lessons?.some(l => l.includes("verification"))).toBe(true)
  })

  it("accepts completion when the critic fails (fail-open)", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })

    vi.mocked(model.verifyDocumentState).mockRejectedValue(new Error("critic API down"))

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    expect(session.status).toBe("complete")
  })

  it("verifies completion even when no doc edits were made this turn", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    // Step 1: complete with NO edits (critic rejects), Step 2: addBlock, Step 3: complete (accepted)
    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "complete",
          args: { changesMade: [], validation: "no edits", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "Intro", content: "Hello" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc3", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })

    vi.mocked(model.verifyDocumentState)
      .mockResolvedValueOnce({ ok: false, issues: ["No changes were made to the document"] })
      .mockResolvedValueOnce({ ok: true, issues: [] })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "add a section to my document" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Critic ran on the no-edit completion AND the fixed completion
    expect(model.verifyDocumentState).toHaveBeenCalledTimes(2)
    expect(session.status).toBe("complete")
    // The no-edit completion was rejected as a tool_error
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "tool_error", toolName: "complete", error: expect.stringContaining("No changes were made") }))
    // A lesson was recorded from the rejected completion
    expect(session.lessons?.some(l => l.includes("verification"))).toBe(true)
  })

  // ─── Content previews & lessons ─────────────────────────────────────────

  it("includes content previews in the system prompt", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI).mockResolvedValueOnce({
      textContent: "",
      toolCalls: [{
        id: "tc1", name: "complete",
        args: { changesMade: [], validation: "no edits", message: "Done" },
      }],
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      finishReason: "tool_calls",
    })

    const env = makeEnv()
    const session = makeSession({
      messages: [{ role: "user", content: "thanks, all set" }],
      blocks: [{ id: "b1", type: "section", data: { heading: "Intro", content: "Unique preamble text" } }],
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    const firstCall = vi.mocked(model.streamOpenAI).mock.calls[0][0]
    expect(firstCall.systemPrompt).toContain("Unique preamble text")
    expect(firstCall.systemPrompt).toContain("preview")
  })

  it("records lessons from tool errors and injects them into the next prompt", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    vi.mocked(model.streamOpenAI)
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "removeBlock",
          args: { blockId: "nonexistent" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc2", name: "addBlock",
          args: { reasoning: "fix", type: "section", data: { heading: "New", content: "Text" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc3", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({
      messages: [{ role: "user", content: "clean up the document" }],
      blocks: [{ id: "b1", type: "section", data: { heading: "A", content: "" } }],
    })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // Lesson recorded from the failed removeBlock
    expect(session.lessons?.some(l => l.includes("removeBlock") && l.includes("readBlocks"))).toBe(true)
    // Lesson injected into the next step's system prompt
    const secondCall = vi.mocked(model.streamOpenAI).mock.calls[1][0]
    expect(secondCall.systemPrompt).toContain("LESSONS LEARNED")
    expect(secondCall.systemPrompt).toContain("never guess or invent")
  })

  it("exits immediately when the client disconnects", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "Hello! How can I help you today?",
      toolCalls: [],
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      finishReason: "stop",
    })
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    const clientSignal = new AbortController()
    clientSignal.abort()

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      clientSignal: clientSignal.signal,
    })).rejects.toThrow("AGENT_ABORTED")

    // No document-editing work was performed after the disconnect
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "tool_call" }))
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "state_update" }))
  })

  it("settles budget with actual usage including planning tokens", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "Hello!",
      toolCalls: [],
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      finishReason: "stop",
    })
    vi.mocked(model.generatePlanningText).mockImplementation(async (...args: any[]) => {
      args[6]?.(25)
      return ""
    })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "build a report" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true },
      skipTotalSettlement: false,
    })

    expect(budget.settleBudget).toHaveBeenCalledWith(env, "premium", "user1", 50_000, 55, { skipTotal: false })
  })

  it("settles budget even when the provider reports zero tokens", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.streamOpenAI).mockResolvedValue({
      textContent: "Hello!",
      toolCalls: [],
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      finishReason: "stop",
    })
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hi" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true },
      skipTotalSettlement: false,
    })

    expect(budget.settleBudget).toHaveBeenCalledWith(env, "premium", "user1", 50_000, 0, { skipTotal: false })
  })

  it("settles tokens consumed before an error instead of refunding everything", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockImplementation(async (...args: any[]) => {
      args[6]?.(25)
      return ""
    })
    vi.mocked(model.streamOpenAI).mockRejectedValue(new Error("stream failed mid-way"))

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "build a report" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "premium", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
      budgetReservation: { totalReserved: true, freeReserved: false, userReserved: true, premiumDailyReserved: true },
      skipTotalSettlement: false,
    })).rejects.toThrow("stream failed mid-way")

    expect(budget.settleBudget).toHaveBeenCalledWith(env, "premium", "user1", 50_000, 25, { skipTotal: false })
  })

  it("repairs tool-call ordering on a provider 400 and retries the step", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")

    const brokenHistory = [
      { role: "user", content: "add a section" },
      {
        role: "tool",
        content: [{ type: "tool-result", toolCallId: "orphan", toolName: "addBlock", output: { type: "json", value: { status: "completed" } } }],
      },
    ]

    vi.mocked(model.streamOpenAI)
      .mockRejectedValueOnce({ status: 400, message: "400 Invalid parameter: messages with role 'tool' must be a response to a preceeding message with 'tool_calls'" })
      .mockResolvedValueOnce({
        textContent: "",
        toolCalls: [{
          id: "tc1", name: "addBlock",
          args: { reasoning: "Adding section", type: "section", data: { heading: "H", content: "C" } },
        }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        finishReason: "tool_calls",
      })
      .mockResolvedValueOnce({
        textContent: "Done",
        toolCalls: [{
          id: "tc2", name: "complete",
          args: { changesMade: ["Added section"], validation: "ok", message: "Done" },
        }],
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
        finishReason: "tool_calls",
      })

    const env = makeEnv()
    const session = makeSession({ messages: brokenHistory })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })

    // The orphan tool message was repaired away before the retry, the step
    // succeeded, and the repair was logged with payment-tier context.
    expect(session.blocks.length).toBeGreaterThan(0)
    expect(session.messages.filter(m => m.role === "tool").length).toBeGreaterThan(0)
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining("tool-call ordering"),
      expect.objectContaining({ userPlan: "free", provider: "openai", model: "gpt-5.4-nano" }),
    )
  })

  it("logs userPlan and provider context on stream errors", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockRejectedValueOnce({ status: 500, message: "provider exploded" })

    const env = makeEnv()
    const session = makeSession({ messages: [{ role: "user", content: "hello there" }] })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })).rejects.toThrow("provider exploded")

    const streamErrorCall = mockLogger.error.mock.calls.find((c: any[]) => c[0] === "Stream error")
    expect(streamErrorCall).toBeDefined()
    expect(streamErrorCall![1]).toMatchObject({
      userPlan: "free",
      provider: "openai",
      model: "gpt-5.4-nano",
      sessionId: "sess_1",
    })
  })

  it("repairs a dangling trailing tool-call group when the turn errors", async () => {
    vi.mocked(model.getApiKeys).mockReturnValue(["sk-test"])
    vi.mocked(model.selectProvider).mockReturnValue({ provider: "openai", modelName: "gpt-5.4-nano" })
    vi.mocked(model.getDefaultModel).mockReturnValue("gpt-5.4-nano")
    vi.mocked(model.generatePlanningText).mockResolvedValue("")
    vi.mocked(model.streamOpenAI).mockRejectedValueOnce({ status: 500, message: "provider exploded" })

    const danglingHistory = [
      { role: "user", content: "hello there" },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "tc-x", toolName: "addBlock", input: { type: "section" } }],
      },
    ]

    const env = makeEnv()
    const session = makeSession({ messages: danglingHistory })
    const send = vi.fn().mockResolvedValue(undefined)
    const writer = { write: vi.fn(), close: vi.fn().mockResolvedValue(undefined), ready: Promise.resolve(undefined), closed: Promise.resolve(undefined), locked: false } as any

    await expect(runAgentLoop({
      env, session, userId: "user1", send, writer,
      userPlan: "free", logger: mockLogger,
      modelPreference: "auto", reasoningEffort: undefined,
    })).rejects.toThrow("provider exploded")

    // The dangling assistant message (tool-calls with no results) is dropped
    // before the session is persisted.
    expect(session.messages.some(m =>
      m.role === "assistant" && Array.isArray(m.content) &&
      (m.content as any[]).some(p => p?.type === "tool-call")
    )).toBe(false)
  })
})
