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
} from "./model"
import type { Env } from "./types"

beforeEach(() => {
  vi.restoreAllMocks()
})

const mockEnv = (overrides: Partial<Env> = {}): Env => ({
  AGENT_SESSIONS: {} as any,
  DB: {} as any,
  ...overrides,
})

describe("selectProvider", () => {
  it("returns OpenAI when preference is auto and user has OpenAI key", () => {
    const result = selectProvider("auto", true, false, false, false, "free")
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBeUndefined()
  })

  it("returns OpenAI when auto and server has OpenAI key (non-anonymous)", () => {
    const result = selectProvider("auto", false, true, false, false, "free")
    expect(result.provider).toBe("openai")
  })

  it("returns Gemini when auto and only server has Gemini key", () => {
    const result = selectProvider("auto", false, false, false, true, "free")
    expect(result.provider).toBe("gemini")
  })

  it("returns Gemini when auto and user has Gemini key but no OpenAI", () => {
    const result = selectProvider("auto", false, false, true, false, "free")
    expect(result.provider).toBe("gemini")
  })

  it("falls back to OpenAI when no keys available (auto)", () => {
    const result = selectProvider("auto", false, false, false, false, "free")
    expect(result.provider).toBe("openai")
  })

  it("anonymous skips server OpenAI keys, uses Gemini when available", () => {
    const result = selectProvider("auto", false, true, false, true, "anonymous")
    expect(result.provider).toBe("gemini")
  })

  it("anonymous with only server Gemini keys returns Gemini", () => {
    const result = selectProvider("auto", false, false, false, true, "anonymous")
    expect(result.provider).toBe("gemini")
  })

  it("returns specific OpenAI model by name", () => {
    const result = selectProvider("gpt-5.4-mini", false, false, false, false, "free")
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBe("gpt-5.4-mini")
  })

  it("returns specific Gemini model by name", () => {
    const result = selectProvider("gemini-3.6-flash", false, false, false, false, "free")
    expect(result.provider).toBe("gemini")
    expect(result.modelName).toBe("gemini-3.6-flash")
  })

  it("defaults to OpenAI for unknown model preference", () => {
    const result = selectProvider("unknown-model", false, false, false, false, "free")
    expect(result.provider).toBe("openai")
    expect(result.modelName).toBeUndefined()
  })

  it("prefers user OpenAI key over server OpenAI key", () => {
    const result = selectProvider("auto", true, true, false, false, "free")
    expect(result.provider).toBe("openai")
  })
})

describe("getApiKeys", () => {
  it("returns user OpenAI key when provided", () => {
    const keys = getApiKeys(mockEnv(), { openAiApiKey: "user-key" }, "openai")
    expect(keys).toEqual(["user-key"])
  })

  it("returns server OpenAI keys from comma-separated env var", () => {
    const env = mockEnv({ OPENAI_API_KEYS: "key1,key2,key3" })
    const keys = getApiKeys(env, undefined, "openai")
    expect(keys).toEqual(["key1", "key2", "key3"])
  })

  it("returns single server OpenAI key", () => {
    const env = mockEnv({ OPENAI_API_KEY: "single-key" })
    const keys = getApiKeys(env, undefined, "openai")
    expect(keys).toEqual(["single-key"])
  })

  it("prefers OPENAI_API_KEYS over OPENAI_API_KEY", () => {
    const env = mockEnv({ OPENAI_API_KEYS: "k1,k2", OPENAI_API_KEY: "fallback" })
    const keys = getApiKeys(env, undefined, "openai")
    expect(keys).toEqual(["k1", "k2"])
  })

  it("returns empty array when no OpenAI keys available", () => {
    const keys = getApiKeys(mockEnv(), undefined, "openai")
    expect(keys).toEqual([])
  })

  it("returns user Gemini key when provided", () => {
    const keys = getApiKeys(mockEnv(), { geminiApiKey: "user-gemini" }, "gemini")
    expect(keys).toEqual(["user-gemini"])
  })

  it("returns server Gemini keys from comma-separated env var", () => {
    const env = mockEnv({ GEMINI_API_KEYS: "gk1,gk2" })
    const keys = getApiKeys(env, undefined, "gemini")
    expect(keys).toEqual(["gk1", "gk2"])
  })

  it("returns single server Gemini key", () => {
    const env = mockEnv({ GEMINI_API_KEY: "single-gemini" })
    const keys = getApiKeys(env, undefined, "gemini")
    expect(keys).toEqual(["single-gemini"])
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
