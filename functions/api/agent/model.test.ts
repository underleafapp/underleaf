// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  selectProvider,
  getApiKeys,
  getDefaultModel,
  convertToOpenAIMessages,
  convertToGeminiMessages,
  convertToOpenAITools,
  convertToGeminiTools,
  streamOpenAI,
  generatePlanningText,
  verifyDocumentState,
} from "./model"
import type { Env } from "./types"

const { openaiCreateMock, openaiInstances } = vi.hoisted(() => ({
  openaiCreateMock: vi.fn(),
  openaiInstances: [] as Array<{ baseURL?: string }>,
}))

vi.mock("openai", () => ({
  default: class {
    baseURL?: string
    constructor(opts: { apiKey: string; baseURL?: string }) {
      this.baseURL = opts?.baseURL
      openaiInstances.push(this)
    }
    chat = {
      completions: {
        create: openaiCreateMock,
      },
    }
  },
}))

beforeEach(() => {
  vi.restoreAllMocks()
  openaiCreateMock.mockReset()
  openaiInstances.length = 0
})

const mockEnv = (overrides: Partial<Env> = {}): Env => ({
  AGENT_SESSIONS: {} as any,
  DB: {} as any,
  ...overrides,
})

function streamFrom(chunks: any[]) {
  return (async function* () {
    for (const c of chunks) yield c
  })()
}

describe("selectProvider", () => {
  it("returns OpenAI when auto and server has OpenAI key", () => {
    const result = selectProvider("auto", { hasOpenAI: true, hasGemini: false, hasDeepSeek: false, userPlan: "free" })
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBeUndefined()
  })

  it("returns Gemini when auto and only server has Gemini key", () => {
    const result = selectProvider("auto", { hasOpenAI: false, hasGemini: true, hasDeepSeek: false, userPlan: "free" })
    expect(result.provider).toBe("gemini")
  })

  it("prefers OpenAI over Gemini when auto and both keys are available", () => {
    const result = selectProvider("auto", { hasOpenAI: true, hasGemini: true, hasDeepSeek: false, userPlan: "free" })
    expect(result.provider).toBe("openai")
  })

  it("defaults premium users to Luna regardless of legacy DeepSeek keys", () => {
    const result = selectProvider("auto", { hasOpenAI: true, hasGemini: true, hasDeepSeek: true, userPlan: "premium" })
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBe("gpt-5.6-luna")
  })

  it("does not route free users to DeepSeek on auto even when a key exists", () => {
    const result = selectProvider("auto", { hasOpenAI: true, hasGemini: false, hasDeepSeek: true, userPlan: "free" })
    expect(result.provider).toBe("openai")
  })

  it("does not fall back to DeepSeek when it is the only provider key", () => {
    const result = selectProvider("auto", { hasOpenAI: false, hasGemini: false, hasDeepSeek: true, userPlan: "premium" })
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBe("gpt-5.6-luna")
  })

  it("falls back to OpenAI when no keys available (auto)", () => {
    const result = selectProvider("auto", { hasOpenAI: false, hasGemini: false, hasDeepSeek: false, userPlan: "free" })
    expect(result.provider).toBe("openai")
  })

  it("returns specific OpenAI model by name", () => {
    const result = selectProvider("gpt-5.4-mini", { hasOpenAI: false, hasGemini: false, hasDeepSeek: false })
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBe("gpt-5.4-mini")
  })

  it("returns specific Gemini model by name", () => {
    const result = selectProvider("gemini-3.6-flash", { hasOpenAI: false, hasGemini: false, hasDeepSeek: false })
    expect(result.provider).toBe("gemini")
    expect(result.modelName).toBe("gemini-3.6-flash")
  })

  it("returns specific DeepSeek model by name", () => {
    const result = selectProvider("deepseek-v4-flash", { hasOpenAI: false, hasGemini: false, hasDeepSeek: false })
    expect(result.provider).toBe("deepseek")
    expect(result.modelName).toBe("deepseek-v4-flash")
  })

  it("defaults to OpenAI for unknown model preference", () => {
    const result = selectProvider("unknown-model", { hasOpenAI: false, hasGemini: false, hasDeepSeek: false })
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBeUndefined()
  })
})

