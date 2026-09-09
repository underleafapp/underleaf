import { describe, expect, it } from "vitest"
import { boundProviderMessages, buildDocumentManifest } from "./messages"
import { AgentModelError, normalizeAgentModelError, validateProviderMedia } from "./model"
import { sniffAttachmentContentType, validateAttachmentSignature } from "./media"

describe("bounded agent runtime context", () => {
  it("emits a compact document manifest instead of embedding node payloads", () => {
    const huge = "x".repeat(2_000)
    const manifest = buildDocumentManifest([{ id: "node-1", type: "p", children: [{ text: huge }] }], 10, 40)
    expect(manifest).toContain("node-1 | p")
    expect(manifest.length).toBeLessThan(200)
    expect(manifest).not.toContain(huge)
  })

  it("keeps assistant tool calls with their complete tool-result group", () => {
    const messages = [
      { role: "user", content: "old" },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "call-1", toolName: "readDocument", input: {} }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "call-1", toolName: "readDocument", output: { type: "json", value: {} } }] },
      { role: "user", content: "new" },
    ]
    const bounded = boundProviderMessages(messages, { maxBytes: 160, maxMessages: 10 })
    const assistantIndex = bounded.findIndex((message) => message.role === "assistant")
    if (assistantIndex >= 0) {
      expect(bounded[assistantIndex + 1]?.role).toBe("tool")
    }
  })
})

describe("agent media and provider failures", () => {
  it("rejects unhydrated capability references", () => {
    expect(() => validateProviderMedia("openai", [{
      role: "user",
      content: [{ type: "image_ref", url: "/api/uploads/00000000-0000-4000-8000-000000000001" }],
    }])).toThrowError(AgentModelError)
  })

  it("normalizes signatures and rejects MIME spoofing", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(sniffAttachmentContentType(png)).toBe("image/png")
    expect(validateAttachmentSignature(png, "image/png")).toBe(true)
    expect(validateAttachmentSignature(png, "image/jpeg")).toBe(false)
  })

  it("maps provider SDK status errors to stable outcomes", () => {
    expect(normalizeAgentModelError({ status: 429, message: "quota exceeded" }).code).toBe("MODEL_RATE_LIMITED")
    expect(normalizeAgentModelError({ status: 503, message: "overloaded" }).code).toBe("MODEL_UNAVAILABLE")
    expect(normalizeAgentModelError({ name: "AbortError", message: "aborted" }).code).toBe("AGENT_ABORTED")
  })
})

it("retains the initiating request and latest steering when tool output fills the context budget", () => {
  const messages = [
    { role: "user", turnId: "old", content: "Old task" },
    { role: "user", turnId: "current", content: "Keep all customer data unchanged" },
    { role: "user", turnId: "current", content: "Use blue headings" },
    { role: "assistant", turnId: "current", content: [{ type: "tool-call", toolCallId: "read", toolName: "readDocument", input: {} }] },
    { role: "tool", turnId: "current", content: [{ type: "tool-result", toolCallId: "read", output: "x".repeat(500) }] },
  ]
  const bounded = boundProviderMessages(messages, { maxBytes: 100, maxMessages: 2 })
  expect(bounded.map((message) => message.content)).toContain("Keep all customer data unchanged")
  expect(bounded.map((message) => message.content)).toContain("Use blue headings")
  expect(bounded.slice(-2).map((message) => message.role)).toEqual(["assistant", "tool"])
  expect(bounded).not.toContain(messages[0])
})
