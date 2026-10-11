import { describe, expect, it, vi } from "vitest"
import {
  buildAgentSystemPrompt,
  createAssistantProviderMessage,
  createCompletionReminder,
  createRejectedToolMessage,
  createUserProviderMessage,
} from "./worker-messages"

vi.stubGlobal("crypto", { randomUUID: () => "message-id" })

const image = { url: "/api/uploads/image", contentType: "image/png", filename: "figure.png" }
const pdf = { url: "/api/uploads/file", contentType: "application/pdf", filename: "paper.pdf" }

describe("agent worker messages", () => {
  it("keeps a plain prompt as provider-native string content", () => {
    expect(createUserProviderMessage("turn-1", "Revise this")).toMatchObject({
      id: "message-id",
      turnId: "turn-1",
      role: "user",
      content: "Revise this",
    })
  })

  it("adds a readable attachment manifest and typed reference parts", () => {
    const message = createUserProviderMessage("turn-1", "Review", [image, pdf])
    expect(message.content).toEqual([
      { type: "text", text: expect.stringContaining('Attachment 1: "figure.png"') },
      { type: "image_ref", url: image.url, contentType: image.contentType, filename: image.filename },
      { type: "file_ref", url: pdf.url, contentType: pdf.contentType, filename: pdf.filename },
    ])
  })

  it("builds one system prompt from document state and attachment context", () => {
    const prompt = buildAgentSystemPrompt({
      content: [{ id: "n-1", type: "p", children: [{ text: "Hello" }] }],
      title: "Report",
      publishing: { pageNumbers: true },
      variables: [{ key: "company", value: "Acme" }],
    }, [image])
    expect(prompt).toContain("CURRENT DOCUMENT MANIFEST")
    expect(prompt).toContain("n-1 | p")
    expect(prompt).toContain("TITLE: Report")
    expect(prompt).toContain('"figure.png" (image/png)')
    expect(prompt).toContain("BUILT-IN SKILL CATALOG")
    expect(prompt).toContain("academic-report@1.0.0")
    expect(prompt).toContain("readSkill")
    expect(prompt).not.toContain("Never fabricate sources")
    expect(prompt.length).toBeLessThan(10_000)
  })

  it("serializes reasoning, text, and tool calls in provider order", () => {
    expect(createAssistantProviderMessage("turn-1", {
      reasoningText: "Reason",
      textContent: "Answer",
      toolCalls: [{ id: "call-1", name: "readDocument", args: { limit: 1 } }],
      usage: { totalTokens: 10 },
    }).content).toEqual([
      { type: "reasoning", text: "Reason" },
      { type: "text", text: "Answer" },
      { type: "tool-call", toolCallId: "call-1", toolName: "readDocument", input: { limit: 1 } },
    ])
  })

  it("creates a result for every rejected call", () => {
    const message = createRejectedToolMessage("turn-1", [
      { id: "one", name: "readDocument", args: {} },
      { id: "two", name: "complete", args: {} },
    ], "invalid batch")
    expect(message.content).toHaveLength(2)
    expect(message.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ toolCallId: "one", output: { type: "json", value: { ok: false, error: "invalid batch" } } }),
      expect.objectContaining({ toolCallId: "two", output: { type: "json", value: { ok: false, error: "invalid batch" } } }),
    ]))
  })

  it("uses a canonical completion reminder", () => {
    expect(createCompletionReminder("turn-1")).toMatchObject({
      role: "user",
      content: expect.stringContaining("call the complete tool"),
    })
  })
})