describe("getApiKeys", () => {
  it("returns server OpenAI keys from comma-separated env var", () => {
    const env = mockEnv({ OPENAI_API_KEYS: "key1,key2,key3" })
    const keys = getApiKeys(env, "openai")
    expect(keys).toEqual(["key1", "key2", "key3"])
  })

  it("returns single server OpenAI key", () => {
    const env = mockEnv({ OPENAI_API_KEY: "single-key" })
    const keys = getApiKeys(env, "openai")
    expect(keys).toEqual(["single-key"])
  })

  it("prefers OPENAI_API_KEYS over OPENAI_API_KEY", () => {
    const env = mockEnv({ OPENAI_API_KEYS: "k1,k2", OPENAI_API_KEY: "fallback" })
    const keys = getApiKeys(env, "openai")
    expect(keys).toEqual(["k1", "k2"])
  })

  it("returns empty array when no OpenAI keys available", () => {
    const keys = getApiKeys(mockEnv(), "openai")
    expect(keys).toEqual([])
  })

  it("returns server Gemini keys from comma-separated env var", () => {
    const env = mockEnv({ GEMINI_API_KEYS: "gk1,gk2" })
    const keys = getApiKeys(env, "gemini")
    expect(keys).toEqual(["gk1", "gk2"])
  })

  it("returns single server Gemini key", () => {
    const env = mockEnv({ GEMINI_API_KEY: "single-gemini" })
    const keys = getApiKeys(env, "gemini")
    expect(keys).toEqual(["single-gemini"])
  })

  it("returns server DeepSeek keys from comma-separated env var", () => {
    const env = mockEnv({ DEEPSEEK_API_KEYS: "dk1,dk2" })
    const keys = getApiKeys(env, "deepseek")
    expect(keys).toEqual(["dk1", "dk2"])
  })

  it("returns single server DeepSeek key", () => {
    const env = mockEnv({ DEEPSEEK_API_KEY: "single-deepseek" })
    const keys = getApiKeys(env, "deepseek")
    expect(keys).toEqual(["single-deepseek"])
  })

  it("prefers DEEPSEEK_API_KEYS over DEEPSEEK_API_KEY", () => {
    const env = mockEnv({ DEEPSEEK_API_KEYS: "dk1,dk2", DEEPSEEK_API_KEY: "fallback" })
    const keys = getApiKeys(env, "deepseek")
    expect(keys).toEqual(["dk1", "dk2"])
  })

  it("returns empty array when no DeepSeek keys available", () => {
    const keys = getApiKeys(mockEnv(), "deepseek")
    expect(keys).toEqual([])
  })
})

describe("getDefaultModel", () => {
  it("returns cheap OpenAI model for free plan", () => {
    expect(getDefaultModel("openai", true)).toBe("gpt-5.4-nano")
  })

  it("returns default OpenAI model for premium plan", () => {
    expect(getDefaultModel("openai", false)).toBe("gpt-5.4-mini")
  })

  it("returns default Gemini model", () => {
    expect(getDefaultModel("gemini", false)).toBe("gemini-3.5-flash-lite")
  })

  it("respects env overrides for OpenAI cheap", () => {
    const env = mockEnv({ OPENAI_MODEL_CHEAP: "gpt-4o-mini" })
    expect(getDefaultModel("openai", true, env)).toBe("gpt-4o-mini")
  })

  it("respects env overrides for OpenAI default", () => {
    const env = mockEnv({ OPENAI_MODEL_DEFAULT: "gpt-4o" })
    expect(getDefaultModel("openai", false, env)).toBe("gpt-4o")
  })

  it("respects env overrides for Gemini default", () => {
    const env = mockEnv({ GEMINI_MODEL_DEFAULT: "gemini-2.0-flash" })
    expect(getDefaultModel("gemini", false, env)).toBe("gemini-2.0-flash")
  })

  it("returns default DeepSeek model", () => {
    expect(getDefaultModel("deepseek", false)).toBe("deepseek-v4-flash")
  })

  it("respects env overrides for DeepSeek default", () => {
    const env = mockEnv({ DEEPSEEK_MODEL_DEFAULT: "deepseek-v4-pro" })
    expect(getDefaultModel("deepseek", true, env)).toBe("deepseek-v4-pro")
  })
})



