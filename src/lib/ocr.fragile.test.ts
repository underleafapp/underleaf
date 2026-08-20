import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("tesseract.js", () => ({
  default: {
    createWorker: vi.fn(() => Promise.resolve({
      recognize: vi.fn(() => Promise.resolve({ data: { text: "local" } })),
      terminate: vi.fn(),
    })),
  },
}))

vi.mock("@/lib/validation", () => ({
  isImageFile: (file: File) => file.type.startsWith("image/"),
}))

vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: "/mock/pdf.worker.min.mjs",
}))

import { serverOcrImage } from "./ocr"

const originalFetch = global.fetch

afterEach(() => {
  global.fetch = originalFetch
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function retryThenSuccess(retryAfter: string) {
  const headers = new Headers({ "Retry-After": retryAfter })
  global.fetch = vi.fn()
    .mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers,
    } as Response)
    .mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ text: "retried" }),
    } as Response) as typeof fetch
}

describe("OCR Retry-After parsing", () => {
  it("falls back to exponential backoff for a numeric prefix followed by junk", async () => {
    vi.useFakeTimers()
    retryThenSuccess("5junk")

    const file = new File(["x"], "scan.png", { type: "image/png" })
    const promise = serverOcrImage(file)

    await vi.advanceTimersByTimeAsync(999)
    expect(global.fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)

    await expect(promise).resolves.toBe("retried")
    expect(global.fetch).toHaveBeenCalledTimes(2)
  })

  it("does not turn a negative Retry-After into an immediate retry", async () => {
    vi.useFakeTimers()
    retryThenSuccess("-2")

    const file = new File(["x"], "scan.png", { type: "image/png" })
    const promise = serverOcrImage(file)

    await vi.advanceTimersByTimeAsync(0)
    expect(global.fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(global.fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)

    await expect(promise).resolves.toBe("retried")
    expect(global.fetch).toHaveBeenCalledTimes(2)
  })
})
