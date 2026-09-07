import { describe, expect, it } from "vitest"
import { convertToGeminiMessages, convertToOpenAIMessages, resolveAgentModel } from "./model"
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
})

describe("agent model routing", () => {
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
