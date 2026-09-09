import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement, type ReactNode } from "react"

const { mockLoadFolders } = vi.hoisted(() => ({ mockLoadFolders: vi.fn() }))

vi.mock("@/lib/folder-storage", () => ({
  loadFolders: mockLoadFolders,
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
  moveDraftsToFolder: vi.fn(),
}))

import { useAuthStore } from "@/lib/auth-store"
import { useFolders } from "./use-folders"

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client }, children)
}

describe("useFolders", () => {
  beforeEach(() => {
    client.clear()
    mockLoadFolders.mockResolvedValue([])
    useAuthStore.setState({ effectiveUserId: "anonymous-a" })
  })

  it("refetches under a distinct cache key after the effective account changes", async () => {
    const { result } = renderHook(() => useFolders(), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(mockLoadFolders).toHaveBeenCalledTimes(1)

    act(() => useAuthStore.setState({ effectiveUserId: "account-b" }))

    await waitFor(() => expect(mockLoadFolders).toHaveBeenCalledTimes(2))
    expect(client.getQueryData(["folders", "anonymous-a"])).toEqual([])
    expect(client.getQueryData(["folders", "account-b"])).toEqual([])
  })
})
