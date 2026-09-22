import { describe, expect, it } from "vitest"
import {
  classifyTask,
  extractTextFromContent,
  generateAccomplishmentSummary,
  generateConversationTitle,
} from "./message-insights"

describe("agent message insights", () => {
  it("extracts only canonical text parts", () => {
    expect(extractTextFromContent([
      { type: "text", text: "Hello " },
      { type: "image_ref", url: "/image.png" },
      { type: "text", text: "world" },
    ])).toBe("Hello world")
    expect(extractTextFromContent({ text: "not a message" })).toBe("")
  })

  it("uses the first nonempty line for a bounded conversation title", () => {
    expect(generateConversationTitle("\n   A   useful   title  \nignored")).toBe("A useful title")
    expect(generateConversationTitle(" ")).toBe("Untitled Chat")
    expect(generateConversationTitle("x".repeat(100))).toHaveLength(80)
  })

  it("summarizes unique edit actions in encounter order", () => {
    expect(generateAccomplishmentSummary({
      messages: [{
        role: "assistant",
        content: [
          { type: "tool-call", toolName: "insertNodes" },
          { type: "tool-call", toolName: "insertNodes" },
          { type: "tool-call", toolName: "setTitle" },
          { type: "tool-call", toolName: "setPublishing" },
        ],
      }],
    })).toBe("Inserted document nodes, set document title & 1 more")
  })

  it("falls back from edit actions to the latest user request and document title", () => {
    expect(generateAccomplishmentSummary({
      title: "Document",
      messages: [{ role: "user", content: "Write an abstract" }],
    })).toBe("Write an abstract")
    expect(generateAccomplishmentSummary({ title: "Document" })).toBe("Document")
  })

  it("recognizes answers only when the preceding assistant turn asked the user", () => {
    const asked = [{
      role: "assistant" as const,
      content: [{ type: "tool-call", toolName: "askUser" }],
    }]
    expect(classifyTask("yes", 0, asked)).toBe("approval")
    expect(classifyTask("yes")).toBe("complex")
  })

  it("separates general questions from document actions", () => {
    expect(classifyTask("How does font selection work?")).toBe("simple")
    expect(classifyTask("How does this work?")).toBe("simple")
    expect(classifyTask("Add a methods section")).toBe("complex")
    expect(classifyTask("Why did you stop editing?")).toBe("complex")
    expect(classifyTask("See attachment")).toBe("complex")
  })

  it("routes terse follow-ups into document work after prior edits", () => {
    const edited = [{
      role: "assistant" as const,
      content: [{ type: "tool-call", toolName: "replaceNode" }],
    }]
    expect(classifyTask("shorter", 1, edited)).toBe("complex")
    expect(classifyTask("shorter")).toBe("simple")
  })
})
