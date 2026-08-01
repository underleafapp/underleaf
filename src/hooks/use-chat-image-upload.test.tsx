import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useChatImageUpload } from "./use-chat-image-upload"

vi.mock("@/lib/upload-service", () => ({
  uploadWithRetry: vi.fn(),
}))

import * as uploadService from "@/lib/upload-service"

function Wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

describe("useChatImageUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("uploads the image via uploadWithRetry with chat-image config", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockResolvedValue({
      url: "https://cdn.example.com/a.png",
      contentType: "image/png",
      key: "k",
    })
    const { result } = renderHook(() => useChatImageUpload(), { wrapper: Wrapper })
    const file = new File(["x"], "a.png", { type: "image/png" })

    await act(async () => {
      await result.current.mutateAsync({ file, attachmentId: "att_1" })
    })

    expect(uploadService.uploadWithRetry).toHaveBeenCalledWith("att_1", file, {
      type: "chat-image",
      compress: false,
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.url).toBe("https://cdn.example.com/a.png")
  })

  it("surfaces upload errors", async () => {
    vi.mocked(uploadService.uploadWithRetry).mockRejectedValue(new Error("upload failed"))
    const { result } = renderHook(() => useChatImageUpload(), { wrapper: Wrapper })
    const file = new File(["x"], "a.png", { type: "image/png" })

    await act(async () => {
      await result.current.mutateAsync({ file, attachmentId: "att_1" }).catch(() => {})
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe("upload failed")
  })
})
