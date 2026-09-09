import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { useUsageHistory } from "./use-usage-history"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useAuthStore } from "@/lib/auth-store"

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

const fullHistory = {
  history: [{ date: "2024-01-01", total: 5, free: 3, user: 2 }],
  today: {
    totalUsed: 5,
    totalLimit: 100,
    totalRemaining: 95,
    freeUsed: 3,
    freeLimit: 50,
    freeRemaining: 47,
    userUsed: 2,
    userLimit: 50,
    userRemaining: 48,
  },
}

describe("useUsageHistory", () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    useAuthStore.getState().setUser({ id: "user-1", email: "user@example.com", name: null, avatar_url: null, plan: "free" })
    fetchMock = vi.fn()
    fetchMock.mockResolvedValue({
      json: () => Promise.resolve(fullHistory),
      ok: true,
    })
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    useAuthStore.getState().setUser(null)
    vi.unstubAllGlobals()
    delete (window as any).underleafDesktop
  })

  it("fetches usage history", async () => {
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.data).toBeDefined(), { timeout: 5000 })
    expect(result.current.isSuccess).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(`${window.location.origin}/api/usage/history`, {
      credentials: "same-origin",
    })
    expect(result.current.data?.history[0].date).toBe("2024-01-01")
    expect(result.current.data?.today.totalLimit).toBe(100)
  })

  it("handles fetch error gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 500,
    } as any)
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ name: "UsageError", status: 500 })
  })

  it("maps a 401 to an authentication error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 401 } as any)
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ name: "UsageError", status: 401, message: "Authentication required" })
  })

  it("maps a 429 to a rate-limit error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 429 } as any)
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ name: "UsageError", status: 429, message: "Rate limited" })
  })

  it("rejects responses without the expected shape", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ history: "nope" }),
    } as any)
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ name: "UsageError", message: "Invalid response format" })
  })

  it("reports network failures", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"))
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as Error).message).toBe("offline")
  })

  it("uses the remote API and includes cookies in desktop mode", async () => {
    ;(window as any).underleafDesktop = {}
    const { result } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetchMock).toHaveBeenCalledWith("https://underleaf.xyz/api/usage/history", {
      credentials: "include",
    })
  })

  it("uses a separate cache entry when the signed-in account changes", async () => {
    const { rerender } = renderHook(() => useUsageHistory(), { wrapper: createWrapper() })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    useAuthStore.getState().setUser({ id: "user-2", email: "other@example.com", name: null, avatar_url: null, plan: "free" })
    rerender()

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })
})
