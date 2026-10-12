import { describe, expect, it, vi } from "vitest"
import type { AuthService } from "../auth/service"
import { AccountService } from "./service"

describe("account overview adapter", () => {
  it("uses only the sanitized account and usage reads and returns useful settings links", async () => {
    const request = vi.fn(async (_profile: string, route: string) => {
      if (route === "/api/auth/me") return {
        user: { id: "user-1", email: "person@example.test", name: "Person", plan: "premium", whitelisted: true },
      }
      if (route === "/api/usage/history") return {
        history: [{ date: "2026-10-11", total: 12, free: 2, user: 10 }],
        today: { totalUsed: 12, totalLimit: 100, totalRemaining: 88, freeUsed: 2, freeLimit: 20, freeRemaining: 18, userUsed: 10, userLimit: 80, userRemaining: 70, period: "week", periodKey: "2026-W41" },
      }
      throw new Error(`Unexpected account route: ${route}`)
    })
    const auth = {
      request,
      profiles: { get: vi.fn(async () => ({ name: "personal", apiUrl: "https://underleaf.example" })) },
    } as unknown as AuthService

    const result = await new AccountService(auth).overview({ profile: "personal" })

    expect(request.mock.calls.map(([, route]) => route).sort()).toEqual(["/api/auth/me", "/api/usage/history"])
    expect(result.user).toEqual({ id: "user-1", email: "person@example.test", name: "Person", plan: "premium" })
    expect(JSON.stringify(result)).not.toContain("whitelisted")
    expect(result.management).toEqual({
      settingsUrl: "https://underleaf.example/settings",
      usageUrl: "https://underleaf.example/settings?section=ai-usage",
      billingUrl: "https://underleaf.example/settings?section=billing",
      agentConnectionsUrl: "https://underleaf.example/settings?section=agents",
    })
  })
})
