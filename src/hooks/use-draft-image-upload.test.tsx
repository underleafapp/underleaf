import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useDraftImageUpload } from "./use-draft-image-upload"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore } from "@/lib/upload-store"
import { defaultPdfOptions } from "@/lib/api"

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

vi.mock("@/lib/draft-storage", () => ({
  saveDraft: vi.fn(),
}))

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

import * as uploadService from "@/lib/upload-service"
import * as draftStorage from "@/lib/draft-storage"
import { toast } from "sonner"

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

const imageBlock = {
  id: "b1",
  type: "image",
  data: { imageUrl: "", contentType: "", preview: "blob:old-preview", file: null },
} as any

beforeEach(() => {
  vi.clearAllMocks()
  useUploadStore.setState({ uploads: {} })
  useDraftStore.setState({
    draftId: "draft_1",
    title: "T",
    blocks: [imageBlock],
    selectedId: null,
    pdfOptions: defaultPdfOptions,
    template: "blank",
    agentSessionId: null,
    variables: [],
    saveStatus: "idle",
  })
})

describe("useDraftImageUpload", () => {
  it("updates the image block and saves the draft on success", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockResolvedValue({
      url: "https://cdn.example.com/x.jpg",
      contentType: "image/jpeg",
      key: "k",
    })
    vi.mocked(draftStorage.saveDraft).mockResolvedValue(undefined as any)

    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const file = new File(["data"], "x.jpg", { type: "image/jpeg" })

    await act(async () => {
      await result.current.mutateAsync({ blockId: "b1", file, draftId: "draft_1" })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    const data = useDraftStore.getState().blocks[0].data as any
    expect(data.imageUrl).toBe("https://cdn.example.com/x.jpg")
    expect(data.contentType).toBe("image/jpeg")
    expect(draftStorage.saveDraft).toHaveBeenCalled()
    // On success the upload entry is removed entirely.
    expect(useUploadStore.getState().uploads["b1"]).toBeUndefined()
  })

  it("revokes the old blob preview before replacing it", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockResolvedValue({
      url: "https://cdn.example.com/x.jpg",
      contentType: "image/jpeg",
      key: "k",
    })
    vi.mocked(draftStorage.saveDraft).mockResolvedValue(undefined as any)
    const revoke = vi.spyOn(URL, "revokeObjectURL")

    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const file = new File(["data"], "x.jpg", { type: "image/jpeg" })
    await act(async () => {
      await result.current.mutateAsync({ blockId: "b1", file, draftId: "draft_1" })
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(revoke).toHaveBeenCalledWith("blob:old-preview")
  })

  it("sets error status and notifies on failure", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockRejectedValue(new Error("network down"))
    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const file = new File(["data"], "x.jpg", { type: "image/jpeg" })

    await act(async () => {
      await result.current.mutateAsync({ blockId: "b1", file, draftId: "draft_1" }).catch(() => {})
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(useUploadStore.getState().uploads["b1"]?.status).toBe("error")
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("network down"))
  })
})
