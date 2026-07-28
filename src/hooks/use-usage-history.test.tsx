import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { useUsageHistory } from "./use-usage-history"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe("useUsageHistory", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      json: () => Promise.resolve({ history: [{ date: "2024-01-01", total: 5, free: 3, user: 2 }], today: { totalUsed: 5, totalLimit: 100, totalRemaining: 95, freeUsed: 3, freeLimit: 50, freeRemaining: 47, userUsed: 2, userLimit: 50, userRemaining: 48 } }),
      ok: true,
    } as any)
  })

  it("fetches usage history", async () => {
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.data).toBeDefined(), { timeout: 5000 })
    expect(result.current.isSuccess).toBe(true)
  })

  it("handles fetch error gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 500,
    } as any)
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})
