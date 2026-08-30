import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"
import { useDraftMetas } from "./use-draft-metas"

vi.mock("@/editor/document/repository", () => ({
  loadDraftMetas: vi.fn(),
}))

import { loadDraftMetas } from "@/editor/document/repository"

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
      { id: "d1", title: "Draft", updatedAt: 100, nodeCount: 0 },
      { id: "d2", title: "Newer", updatedAt: 200, nodeCount: 1 },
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

  it("requests only trashed metadata for the trash list", async () => {
    mockLoadDraftMetas.mockResolvedValue([])

    const { result } = renderHook(() => useDraftMetas({ trashedOnly: true }), { wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(mockLoadDraftMetas).toHaveBeenCalledWith({ includeTrashed: false, trashedOnly: true })
  })
})
