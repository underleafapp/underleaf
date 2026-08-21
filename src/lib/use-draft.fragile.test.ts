import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"
import { useDraft } from "./use-draft"
import { useDraftStore } from "./draft-store"

const mockStorage = {
  save: vi.fn().mockResolvedValue(undefined),
  load: vi.fn().mockResolvedValue(null),
  delete: vi.fn().mockResolvedValue(undefined),
  list: vi.fn().mockResolvedValue([]),
  saveVersionSnapshot: vi.fn().mockResolvedValue(undefined),
  getVersionSnapshots: vi.fn().mockResolvedValue([]),
}

vi.mock("./storage-adapter", () => ({
  getStorage: () => mockStorage,
}))

vi.mock("./desktop-env", () => ({
  isDesktop: () => false,
}))

vi.mock("./draft-storage", () => ({
  getMaxDrafts: () => 5,
  restoreBlocksFromSnapshot: (snapshot: any) => Promise.resolve(snapshot.data?.blocks || []),
  apiHeaders: () => ({ "Content-Type": "application/json", "x-user-id": "test-user" }),
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

describe("useDraft in-flight persistence", () => {
  let queryClient: QueryClient
  let wrapper: ({ children }: { children: ReactNode }) => ReturnType<typeof createElement>

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    wrapper = ({ children }) => createElement(QueryClientProvider, { client: queryClient }, children)
    useDraftStore.getState().resetDraftStore()
    mockStorage.load.mockResolvedValue(null)
    mockStorage.list.mockResolvedValue([])
    mockStorage.save.mockResolvedValue(undefined)
    mockStorage.saveVersionSnapshot.mockResolvedValue(undefined)
  })

  it("keeps a newer edit dirty when an older manual save finishes", async () => {
    const gate = deferred<void>()
    mockStorage.save.mockImplementationOnce(() => gate.promise)

    const { result } = renderHook(() => useDraft(), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    mockStorage.save.mockClear()

    act(() => { result.current.setTitle("revision A") })

    let firstSave!: Promise<void>
    act(() => {
      firstSave = result.current.saveNow()
    })
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))
    expect(mockStorage.save.mock.calls[0][1]).toBe("revision A")

    act(() => { result.current.setTitle("revision B") })
    gate.resolve()
    await act(async () => { await firstSave })

    await act(async () => { await result.current.saveNow() })

    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(mockStorage.save.mock.calls[1][1]).toBe("revision B")
  })
})
