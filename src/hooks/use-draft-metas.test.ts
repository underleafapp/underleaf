import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"
import { useDraftMetas } from "./use-draft-metas"

vi.mock("@/lib/draft-storage", () => ({
  loadDraftMetas: vi.fn(),
}))

import { loadDraftMetas } from "@/lib/draft-storage"

const mockLoadDraftMetas = vi.mocked(loadDraftMetas)

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)

describe("useDraftMetas", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryClient.clear()
  })

  it("fetches draft metas", async () => {
    const metas = [
      { id: "d1", title: "Draft", updatedAt: 100, blockCount: 0 },
      { id: "d2", title: "Newer", updatedAt: 200, blockCount: 1 },
    ]
    mockLoadDraftMetas.mockResolvedValue(metas)

    const { result } = renderHook(() => useDraftMetas(), { wrapper })

    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(mockLoadDraftMetas).toHaveBeenCalledTimes(1)
    expect(result.current.data).toEqual(metas)
  })

  it("does not fetch when disabled", () => {
    const { result } = renderHook(() => useDraftMetas({ enabled: false }), { wrapper })

    expect(result.current.isSuccess).toBe(false)
    expect(mockLoadDraftMetas).not.toHaveBeenCalled()
  })
})