import { describe, expect, it } from "vitest"
import { convertToGeminiMessages, convertToOpenAIMessages } from "./model"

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
})
