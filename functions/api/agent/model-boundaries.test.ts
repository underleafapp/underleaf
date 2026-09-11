import { describe, expect, it, vi } from "vitest"
import { getModelCapabilities } from "./capability-registry"
import { ModelCandidatePolicy } from "./candidate-policy"
import { AgentModelError } from "./model-errors"
import { OpenAIToolCallAssembler } from "./providers/openai-stream"
import type { Env } from "./types"

describe("model capability registry", () => {
  it("resolves transport and capabilities from provider/model entries", () => {
    expect(getModelCapabilities("openai", "gpt-5.6-luna")).toMatchObject({
      reasoning: true,
      pdf: true,
      toolCalling: true,
      transport: "responses",
    })
    expect(getModelCapabilities("deepseek", "deepseek-v4-flash")).toMatchObject({ reasoning: true, transport: "chat", pdf: false })
    expect(getModelCapabilities("gemini", "gemini-3.5-flash-lite")).toMatchObject({ reasoning: false, transport: "gemini", pdf: true })
  })
})

describe("model candidate policy", () => {
  it("orders the free fallback without coupling to stream transports", () => {
    const policy = new ModelCandidatePolicy()
    const candidates = policy.resolve("auto", "free", {
      OPENAI_API_KEYS: "openai-1, openai-2",
      GEMINI_API_KEY: "gemini-1",
    } as Env)
    expect(candidates.map(({ provider, modelName, apiKeys }) => ({ provider, modelName, apiKeys }))).toEqual([
      { provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["openai-1", "openai-2"] },
      { provider: "gemini", modelName: "gemini-3.5-flash-lite", apiKeys: ["gemini-1"] },
    ])
  })

  it("only retries transient model outcomes", () => {
    const policy = new ModelCandidatePolicy()
    expect(policy.isRetryEligible({ status: 503, message: "overloaded" })).toBe(true)
    expect(policy.isRetryEligible({ status: 400, message: "invalid request" })).toBe(false)
    expect(policy.isRetryEligible(new AgentModelError("AGENT_ABORTED"))).toBe(true)
  })
})

describe("shared OpenAI tool-call assembler", () => {
  it("assembles Responses and Chat fragments into the same canonical call", () => {
    const responses = new OpenAIToolCallAssembler()
    responses.addResponsesItem(0, { call_id: "responses-1", name: "read_document" })
    responses.appendResponsesArguments(0, "responses-1", '{"id":')
    responses.appendResponsesArguments(0, "responses-1", '"doc-1"}')

    const chat = new OpenAIToolCallAssembler()
    chat.addChatDelta(0, { id: "chat-1", function: { name: "read_document", arguments: '{"id":' } })
    chat.addChatDelta(0, { function: { arguments: '"doc-1"}' } })

    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    expect(responses.parse(logger)).toEqual([{ id: "responses-1", name: "read_document", args: { id: "doc-1" } }])
    expect(chat.parse(logger)).toEqual([{ id: "chat-1", name: "read_document", args: { id: "doc-1" } }])
  })

  it("rejects incomplete calls consistently", () => {
    const assembler = new OpenAIToolCallAssembler()
    assembler.addChatDelta(0, { id: "call-1", function: { name: "compile" } })
    expect(() => assembler.parse({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })).toThrow("incomplete tool call")
  })
})
