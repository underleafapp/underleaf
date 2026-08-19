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
  loadDraft: vi.fn(),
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
    expect(draftStorage.saveDraft).toHaveBeenCalledWith(
      "draft_1",
      "T",
      defaultPdfOptions,
      expect.any(Array),
      null,
      "blank",
      undefined,
      undefined,
      [],
    )
    // On success the upload entry is removed entirely.
    expect(useUploadStore.getState().uploads["b1"]).toBeUndefined()
  })

  it("persists a completed upload to its originating draft after switching drafts", async () => {
    let finishUpload!: (value: { url: string; contentType: string; key: string }) => void
    vi.mocked(uploadService.uploadWithRetry).mockImplementation(() => new Promise((resolve) => {
      finishUpload = resolve
    }))
    vi.mocked(draftStorage.loadDraft).mockResolvedValue({
      id: "draft_1",
      title: "Origin",
      blocks: [imageBlock],
      selectedId: null,
      pdfOptions: defaultPdfOptions,
      template: "blank",
      agentSessionId: undefined,
      variables: [{ key: "name", value: "Origin value" }],
      updatedAt: 1,
    })
    vi.mocked(draftStorage.saveDraft).mockResolvedValue(undefined as any)

    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const mutation = result.current.mutateAsync({
      blockId: "b1",
      file: new File(["data"], "x.jpg", { type: "image/jpeg" }),
      draftId: "draft_1",
    })
    await waitFor(() => expect(finishUpload).toBeTypeOf("function"))

    const currentBlock = { ...imageBlock, data: { ...imageBlock.data, imageUrl: "current-value" } }
    act(() => {
      useDraftStore.setState({ draftId: "draft_2", title: "Current", blocks: [currentBlock] })
    })
    finishUpload({ url: "https://cdn.example.com/origin.jpg", contentType: "image/jpeg", key: "k" })
    await act(async () => { await mutation })

    expect((useDraftStore.getState().blocks[0].data as any).imageUrl).toBe("current-value")
    expect(draftStorage.loadDraft).toHaveBeenCalledWith("draft_1")
    expect(draftStorage.saveDraft).toHaveBeenCalledWith(
      "draft_1",
      "Origin",
      defaultPdfOptions,
      [expect.objectContaining({ data: expect.objectContaining({ imageUrl: "https://cdn.example.com/origin.jpg" }) })],
      null,
      "blank",
      undefined,
      undefined,
      [{ key: "name", value: "Origin value" }],
    )
  })

  it("ignores an older completion after the same block receives a newer file", async () => {
    const completions = new Map<string, (value: { url: string; contentType: string; key: string }) => void>()
    vi.mocked(uploadService.uploadWithRetry).mockImplementation((_blockId, file) => new Promise((resolve) => {
      completions.set(file.name, resolve)
    }))
    vi.mocked(draftStorage.saveDraft).mockResolvedValue(undefined as any)
    const fileA = new File(["a"], "a.jpg", { type: "image/jpeg" })
    const fileB = new File(["b"], "b.jpg", { type: "image/jpeg" })
    useDraftStore.setState({
      blocks: [{ ...imageBlock, data: { ...imageBlock.data, file: fileA } }],
    })

    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const first = result.current.mutateAsync({ blockId: "b1", file: fileA, draftId: "draft_1" })
    await waitFor(() => expect(completions.has("a.jpg")).toBe(true))
    act(() => {
      useDraftStore.setState({ blocks: [{ ...imageBlock, data: { ...imageBlock.data, file: fileB } }] })
    })
    const second = result.current.mutateAsync({ blockId: "b1", file: fileB, draftId: "draft_1" })
    await waitFor(() => expect(completions.has("b.jpg")).toBe(true))

    completions.get("b.jpg")?.({ url: "https://cdn.example.com/b.jpg", contentType: "image/jpeg", key: "b" })
    await act(async () => { await second })
    completions.get("a.jpg")?.({ url: "https://cdn.example.com/a.jpg", contentType: "image/jpeg", key: "a" })
    await act(async () => { await first })

    expect((useDraftStore.getState().blocks[0].data as any).imageUrl).toBe("https://cdn.example.com/b.jpg")
    expect(draftStorage.saveDraft).toHaveBeenCalledTimes(1)
    expect((draftStorage.saveDraft as any).mock.calls[0][3][0].data.imageUrl).toBe("https://cdn.example.com/b.jpg")
    expect(useUploadStore.getState().uploads.b1).toBeUndefined()
  })

  it("revokes the old blob preview after replacing it", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockResolvedValue({
      url: "https://cdn.example.com/x.jpg",
      contentType: "image/jpeg",
      key: "k",
    })
    vi.mocked(draftStorage.saveDraft).mockResolvedValue(undefined as any)
    const revoke = vi.spyOn(URL, "revokeObjectURL")
    useDraftStore.setState({
      blocks: [{ ...imageBlock, data: { ...imageBlock.data, preview: "blob:old-preview-second" } }],
    })

    const { result } = renderHook(() => useDraftImageUpload(), { wrapper: Wrapper })
    const file = new File(["data"], "x.jpg", { type: "image/jpeg" })
    await act(async () => {
      await result.current.mutateAsync({ blockId: "b1", file, draftId: "draft_1" })
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(revoke).toHaveBeenCalledWith("blob:old-preview-second")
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
