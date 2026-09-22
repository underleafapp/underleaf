import { describe, expect, it } from "vitest"
import { convertToGeminiMessages, convertToOpenAIMessages, convertToResponsesInput, convertToResponsesTools, getApiKeys, getDefaultModel, resolveAgentModel } from "./model"
import type { Env } from "./types"

describe("V2 agent provider message conversion", () => {
  it("passes hydrated image data to Gemini as inlineData", () => {
    const result = convertToGeminiMessages("system", [{
      role: "user",
      content: [
        { type: "text", text: "Describe this image" },
        { type: "image_data", contentType: "image/png", data: "data:image/png;base64,aGVsbG8=" },
      ],
    }])

    expect(result.contents[0].parts).toEqual([
      { text: "Describe this image" },
      { inlineData: { mimeType: "image/png", data: "aGVsbG8=" } },
    ])
  })

  it("keeps owner-scoped image references in the OpenAI conversion", () => {
    const result = convertToOpenAIMessages("system", [{
      role: "user",
      content: [{ type: "image_ref", url: "/api/uploads/00000000-0000-4000-8000-000000000001" }],
    }])

    expect(result[1].content).toEqual([{
      type: "image_url",
      image_url: { url: "/api/uploads/00000000-0000-4000-8000-000000000001" },
    }])
  })

  it("passes hydrated PDFs to OpenAI as native file content", () => {
    const result = convertToOpenAIMessages("system", [{
      role: "user",
      content: [{ type: "file_data", filename: "report.pdf", data: "data:application/pdf;base64,cGRm", contentType: "application/pdf" }],
    }])
    expect(result[1].content).toEqual([{ type: "file", file: { filename: "report.pdf", file_data: "data:application/pdf;base64,cGRm" } }])
  })

  it("converts multi-turn messages to OpenAI Responses input items", () => {
    const result = convertToResponsesInput([
      { role: "user", content: "Hello" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Let me check" },
          { type: "tool-call", toolCallId: "call_123", toolName: "read_document", input: { id: "doc_1" } },
        ],
      },
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: "call_123", result: { content: "Doc text" } },
        ],
      },
    ])

    expect(result).toEqual([
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Let me check" },
      {
        type: "function_call",
        call_id: "call_123",
        name: "read_document",
        arguments: JSON.stringify({ id: "doc_1" }),
      },
      {
        type: "function_call_output",
        call_id: "call_123",
        output: JSON.stringify({ content: "Doc text" }),
      },
    ])
  })

  it("converts tool definitions to Responses tools format", () => {
    const tools = convertToResponsesTools([
      {
        name: "replace_element",
        description: "Replaces an element in the document",
        parameters: { type: "object", properties: { id: { type: "string" } } },
      },
    ])

    expect(tools).toEqual([
      {
        type: "function",
        name: "replace_element",
        description: "Replaces an element in the document",
        parameters: { type: "object", properties: { id: { type: "string" } } },
      },
    ])
  })
})

describe("agent model routing", () => {
  it("normalizes provider keys and model overrides through shared configuration", () => {
    const env = {
      OPENAI_API_KEYS: " first, second ,, ",
      OPENAI_API_KEY: "fallback",
      GEMINI_API_KEY: " gemini ",
      DEEPSEEK_MODEL_DEFAULT: "deepseek-custom",
    } as Env
    expect(getApiKeys(env, "openai")).toEqual(["first", "second"])
    expect(getApiKeys(env, "gemini")).toEqual(["gemini"])
    expect(getDefaultModel("deepseek", false, env)).toBe("deepseek-custom")
  })

  it("keeps premium chat pinned to Luna", () => {
    expect(resolveAgentModel("auto", "premium", { OPENAI_API_KEY: "key" } as Env)).toMatchObject({
      ok: true,
      provider: "openai",
      modelName: "gpt-5.6-luna",
    })
  })

  it("allows premium chat to choose GPT-5.4 Mini", () => {
    expect(resolveAgentModel("gpt-5.4-mini", "premium", { OPENAI_API_KEY: "key" } as Env)).toMatchObject({
      ok: true,
      provider: "openai",
      modelName: "gpt-5.4-mini",
    })
  })

  it("uses Gemini only when the free OpenAI route is unavailable", () => {
    expect(resolveAgentModel("auto", "free", { GEMINI_API_KEY: "gemini-key" } as Env)).toMatchObject({
      ok: true,
      provider: "gemini",
      modelName: "gemini-3.5-flash-lite",
    })
  })

  it("rejects unsupported preferences before execution", () => {
    expect(resolveAgentModel("deepseek-v4-flash", "free", { OPENAI_API_KEY: "key" } as Env)).toEqual({
      ok: false,
      error: "MODEL_UNAVAILABLE",
    })
  })
})
