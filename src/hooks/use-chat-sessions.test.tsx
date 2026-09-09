import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}))

import { useChatSessions } from "./use-chat-sessions"

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client }, children)
}

describe("useChatSessions", () => {
  beforeEach(() => {
    client.clear()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete (window as any).underleafDesktop
  })

  it("includes desktop session cookies when listing remote sessions", async () => {
    ;(window as any).underleafDesktop = {}
    const { result } = renderHook(() => useChatSessions("draft-1"), { wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://underleaf.xyz/api/sessions?draftId=draft-1&limit=500",
      { credentials: "include" },
    )
  })
})
