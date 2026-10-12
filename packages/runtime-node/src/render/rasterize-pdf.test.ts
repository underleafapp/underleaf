import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  createCanvas: vi.fn(),
}))

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ getDocument: mocks.getDocument }))
vi.mock("../pdfjs-canvas", () => ({ pdfJsCanvas: { createCanvas: mocks.createCanvas } }))

import { rasterizePdfPages } from "./rasterize-pdf"

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function pageWith(render: () => { promise: Promise<void>; cancel: () => void }) {
  return {
    getViewport: () => ({ width: 1, height: 1 }),
    render: vi.fn(render),
    cleanup: vi.fn(),
  }
}

function canvas() {
  const context = { fillStyle: "", fillRect: vi.fn() }
  return {
    width: 1,
    height: 1,
    getContext: vi.fn(() => context),
    toBuffer: vi.fn(() => Uint8Array.from([137, 80, 78, 71])),
  }
}

function installPdf(getPage: () => Promise<ReturnType<typeof pageWith>>) {
  const pdf = { numPages: 1, getPage: vi.fn(getPage), destroy: vi.fn(async () => undefined) }
  const loadingTask = { promise: Promise.resolve(pdf), destroy: vi.fn(async () => undefined) }
  mocks.getDocument.mockReturnValue(loadingTask)
  return { pdf, loadingTask }
}

describe("PDF page rasterization cancellation", () => {
  beforeEach(() => {
    mocks.getDocument.mockReset()
    mocks.createCanvas.mockReset()
    mocks.createCanvas.mockImplementation(() => canvas())
  })

  it("observes cancellation while a PDF page is being opened", async () => {
    const controller = new AbortController()
    const page = pageWith(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
    const { pdf } = installPdf(async () => {
      controller.abort(new Error("cancelled while opening page"))
      return page
    })

    await expect(rasterizePdfPages(new Uint8Array([1]), undefined, 72, { signal: controller.signal }))
      .rejects.toMatchObject({ code: "CANCELLED" })
    expect(page.render).not.toHaveBeenCalled()
    expect(page.cleanup).toHaveBeenCalledOnce()
    expect(pdf.destroy).toHaveBeenCalledOnce()
  })

  it("destroys the open PDF to interrupt a pending page lookup", async () => {
    const controller = new AbortController()
    const started = deferred<void>()
    const pageLookup = deferred<ReturnType<typeof pageWith>>()
    const { pdf } = installPdf(() => {
      started.resolve()
      return pageLookup.promise
    })
    pdf.destroy.mockImplementation(async () => {
      pageLookup.reject(new Error("PDF document destroyed"))
    })

    const result = rasterizePdfPages(new Uint8Array([1]), undefined, 72, { signal: controller.signal })
    await started.promise
    controller.abort(new Error("cancel pending page lookup"))

    await expect(result).rejects.toMatchObject({ code: "CANCELLED" })
    expect(pdf.destroy).toHaveBeenCalledOnce()
    expect(mocks.createCanvas).not.toHaveBeenCalled()
  })

  it("cancels an active PDF page render and releases its canvas", async () => {
    const controller = new AbortController()
    const started = deferred<void>()
    const render = deferred<void>()
    const cancel = vi.fn(() => render.reject(new Error("render cancelled")))
    const page = pageWith(() => {
      started.resolve()
      return { promise: render.promise, cancel }
    })
    installPdf(async () => page)
    const renderedCanvas = canvas()
    mocks.createCanvas.mockReturnValue(renderedCanvas)

    const result = rasterizePdfPages(new Uint8Array([1]), undefined, 72, { signal: controller.signal })
    await started.promise
    controller.abort(new Error("cancel active render"))

    await expect(result).rejects.toMatchObject({ code: "CANCELLED" })
    expect(cancel).toHaveBeenCalledOnce()
    expect(page.cleanup).toHaveBeenCalledOnce()
    expect(renderedCanvas.width).toBe(0)
    expect(renderedCanvas.height).toBe(0)
  })
})
