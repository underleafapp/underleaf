import { describe, it, expect } from "vitest"
import {
  ensureGeminiThoughtSignatures,
  stripProviderMetadata,
  repairToolCallPairing,
  sanitizeMessagesForLLM,
} from "./agent"

type TCMessage = {
  role: string
  content: any[]
}

function assistantWithToolCalls(parts: any[]): TCMessage {
  return { role: "assistant", content: parts }
}

function userMessage(text: string): { role: "user"; content: string } {
  return { role: "user", content: text }
}

describe("ensureGeminiThoughtSignatures", () => {
  it("strips fake 'skip_thought_signature_validator' from tool-call parts", () => {
    const msgs = [
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
          providerOptions: {
            google: { thoughtSignature: "skip_thought_signature_validator" },
          },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerOptions?.google?.thoughtSignature).toBeUndefined()
  })

  it("preserves valid thought signatures (real Gemini crypto sigs)", () => {
    const msgs = [
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
          providerOptions: {
            google: { thoughtSignature: "abc123realSig==" },
          },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerOptions?.google?.thoughtSignature).toBe("abc123realSig==")
  })

  it("preserves tool-call parts without any providerOptions", () => {
    const msgs = [
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerOptions).toBeUndefined()
  })

  it("leaves non-tool-call parts unchanged", () => {
    const msgs = [
      assistantWithToolCalls([
        { type: "text", text: "Hello, I'll help with that." },
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
          providerOptions: {
            google: { thoughtSignature: "skip_thought_signature_validator" },
          },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    expect((result[0] as TCMessage).content[0].type).toBe("text")
    expect((result[0] as TCMessage).content[0].text).toBe("Hello, I'll help with that.")
    const toolPart = (result[0] as TCMessage).content[1]
    expect(toolPart.providerOptions?.google?.thoughtSignature).toBeUndefined()
  })

  it("leaves non-assistant messages unchanged", () => {
    const msgs: any[] = [
      { role: "user", content: "Create a lab report" },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "call_1", toolName: "setBlocks", output: { type: "json", value: {} } }] },
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    expect(result).toEqual(msgs)
  })

  it("strips stale providerMetadata from tool-call parts", () => {
    const msgs = [
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
          providerMetadata: {
            google: { thoughtSignature: "skip_thought_signature_validator" },
          },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerMetadata?.google?.thoughtSignature).toBeUndefined()
  })

  it("handles functionCall type (legacy format)", () => {
    const msgs = [
      assistantWithToolCalls([
        {
          type: "functionCall",
          toolCallId: "call_1",
          name: "setBlocks",
          args: { blocks: [] },
          providerOptions: {
            google: { thoughtSignature: "skip_thought_signature_validator" },
          },
        },
      ]),
    ]
    const result = ensureGeminiThoughtSignatures(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerOptions?.google?.thoughtSignature).toBeUndefined()
  })
})

describe("stripProviderMetadata", () => {
  it("removes providerOptions and providerMetadata from all parts", () => {
    const msgs: any[] = [
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
          providerOptions: { google: { thoughtSignature: "skip_thought_signature_validator" } },
          providerMetadata: { google: { thoughtSignature: "skip_thought_signature_validator" } },
        },
      ]),
    ]
    const result = stripProviderMetadata(msgs)
    const part = (result[0] as TCMessage).content[0]
    expect(part.providerOptions).toBeUndefined()
    expect(part.providerMetadata).toBeUndefined()
  })

  it("does not modify parts without providerOptions/metadata", () => {
    const msgs: any[] = [
      assistantWithToolCalls([
        { type: "text", text: "Hello" },
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
        },
      ]),
    ]
    const result = stripProviderMetadata(msgs)
    expect(result).toEqual(msgs)
  })

  it("handles empty messages array", () => {
    expect(stripProviderMetadata([])).toEqual([])
  })
})

