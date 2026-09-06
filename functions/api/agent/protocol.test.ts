import { describe, expect, it } from "vitest"
import {
  AGENT_PROTOCOL_VERSION,
  agentEventSchema,
  agentRequestSchema,
  createAgentEvent,
  hashAgentRequest,
  normalizeAgentMessages,
} from "../../../src/types/agent-protocol"

describe("agent protocol v2", () => {
  it("validates a terminal event and rejects missing protocol identity", () => {
    const event = createAgentEvent("session-1", "turn-1", 3, "turn_finished", {
      outcome: "completed",
      message: "Finished editing.",
    })
    expect(agentEventSchema.parse(event)).toEqual({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      sessionId: "session-1",
      turnId: "turn-1",
      eventId: 3,
      type: "turn_finished",
      outcome: "completed",
      message: "Finished editing.",
    })
    expect(agentEventSchema.safeParse({ ...event, turnId: "" }).success).toBe(false)
  })

  it("preserves the complete v2 request payload", () => {
    const parsed = agentRequestSchema.parse({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "user_message",
      turnId: "turn-1",
      draftId: "draft-1",
      message: "Update the title",
      content: [{ id: "node-1", type: "p", children: [{ text: "Hello" }] }],
      title: "Document",
      publishing: { pageNumbers: true },
      variables: [{ key: "name", value: "Ada" }],
      modelPreference: "auto",
      reasoningEffort: "high",
      attachments: [],
    })
    expect(parsed.content).toHaveLength(1)
    expect(parsed.publishing).toEqual({ pageNumbers: true })
    expect(parsed.variables).toEqual([{ key: "name", value: "Ada" }])
    expect(parsed.reasoningEffort).toBe("high")
  })

  it("normalizes legacy messages to deterministic stable IDs", () => {
    const legacy = [{ role: "user", content: "Hello" }, { role: "assistant", content: [{ type: "text", text: "Hi" }] }]
    const first = normalizeAgentMessages(legacy)
    const second = normalizeAgentMessages(legacy)
    expect(first).toEqual(second)
    expect(first.map((message) => message.id)).toEqual([
      expect.stringMatching(/^legacy-message-0-[0-9a-f]{8}$/),
      expect.stringMatching(/^legacy-message-1-[0-9a-f]{8}$/),
    ])
    expect(new Set(first.map((message) => message.id)).size).toBe(2)
  })

  it("never exposes persisted provider reasoning during hydration or recovery", () => {
    const [message] = normalizeAgentMessages([{ role: "assistant", content: [{ type: "reasoning", text: "private reasoning" }, { type: "text", text: "Visible answer" }] }])
    expect(message.content).toEqual([{ type: "text", text: "Visible answer" }])
  })

  it("hashes equivalent objects canonically", async () => {
    await expect(hashAgentRequest({ b: 2, a: 1 })).resolves.toBe(await hashAgentRequest({ a: 1, b: 2 }))
    await expect(hashAgentRequest({ a: 1 })).resolves.not.toBe(await hashAgentRequest({ a: 2 }))
  })
})
