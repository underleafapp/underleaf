import { describe, expect, it, vi } from "vitest"
import type { AuthService } from "../auth/service"
import { AiSessionService } from "./sessions"

describe("AI session export", () => {
  it("returns a bounded portable page with sanitized messages and a stable continuation cursor", async () => {
    const credential = {
      scope: "documents:read documents:write ai:execute",
      user: { id: "user-1", email: "person@example.test", name: "Person" },
      grant: { id: "grant-1", name: "CLI" },
    }
    const raw = {
      id: "session-1",
      conversationTitle: "Research notes",
      updatedAt: Date.parse("2026-10-11T12:00:00.000Z"),
      activeTurnStatus: "completed",
      messages: Array.from({ length: 5 }, (_, index) => ({
        id: `message-${index + 1}`,
        turnId: "turn-1",
        sequence: index + 1,
        role: index % 2 === 0 ? "user" as const : "assistant" as const,
        displayKind: "text" as const,
        content: `message ${index + 1}: ${"x".repeat(500)}`,
        createdAt: Date.parse("2026-10-11T11:00:00.000Z") / 1000 + index,
      })),
    }
    const auth = {
      access: vi.fn(async () => undefined),
      credentials: { get: vi.fn(async () => credential) },
      request: vi.fn(async () => raw),
    } as unknown as AuthService
    const service = new AiSessionService(auth)

    const first = await service.exportSession({ profile: "personal", sessionId: "session-1", limit: 5, maxBytes: 1_700 })
    const second = await service.exportSession({ profile: "personal", sessionId: "session-1", cursor: first.pagination.nextCursor, limit: 5, maxBytes: 1_700 })

    expect(first.format).toBe("underleaf-ai-session")
    expect(first.pagination).toMatchObject({ offset: 0, totalMessages: 5, hasMore: true })
    expect(first.messages.length).toBeGreaterThan(0)
    expect(first.messages.length).toBeLessThan(5)
    expect(new TextEncoder().encode(JSON.stringify(first)).byteLength).toBeLessThanOrEqual(1_700)
    expect(second.pagination.offset).toBe(first.messages.length)
    expect(JSON.stringify(first)).not.toContain("resumeToken")
    expect(first.messages[0]).not.toHaveProperty("resumeToken")
    expect(first.session).toEqual({
      sessionId: "session-1",
      title: "Research notes",
      updatedAt: "2026-10-11T12:00:00.000Z",
      status: "completed",
    })
  })
})