describe("convertToOpenAIMessages", () => {
  const systemPrompt = "You are a helpful assistant."

  it("starts with a system message", () => {
    const result = convertToOpenAIMessages(systemPrompt, [])
    expect(result[0]).toEqual({ role: "system", content: systemPrompt })
  })

  it("converts user messages with string content", () => {
    const msgs = [{ role: "user", content: "Hello" }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    expect(result[1]).toEqual({ role: "user", content: "Hello" })
  })

  it("converts hydrated Luna image parts to native image content", () => {
    const result = convertToOpenAIMessages(systemPrompt, [{
      role: "user",
      content: [
        { type: "text", text: "Describe this image" },
        { type: "image_data", data: "data:image/png;base64,AAAA" },
      ],
    }])
    expect(result[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Describe this image" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
      ],
    })
  })

  it("skips null/undefined messages", () => {
    const result = convertToOpenAIMessages(systemPrompt, [null, undefined] as any)
    expect(result).toHaveLength(1)
  })

  it("converts assistant messages with string content", () => {
    const msgs = [{ role: "assistant", content: "Hi there!" }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    expect(result[1]).toEqual({ role: "assistant", content: "Hi there!" })
  })

  it("converts assistant messages with tool-call parts", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "text", text: "Working..." },
        { type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section" } },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    const assistantMsg = result[1]
    expect(assistantMsg.role).toBe("assistant")
    expect(assistantMsg.content).toBe("Working...")
    expect(assistantMsg.tool_calls).toHaveLength(1)
    expect(assistantMsg.tool_calls[0].function.name).toBe("addBlock")
  })

  it("handles assistant message with only tool-calls (null content)", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "tool-call", toolCallId: "tc1", toolName: "setTitle", input: { title: "Hello" } },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    const assistantMsg = result[1]
    expect(assistantMsg.content).toBeNull()
    expect(assistantMsg.tool_calls).toHaveLength(1)
  })

  it("converts tool messages with tool-result parts", () => {
    const msgs = [{
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: "tc1",
        toolName: "addBlock",
        output: { type: "json", value: { status: "success" } },
      }],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    expect(result[1]).toEqual({
      role: "tool",
      tool_call_id: "tc1",
      content: JSON.stringify({ status: "success" }),
    })
  })

  it("handles tool-result with result field instead of output", () => {
    const msgs = [{
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: "tc1",
        toolName: "addBlock",
        result: { status: "ok" },
      }],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs)
    expect(result[1].content).toBe(JSON.stringify({ status: "ok" }))
  })

  it("handles tool messages with no content", () => {
    const result = convertToOpenAIMessages(systemPrompt, [{ role: "tool", content: [] }])
    expect(result).toHaveLength(1)
  })

  it("round-trips reasoning_content for assistant tool-call messages when preserving", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "reasoning", text: "First check the block." },
        { type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section" } },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs, true)
    const assistantMsg = result[1]
    expect(assistantMsg.reasoning_content).toBe("First check the block.")
    expect(assistantMsg.content).toBeNull()
    expect(assistantMsg.tool_calls).toHaveLength(1)
  })

  it("round-trips reasoning_content for assistant messages without tool calls when preserving", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "reasoning", text: "thinking" },
        { type: "text", text: "answer" },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs, true)
    const assistantMsg = result[1]
    expect(assistantMsg.reasoning_content).toBe("thinking")
    expect(assistantMsg.content).toBe("answer")
    expect(assistantMsg.tool_calls).toBeUndefined()
  })

  it("does not emit reasoning_content when preserving is off", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "reasoning", text: "thinking" },
        { type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section" } },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs, false)
    expect(result[1].reasoning_content).toBeUndefined()
  })

  it("joins multiple reasoning parts into one reasoning_content", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "reasoning", text: "part one" },
        { type: "reasoning", text: "part two" },
        { type: "tool-call", toolCallId: "tc1", toolName: "setTitle", input: { title: "X" } },
      ],
    }]
    const result = convertToOpenAIMessages(systemPrompt, msgs, true)
    expect(result[1].reasoning_content).toBe("part onepart two")
  })
})

