import { describe, expect, it, vi, afterEach } from "vitest"
import { createPageRasterSession, rasterizeRegion } from "./raster"

const mockCtx = {
  drawImage: vi.fn(),
}

function mockCanvas(): void {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toBlob = vi.fn(function (cb: BlobCallback) {
    cb(new Blob(["png"], { type: "image/png" }))
  })
}

function mockPage(renderSpy?: ReturnType<typeof vi.fn>) {
  return {
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale, scale }),
    render: (opts: unknown) => {
      renderSpy?.(opts)
      return { promise: Promise.resolve() }
    },
  }
}

const region = { x: 10, y: 20, width: 50, height: 40 }

describe("page raster session", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("renders the page once and crops every figure from the shared canvas", async () => {
    mockCanvas()
    const renderSpy = vi.fn()
    const page = mockPage(renderSpy)
    const session = createPageRasterSession(page)

    await rasterizeRegion(page, region, 1, { session })
    await rasterizeRegion(page, region, 1, { session })

    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(mockCtx.drawImage).toHaveBeenCalledTimes(2)
  })

  it("creates and disposes a private session when none is shared", async () => {
    mockCanvas()
    const renderSpy = vi.fn()
    const page = mockPage(renderSpy)

    await rasterizeRegion(page, region, 1)
    await rasterizeRegion(page, region, 1)

    expect(renderSpy).toHaveBeenCalledTimes(2)
  })

  it("zeroes the cached render on dispose", async () => {
    mockCanvas()
    const session = createPageRasterSession(mockPage())
    const canvas = await session.getRenderCanvas()
    expect(canvas.width).toBeGreaterThan(0)

    session.dispose()
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)

    // Dispose is idempotent.
    session.dispose()
  })

  it("downscales oversized crops to the output cap", async () => {
    mockCanvas()
    mockCtx.drawImage.mockClear()
    const page = mockPage()
    // Base page is 100x100; default render scale 2 → 200x200 canvas. A
    // full-page region crops at 200px, then shrinks to fit maxOutputSide.
    await rasterizeRegion(page, { x: 0, y: 0, width: 100, height: 100 }, 1, { maxOutputSide: 100 })

    const call = mockCtx.drawImage.mock.calls.at(-1)!
    expect(call[7]).toBe(100)
    expect(call[8]).toBe(100)
  })

  it("rejects empty regions", async () => {
    mockCanvas()
    await expect(rasterizeRegion(mockPage(), { x: 0, y: 0, width: 0, height: 0 }, 1)).rejects.toThrow("Empty figure region")
  })
})
