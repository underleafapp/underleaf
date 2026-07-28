import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (path: string) => `https://example.com${path}`,
}))

const { uploadChatImage } = await import("./chat-upload")

beforeEach(() => {
  vi.restoreAllMocks()
})

describe("uploadChatImage", () => {
  it("uploads a file and returns the URL", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "https://example.com/uploads/img.png" }),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    const url = await uploadChatImage(file, "att-123", "user-456")

    expect(url).toBe("https://example.com/uploads/img.png")
    expect(fetch).toHaveBeenCalledWith(
      "https://example.com/api/chat-images/att-123",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "image/png", "x-user-id": "user-456" },
      }),
    )
  })

  it("throws on non-ok response with error message", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 413,
      json: () => Promise.resolve({ error: "File too large" }),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("File too large")
  })

  it("throws with status code when no error body", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.reject(new Error("Invalid JSON")),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("500")
  })

  it("throws on network error", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Network failure"))

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("Network failure")
  })

  it("throws on missing URL in response", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({}),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("missing image URL")
  })

  it("throws on non-string URL in response", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: 123 }),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("missing image URL")
  })

  it("throws on invalid JSON success response", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.reject(new Error("Invalid JSON")),
    })

    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadChatImage(file, "att-123", "user-456")).rejects.toThrow("Invalid response")
  })

  it("uses octet-stream fallback for files without type", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "https://example.com/img" }),
    })

    const file = new File(["data"], "test.bin", { type: "" })
    await uploadChatImage(file, "att-123", "user-456")

    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({ "Content-Type": "application/octet-stream" }),
      }),
    )
  })
})