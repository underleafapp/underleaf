import { describe, expect, it, vi } from "vitest"
import { hydrateImageReferences } from "./media"

describe("agent media hydration", () => {
  it("hydrates only owner-scoped upload refs for the provider request", async () => {
    const first = vi.fn().mockResolvedValue({ r2_key: "chat-images/user-1/image-1" })
    const bind = vi.fn(() => ({ first }))
    const db = { prepare: vi.fn(() => ({ bind })) } as unknown as D1Database
    const bucket = {
      get: vi.fn().mockResolvedValue({
        size: 2,
        httpMetadata: { contentType: "image/png" },
        arrayBuffer: vi.fn().mockResolvedValue(new Uint8Array([72, 105]).buffer),
      }),
    } as unknown as R2Bucket

    const result = await hydrateImageReferences(db, bucket, "user-1", [{
      role: "user",
      content: [{ type: "image_ref", url: "/api/uploads/00000000-0000-4000-8000-000000000001", contentType: "image/png" }],
    }])

    expect(result[0].content[0]).toMatchObject({ type: "image_data", contentType: "image/png", data: "data:image/png;base64,SGk=" })
    expect(bind).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001", "user-1")
  })

  it("leaves a reference untouched when the upload is not owned by the caller", async () => {
    const first = vi.fn().mockResolvedValue(null)
    const db = { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })) })) } as unknown as D1Database
    const bucket = { get: vi.fn() } as unknown as R2Bucket
    const message = { role: "user", content: [{ type: "image_ref", url: "/api/uploads/00000000-0000-4000-8000-000000000002" }] }
    const result = await hydrateImageReferences(db, bucket, "user-1", [message])
    expect(result[0].content[0]).toEqual(message.content[0])
    expect(bucket.get).not.toHaveBeenCalled()
  })
})
