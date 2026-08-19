import { beforeEach, describe, expect, it, vi } from "vitest"

const { getDocument, loggerWarn } = vi.hoisted(() => ({
  getDocument: vi.fn(),
  loggerWarn: vi.fn(),
}))

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" }, getDocument },
}))

vi.mock("@/lib/client-logger", () => ({
  logger: { warn: loggerWarn },
}))

import { withPdfDocument } from "./pdfjs-setup"

describe("withPdfDocument", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("destroys the loaded document after success", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined)
    const document = { destroy }
    getDocument.mockReturnValue({ promise: Promise.resolve(document), destroy: vi.fn() })

    await expect(withPdfDocument({ data: new Uint8Array() }, async () => "done")).resolves.toBe("done")
    expect(destroy).toHaveBeenCalledOnce()
  })

  it("destroys the document without masking a callback error", async () => {
    const destroy = vi.fn().mockRejectedValue(new Error("cleanup failed"))
    getDocument.mockReturnValue({ promise: Promise.resolve({ destroy }), destroy: vi.fn() })

    await expect(withPdfDocument({ data: new Uint8Array() }, async () => {
      throw new Error("operation failed")
    })).rejects.toThrow("operation failed")
    expect(destroy).toHaveBeenCalledOnce()
    expect(loggerWarn).toHaveBeenCalledWith("[pdfjs] document teardown failed", { error: "cleanup failed" })
  })

  it("destroys a partially loaded task after load rejection", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined)
    getDocument.mockReturnValue({ promise: Promise.reject(new Error("corrupt PDF")), destroy })

    await expect(withPdfDocument({ data: new Uint8Array() }, async () => null)).rejects.toThrow("corrupt PDF")
    expect(destroy).toHaveBeenCalledOnce()
  })

  it("aborts in-flight work and tears down exactly once", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined)
    getDocument.mockReturnValue({ promise: Promise.resolve({ destroy }), destroy: vi.fn() })
    const controller = new AbortController()
    let markStarted!: () => void
    const started = new Promise<void>((resolve) => { markStarted = resolve })
    const operation = withPdfDocument(
      { data: new Uint8Array() },
      async () => {
        markStarted()
        return new Promise<never>(() => undefined)
      },
      { signal: controller.signal },
    )

    await started
    controller.abort()
    await expect(operation).rejects.toMatchObject({ name: "AbortError" })
    expect(destroy).toHaveBeenCalledOnce()
  })

  it("logs cleanup failure after success without changing the result", async () => {
    const destroy = vi.fn().mockRejectedValue(new Error("cleanup failed"))
    getDocument.mockReturnValue({ promise: Promise.resolve({ destroy }), destroy: vi.fn() })

    await expect(withPdfDocument({ data: new Uint8Array() }, async () => "ok")).resolves.toBe("ok")
    expect(loggerWarn).toHaveBeenCalledOnce()
  })
})
