import { afterEach, describe, expect, it, vi } from "vitest"

const { mockGetDocument, mockEnsureWorker } = vi.hoisted(() => ({
  mockGetDocument: vi.fn(),
  mockEnsureWorker: vi.fn(),
}))

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: {}, getDocument: mockGetDocument },
}))

vi.mock("@/lib/pdfjs-setup", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/pdfjs-setup")>(),
  ensurePdfjsWorker: mockEnsureWorker,
}))

if (typeof File.prototype.arrayBuffer === "undefined") {
  File.prototype.arrayBuffer = function () {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(this)
    })
  }
}

import { extractScannedPages } from "./vision"

const mockCtx = {
  getImageData: vi.fn(),
}

function whiteImageData(width: number, height: number): ImageData {
  return {
    width,
    height,
    colorSpace: "srgb",
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  } as unknown as ImageData
}

function blackPixelImageData(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  data[0] = 0
  data[1] = 0
  data[2] = 0
  return {
    width,
    height,
    colorSpace: "srgb",
    data,
  } as unknown as ImageData
}

function mockPdf(pages: number): void {
  mockGetDocument.mockReturnValue({
    promise: Promise.resolve({
      destroy: vi.fn().mockResolvedValue(undefined),
      numPages: pages,
      getPage: vi.fn(async () => ({
        getViewport: () => ({ width: 100, height: 100 }),
        render: () => ({ promise: Promise.resolve() }),
      })),
    }),
  })
}

function mockCanvas(ink: "blank" | "inked"): void {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => {
    mockCtx.getImageData.mockReturnValue(
      ink === "blank" ? whiteImageData(100, 100) : blackPixelImageData(100, 100),
    )
    return mockCtx as unknown as CanvasRenderingContext2D
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb: BlobCallback) {
    cb(new Blob(["png"], { type: "image/png" }))
  })
}

function fetchMock(handler: (form: FormData) => Response | Promise<Response>): void {
  globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    return handler(init?.body as FormData)
  }) as unknown as typeof fetch
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

const file = new File(["%PDF-1.4 fake"], "scan.pdf", { type: "application/pdf" })

describe("extractScannedPages", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("returns all pages as failed for unauthenticated users without fetching", async () => {
    mockPdf(1)
    const fetchSpy = vi.fn()
    globalThis.fetch = fetchSpy
    const result = await extractScannedPages(file, { pageNumbers: [1], isAuthenticated: false })
    expect(result.failedPages).toEqual([1])
    expect(result.items).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("returns immediately for no pages", async () => {
    const result = await extractScannedPages(file, { pageNumbers: [], isAuthenticated: true })
    expect(result).toEqual({ items: [], blankPages: [], failedPages: [] })
  })

  it("detects blank pages locally and never sends them", async () => {
    mockPdf(1)
    mockCanvas("blank")
    const fetchSpy = vi.fn()
    globalThis.fetch = fetchSpy
    const result = await extractScannedPages(file, { pageNumbers: [1], isAuthenticated: true })
    expect(result.blankPages).toEqual([1])
    expect(result.failedPages).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("stamps page numbers and the vision engine on block items", async () => {
    mockPdf(2)
    mockCanvas("inked")
    fetchMock((form) =>
      form.get("mode") === "blocks"
        ? jsonResponse(200, { items: [{ kind: "paragraph", text: "hello" }] })
        : jsonResponse(200, { text: "unexpected text call" }),
    )
    const result = await extractScannedPages(file, { pageNumbers: [1, 2], isAuthenticated: true })
    expect(result.failedPages).toEqual([])
    expect(result.blankPages).toEqual([])
    expect(result.items).toEqual([
      { kind: "paragraph", text: "hello", page: 1, engine: "vision" },
      { kind: "paragraph", text: "hello", page: 2, engine: "vision" },
    ])
  })

  it("falls back to plain-text OCR when blocks reconstruction fails", async () => {
    vi.useFakeTimers()
    try {
      mockPdf(1)
      mockCanvas("inked")
      fetchMock((form) =>
        form.get("mode") === "blocks"
          ? jsonResponse(500, { error: "boom" })
          : jsonResponse(200, { text: "fallback text" }),
      )
      const promise = extractScannedPages(file, { pageNumbers: [1], isAuthenticated: true })
      await vi.advanceTimersByTimeAsync(10_000)
      const result = await promise
      expect(result.failedPages).toEqual([])
      expect(result.items).toMatchObject([
        {
          kind: "paragraph",
          page: 1,
          engine: "vision",
          confidence: "low",
          text: "fallback text",
        },
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("marks the page failed when blocks and text OCR both fail", async () => {
    vi.useFakeTimers()
    try {
      mockPdf(1)
      mockCanvas("inked")
      fetchMock(() => jsonResponse(500, { error: "boom" }))
      const promise = extractScannedPages(file, { pageNumbers: [1], isAuthenticated: true })
      await vi.advanceTimersByTimeAsync(10_000)
      const result = await promise
      expect(result.failedPages).toEqual([1])
      expect(result.items).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it("retries on 429 with backoff and succeeds", async () => {
    vi.useFakeTimers()
    try {
      mockPdf(1)
      mockCanvas("inked")
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce(jsonResponse(429, { error: "slow down" }))
        .mockResolvedValueOnce(jsonResponse(200, { items: [{ kind: "hr" }] }))
      const promise = extractScannedPages(file, { pageNumbers: [1], isAuthenticated: true })
      await vi.advanceTimersByTimeAsync(5000)
      const result = await promise
      expect(result.items).toEqual([{ kind: "hr", page: 1, engine: "vision" }])
      expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("reports progress as pages complete", async () => {
    mockPdf(2)
    mockCanvas("inked")
    fetchMock((form) =>
      form.get("mode") === "blocks" ? jsonResponse(200, { items: [] }) : jsonResponse(200, { text: "x" }),
    )
    const progress: number[] = []
    await extractScannedPages(file, {
      pageNumbers: [1, 2],
      isAuthenticated: true,
      onProgress: (done) => progress.push(done),
    })
    expect(progress).toEqual([1, 2])
  })
})