describe("convertToGeminiMessages", () => {
  const systemPrompt = "You are a helpful assistant."

  it("includes system instruction", () => {
    const { systemInstruction } = convertToGeminiMessages(systemPrompt, [])
    expect(systemInstruction).toEqual({ role: "system", parts: [{ text: systemPrompt }] })
  })

  it("converts user messages with string content", () => {
    const { contents } = convertToGeminiMessages(systemPrompt, [{ role: "user", content: "Hello" }])
    expect(contents[0]).toEqual({ role: "user", parts: [{ text: "Hello" }] })
  })

  it("converts assistant messages with string content", () => {
    const { contents } = convertToGeminiMessages(systemPrompt, [{ role: "assistant", content: "Hi!" }])
    expect(contents[0]).toEqual({ role: "model", parts: [{ text: "Hi!" }] })
  })

  it("converts assistant messages with tool-call parts", () => {
    const msgs = [{
      role: "assistant",
      content: [
        { type: "text", text: "Working" },
        { type: "tool-call", toolCallId: "tc1", toolName: "addBlock", input: { type: "section" } },
      ],
    }]
    const { contents } = convertToGeminiMessages(systemPrompt, msgs)
    const modelMsg = contents[0]
    expect(modelMsg.role).toBe("model")
    const fcPart = modelMsg.parts.find((p: any) => p.functionCall)
    expect(fcPart.functionCall.name).toBe("addBlock")
  })

  it("converts tool messages with function responses", () => {
    const msgs = [{
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: "tc1",
        toolName: "addBlock",
        output: { type: "json", value: { status: "success" } },
      }],
    }]
    const { contents } = convertToGeminiMessages(systemPrompt, msgs)
    expect(contents[0].role).toBe("function")
    expect(contents[0].parts[0].functionResponse.name).toBe("addBlock")
  })

  it("converts tool message with result field", () => {
    const msgs = [{
      role: "tool",
      content: [{
        type: "tool-result",
        toolCallId: "tc1",
        toolName: "addBlock",
        result: { status: "ok" },
      }],
    }]
    const { contents } = convertToGeminiMessages(systemPrompt, msgs)
    expect(contents[0].parts[0].functionResponse.response).toEqual({ status: "ok" })
  })

  it("skips null/undefined messages", () => {
    const { contents } = convertToGeminiMessages(systemPrompt, [null, undefined] as any)
    expect(contents).toHaveLength(0)
  })
})

describe("convertToOpenAITools", () => {
  it("converts tool definitions to OpenAI format", () => {
    const tools = [
      { name: "test", description: "A test tool", parameters: { type: "object", properties: { x: { type: "string" } } } },
    ]
    const result = convertToOpenAITools(tools)
    expect(result).toEqual([{
      type: "function",
      function: { name: "test", description: "A test tool", parameters: { type: "object", properties: { x: { type: "string" } } } },
    }])
  })

  it("handles empty array", () => {
    expect(convertToOpenAITools([])).toEqual([])
  })
})

describe("convertToGeminiTools", () => {
  it("converts tool definitions to Gemini format", () => {
    const tools = [
      { name: "test", description: "A test tool", parameters: { type: "object" } },
    ]
    const result = convertToGeminiTools(tools)
    expect(result).toEqual([{
      functionDeclarations: [{
        name: "test",
        description: "A test tool",
        parameters: { type: "object" },
      }],
    }])
  })

  it("handles empty array (returns empty functionDeclarations wrapper)", () => {
    const result = convertToGeminiTools([])
    expect(result).toHaveLength(1)
    expect(result[0].functionDeclarations).toEqual([])
  })
})

