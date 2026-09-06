import { describe, expect, it, vi } from "vitest"
import { runAgentLoop } from "./run-agent"

vi.mock("./model", () => ({
  AgentModelError: class AgentModelError extends Error {},
  createAgentAbortError: vi.fn(() => new Error("AGENT_ABORTED")),
  normalizeAgentModelError: vi.fn((error: unknown) => error),
  resolveAgentModel: vi.fn(() => ({ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] })),
  resolveAgentModelCandidates: vi.fn(() => [{ ok: true, provider: "openai", modelName: "gpt-5.4-mini", apiKeys: ["key"] }]),
  streamGemini: vi.fn(),
  streamOpenAI: vi.fn(async () => ({ textContent: "A response", reasoningText: "", toolCalls: [], usage: { totalTokens: 1 }, finishReason: "stop" })),
  validateProviderMedia: vi.fn(),
}))
vi.mock("./media", () => ({ hydrateImageReferences: vi.fn(async (_db: unknown, _bucket: unknown, _user: unknown, messages: unknown[]) => messages) }))
vi.mock("./session", () => ({
  pruneSessions: vi.fn(),
  releaseContinuationClaim: vi.fn(),
  saveSession: vi.fn(async () => false),
}))
vi.mock("./turns", () => ({
  finishAgentTurn: vi.fn(async () => true),
  isAgentTurnCancellationRequested: vi.fn(async () => false),
  mirrorAgentTurnOnSession: vi.fn(async () => true),
  renewAgentTurnLease: vi.fn(async () => true),
  setAgentTurnWaiting: vi.fn(async () => true),
}))

describe("run-agent persistence terminal", () => {
  it("emits a terminal persistence failure and never reports completion after save failure", async () => {
    const events: unknown[] = []
    const session = {
      id: "session-1",
      messages: [{ id: "user-1", role: "user" as const, content: "Make an edit" }],
      content: [],
      title: "Document",
      publishing: {},
      variables: [],
      status: "active" as const,
      updatedAt: Date.now(),
    }
    await runAgentLoop({
      env: { DB: {}, AGENT_SESSIONS: {} } as any,
      session,
      userId: "user-1",
      send: async (event) => { events.push(event) },
      writer: {} as WritableStreamDefaultWriter,
      userPlan: "free",
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), setUserId: vi.fn() } as any,
      modelPreference: "auto",
      closeWriter: vi.fn(async () => {}),
    })

    expect(events).toContainEqual(expect.objectContaining({ type: "error", code: "TURN_PERSISTENCE_UNAVAILABLE" }))
    expect(events.some((event) => (event as { type?: string }).type === "complete")).toBe(false)
    expect(events.some((event) => (event as { type?: string }).type === "model_info")).toBe(false)
  })
})
