import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useSubscription, SubscriptionError } from "./use-subscription"
import { useAuthStore } from "@/lib/auth-store"

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

beforeEach(() => {
  vi.restoreAllMocks()
  useAuthStore.getState().setUser({ id: "user-1", email: "user@example.com", name: null, avatar_url: null, plan: "free" })
})

describe("useSubscription", () => {
  it("returns subscription data on successful fetch", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ subscription: { id: "sub-1", status: "active", plan: "premium" } }),
    })

    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.subscription?.id).toBe("sub-1")
    expect(result.current.data?.subscription?.status).toBe("active")
    expect(globalThis.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/payments/subscription"),
      expect.objectContaining({ credentials: "include" })
    )
  })

  it("returns null subscription on 404", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    })

    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.subscription).toBeNull()
  })

  it("throws SubscriptionError on 401", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
    })

    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBeInstanceOf(SubscriptionError)
    if (result.current.error instanceof SubscriptionError) {
      expect(result.current.error.status).toBe(401)
    }
  })

  it("throws SubscriptionError on 500", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    })

    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toBeInstanceOf(SubscriptionError)
    if (result.current.error instanceof SubscriptionError) {
      expect(result.current.error.status).toBe(500)
    }
  })

  it("throws on network error", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Network error"))

    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})
