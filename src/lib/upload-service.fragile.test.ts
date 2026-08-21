import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useAuthStore } from "@/lib/auth-store"

vi.mock("@/lib/image-compression", async () => {
  const actual = await vi.importActual<typeof import("@/lib/image-compression")>("@/lib/image-compression")
  return {
    ...actual,
    compressImage: vi.fn(async (file: File) => file),
  }
})

describe("uploadWithRetry fragile status handling", () => {
  beforeEach(() => {
    useAuthStore.setState({ effectiveUserId: "test-user-id" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([405, 422, 451])("does not retry permanent client error %i", async (status) => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve({ error: `client error ${status}` }),
    })
    vi.stubGlobal("fetch", fetchSpy)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    await expect(
      uploadWithRetry(`key-${status}`, file, { type: "draft-image" }, 2),
    ).rejects.toThrow(`client error ${status}`)

    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it("still retries server errors", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: () => Promise.resolve({ error: "temporarily unavailable" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ url: "/api/uploads/key-503", contentType: "image/png", key: "key-503" }),
      })
    vi.stubGlobal("fetch", fetchSpy)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = uploadWithRetry("key-503", file, { type: "draft-image" }, 1)

    await vi.advanceTimersByTimeAsync(1000)
    const result = await promise

    expect(result.url).toBe("/api/uploads/key-503")
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