describe("repairToolCallPairing", () => {
  it("injects dummy tool-result for orphaned assistant tool-call", () => {
    const msgs = [
      userMessage("Create a document"),
      assistantWithToolCalls([
        { type: "text", text: "Sure, I'll create it." },
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
        },
      ]),
    ]
    const result = repairToolCallPairing(msgs)
    expect(result.length).toBe(3) // user, assistant, dummy tool
    const toolMsg = result[2]
    expect(toolMsg.role).toBe("tool")
    expect(toolMsg.content[0].type).toBe("tool-result")
    expect(toolMsg.content[0].toolCallId).toBe("call_1")
    expect(toolMsg.content[0].toolName).toBe("setBlocks")
    expect(toolMsg.content[0].output).toEqual({
      type: "json",
      value: { status: "trimmed", note: "[Tool execution completed or trimmed from context]" },
    })
  })

  it("filters orphaned tool-result messages", () => {
    const msgs = [
      userMessage("Create a document"),
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
        },
      ]),
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call_orphan",
            toolName: "unknown",
            output: { type: "json", value: null },
          },
        ],
      },
    ]
    const result = repairToolCallPairing(msgs)
    expect(result.length).toBe(3) // user, assistant, dummy for call_1
    const assistantResult = result[1]
    expect(assistantResult.role).toBe("assistant")
  })

  it("preserves valid tool-call/tool-result pairs", () => {
    const msgs = [
      userMessage("Create a document"),
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [] },
        },
      ]),
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call_1",
            toolName: "setBlocks",
            output: { type: "json", value: { blocksCount: 3, status: "updated" } },
          },
        ],
      },
    ]
    const result = repairToolCallPairing(msgs)
    expect(result.length).toBe(3) // no dummies injected
    expect(result[2].role).toBe("tool")
    expect(result[2].content[0].toolCallId).toBe("call_1")
  })

  it("handles functionCall/functonResponse format", () => {
    const msgs = [
      userMessage("Create a document"),
      assistantWithToolCalls([
        {
          type: "functionCall",
          call_id: "call_2",
          name: "addBlock",
          args: { type: "section" },
        },
      ]),
    ]
    const result = repairToolCallPairing(msgs)
    expect(result.length).toBe(3) // user, assistant, dummy
    const toolMsg = result[2]
    expect(toolMsg.role).toBe("tool")
    expect(toolMsg.content[0].toolCallId).toBe("call_2")
    expect(toolMsg.content[0].toolName).toBe("addBlock")
  })

  it("uses toolName from part when available", () => {
    const msgs = [
      userMessage("Add a section"),
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_3",
          toolName: "addBlock",
          input: { type: "section" },
        },
        {
          type: "tool-call",
          toolCallId: "call_4",
          toolName: "updateBlock",
          input: { blockId: "abc", data: {} },
        },
      ]),
    ]
    const result = repairToolCallPairing(msgs)
    expect(result.length).toBe(4) // user, assistant, dummy for call_3, dummy for call_4
    expect(result[2].content[0].toolName).toBe("addBlock")
    expect(result[3].content[0].toolName).toBe("updateBlock")
  })

  it("returns messages unchanged if array is empty", () => {
    expect(repairToolCallPairing([])).toEqual([])
  })
})

describe("sanitizeMessagesForLLM", () => {
  it("flattens user messages with image/file parts to text-only", () => {
    const msgs = [
      {
        role: "user",
        content: [
          { type: "text", text: "Analyze this image" },
          { type: "image", data: "base64..." },
        ],
      },
    ]
    const result = sanitizeMessagesForLLM(msgs)
    expect(result[0]).toEqual({ role: "user", content: "Analyze this image\n[attachment]" })
  })

  it("removes data:image/ base64 from string content", () => {
    const msgs = [
      {
        role: "user",
        content: "Look at this: data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
      },
    ]
    const result = sanitizeMessagesForLLM(msgs)
    expect(result[0].content).not.toContain("data:image/")
    expect(result[0].content).toContain("[image base64 hidden]")
  })

  it("strips reasoning parts from assistant messages", () => {
    const msgs = [
      assistantWithToolCalls([
        { type: "reasoning", text: "I should create a cover page first..." },
        { type: "text", text: "I'll create the document." },
      ]),
    ]
    const result = sanitizeMessagesForLLM(msgs)
    expect((result[0] as TCMessage).content.length).toBe(1)
    expect((result[0] as TCMessage).content[0].type).toBe("text")
  })

  it("compacts setBlocks blocks in past turns", () => {
    const msgs = [
      userMessage("Create a lab report"),
      assistantWithToolCalls([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "setBlocks",
          input: { blocks: [{ id: "1", type: "cover" }, { id: "2", type: "section" }] },
        },
      ]),
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: "call_1", toolName: "setBlocks", output: { type: "json", value: { blocksCount: 2, status: "updated" } } },
        ],
      },
      userMessage("Now add a section"),
      assistantWithToolCalls([
        { type: "text", text: "Done!" },
      ]),
    ]
    const result = sanitizeMessagesForLLM(msgs)
    const firstToolCall = (result[1] as TCMessage).content[0]
    expect(firstToolCall.input).toEqual({ blocksCount: 2, note: "blocks array omitted in past history to conserve tokens" })
  })
})
