import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { toInputAttachment, toInputAttachments, useAttachmentQueue } from "./attachment-queue"

describe("attachment queue", () => {
  it("converts only durable uploads into transport attachments", () => {
    const heic = {
      id: "heic",
      file: new File(["data"], "photo.heic", { type: "image/heic" }),
      status: "ready" as const,
      uploadedUrl: "/uploads/photo",
    }
    const pending = { ...heic, id: "pending", status: "uploading" as const }
    expect(toInputAttachment(heic)).toMatchObject({ contentType: "image/jpeg", preview: "/uploads/photo" })
    expect(toInputAttachments([heic, pending])).toHaveLength(1)
    expect(toInputAttachment({ ...heic, uploadedUrl: "blob:preview" })).toBeNull()
  })

  it("uploads an added file through the queue and exposes progress state", async () => {
    const upload = vi.fn().mockImplementation(async (_file: File, _id: string, onProgress?: (pct: number) => void) => {
      onProgress?.(50)
      return "/uploads/file.pdf"
    })
    const { result } = renderHook(() => useAttachmentQueue({ onUploadAttachment: upload }))

    await act(async () => {
      await result.current.addFiles([new File(["pdf"], "file.pdf", { type: "application/pdf" })])
    })
    await waitFor(() => expect(result.current.attachments[0]?.uploadedUrl).toBe("/uploads/file.pdf"))

    expect(upload).toHaveBeenCalledOnce()
    expect(result.current.attachments[0]?.status).toBe("ready")
  })
})