describe("streamOpenAI", () => {
  const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() } as any

  it("routes DeepSeek through the DeepSeek base URL with thinking + effort", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "", reasoning_content: "Let me plan." }, finish_reason: null }], usage: null },
      { choices: [{ delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_1", function: { name: "addBlock", arguments: "{\"type\":\"section\"}" } }] }, finish_reason: "tool_calls" }], usage: null },
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } },
    ]))
    const onChunk = vi.fn().mockResolvedValue(undefined)

    const result = await streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "dk",
      logger,
      onChunk,
      reasoningEffort: "low",
    })

    expect(openaiInstances[0]?.baseURL).toBe("https://api.deepseek.com")
    expect(openaiCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      model: "deepseek-v4-flash",
      stream: true,
      extra_body: { thinking: { type: "enabled" } },
      reasoning_effort: "low",
    }), expect.anything())
    expect(result.reasoningText).toBe("Let me plan.")
    expect(result.toolCalls).toEqual([{ id: "call_1", name: "addBlock", args: { type: "section" } }])
    expect(result.usage.totalTokens).toBe(30)
    expect(onChunk).toHaveBeenCalledWith({ type: "reasoning", content: "Let me plan." })
    expect(result.textContent).toBe("")
  })

  it("disables DeepSeek thinking when effort is none", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: null },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
    ]))

    await streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "dk",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      reasoningEffort: "none",
    })

    expect(openaiCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      extra_body: { thinking: { type: "disabled" } },
    }), expect.anything())
    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.reasoning_effort).toBeUndefined()
  })

  it("maps max effort to DeepSeek max", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: null },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
    ]))

    await streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "dk",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      reasoningEffort: "max",
    })

    expect(openaiCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      reasoning_effort: "max",
    }), expect.anything())
  })

  it("keeps OpenAI behavior unchanged (no base URL, no thinking params)", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "hi" }, finish_reason: "stop" }], usage: null },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
    ]))

    const result = await streamOpenAI({
      modelName: "gpt-5.4-mini",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "ok",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
    })

    expect(openaiInstances[0]?.baseURL).toBeUndefined()
    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.extra_body).toBeUndefined()
    expect(params.reasoning_effort).toBeUndefined()
    expect(params.temperature).toBe(0.2)
    expect(params.seed).toBe(42)
    expect(result.textContent).toBe("hi")
    expect(result.reasoningText).toBe("")
  })

  it("never forces tool_choice for DeepSeek even when requested", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: null },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
    ]))

    await streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [{ name: "addBlock", description: "x", parameters: { type: "object" } }],
      apiKey: "dk",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      reasoningEffort: "low",
      forceToolChoice: true,
    })

    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.tools).toHaveLength(1)
    expect(params.tool_choice).toBeUndefined()
  })

  it("still forces tool_choice for OpenAI document tasks", async () => {
    openaiCreateMock.mockResolvedValue(streamFrom([
      { choices: [{ delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: null },
      { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
    ]))

    await streamOpenAI({
      provider: "openai",
      modelName: "gpt-5.4-mini",
      systemPrompt: "sys",
      messages: [],
      tools: [{ name: "addBlock", description: "x", parameters: { type: "object" } }],
      apiKey: "ok",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      forceToolChoice: true,
    })

    const params = openaiCreateMock.mock.calls[0][0]
    expect(params.tool_choice).toBe("required")
  })

  it("surfaces a per-call silence timeout as MODEL_TIMEOUT while the turn is healthy", async () => {
    openaiCreateMock.mockRejectedValue(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))

    await expect(streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "dk",
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      reasoningEffort: "low",
    })).rejects.toMatchObject({ name: "MODEL_TIMEOUT", status: 524 })
  })

  it("returns an empty result when the overall signal is aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    openaiCreateMock.mockRejectedValue(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))

    const result = await streamOpenAI({
      provider: "deepseek",
      modelName: "deepseek-v4-flash",
      systemPrompt: "sys",
      messages: [],
      tools: [],
      apiKey: "dk",
      signal: controller.signal,
      logger,
      onChunk: vi.fn().mockResolvedValue(undefined),
      reasoningEffort: "low",
    })

    expect(result.textContent).toBe("")
    expect(result.toolCalls).toEqual([])
    expect(result.usage.totalTokens).toBe(0)
  })
})

describe("generatePlanningText usage reporting", () => {
  it("reports token usage via onUsage", async () => {
    openaiCreateMock.mockResolvedValue({
      choices: [{ message: { content: "1. addBlock" } }],
      usage: { total_tokens: 42 },
    })
    const onUsage = vi.fn()
    const text = await generatePlanningText("openai", "gpt-5.4-nano", "sys", [], "sk", undefined, onUsage)
    expect(text).toBe("1. addBlock")
    expect(onUsage).toHaveBeenCalledWith(42)
  })

  it("reports zero when the provider omits usage", async () => {
    openaiCreateMock.mockResolvedValue({
      choices: [{ message: { content: "plan" } }],
      usage: null,
    })
    const onUsage = vi.fn()
    await generatePlanningText("openai", "gpt-5.4-nano", "sys", [], "sk", undefined, onUsage)
    expect(onUsage).toHaveBeenCalledWith(0)
  })
})

describe("verifyDocumentState usage reporting", () => {
  it("reports token usage via onUsage", async () => {
    openaiCreateMock.mockResolvedValue({
      choices: [{ message: { content: "VERIFY_OK" } }],
      usage: { total_tokens: 77 },
    })
    const onUsage = vi.fn()
    const result = await verifyDocumentState("openai", mockEnv(), "request", "changes", "blocks", "sk", undefined, onUsage)
    expect(result.ok).toBe(true)
    expect(onUsage).toHaveBeenCalledWith(77)
  })
})
