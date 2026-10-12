import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  containsForeignObject: vi.fn(() => false),
  mermaidSvgToFile: vi.fn(() => new File(["<svg />"], "diagram.svg", { type: "image/svg+xml" })),
  renderMermaid: vi.fn(async () => ({ svg: "<svg />" })),
  svgToPngBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  drawingSvgToFile: vi.fn(() => new File(["<svg />"], "drawing.svg", { type: "image/svg+xml" })),
  hasEraseStrokes: vi.fn(() => false),
  rasterizeDrawingToPng: vi.fn(async () => new File(["png"], "drawing.png", { type: "image/png" })),
  renderDrawingSvg: vi.fn(() => ({ svg: "<svg />" })),
  applyImageCrop: vi.fn(async (file: File) => file),
  compressImage: vi.fn(async (file: File) => file),
  getTargetWidth: vi.fn(() => 100),
  qualityFromLevel: vi.fn(() => 0.8),
}))

vi.mock("@/lib/mermaid", () => mocks)
vi.mock("@/lib/drawing", () => mocks)
vi.mock("@/lib/image-compression", () => mocks)

import { resolvePlateMedia, resetProcessedMediaCache } from "./media"

const PNG_DATA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

if (!File.prototype.arrayBuffer) {
  Object.defineProperty(File.prototype, "arrayBuffer", {
    configurable: true,
    value: async () => new Uint8Array([1, 2, 3]).buffer,
  })
}

describe("resolvePlateMedia", () => {
  const originalDesktop = window.underleafDesktop
  beforeEach(() => {
    vi.clearAllMocks()
    resetProcessedMediaCache()
    mocks.containsForeignObject.mockReturnValue(false)
    mocks.hasEraseStrokes.mockReturnValue(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalDesktop === undefined) delete window.underleafDesktop
    else window.underleafDesktop = originalDesktop
  })

  it("prepares uploaded desktop images from the API origin with session credentials", async () => {
    window.underleafDesktop = {} as NonNullable<Window['underleafDesktop']>
    const fetchMock = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["png"], { type: "image/png" }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await resolvePlateMedia([
      { id: 'dropped-image', type: 'img', url: '/api/uploads/dropped-image', children: [{ text: '' }] },
    ])
    expect(fetchMock).toHaveBeenCalledWith('https://underleaf.xyz/api/uploads/dropped-image', expect.objectContaining({ credentials: 'include' }))
    expect(result.assetManifest.diagnostics).toEqual([])
    expect(result.assetManifest.byNodeId.get('dropped-image')?.ext).toBe('png')

    await resolvePlateMedia([{ id: 'external', type: 'img', url: 'https://external.invalid/image.png', children: [{ text: '' }] }])
    expect(fetchMock.mock.calls[1]?.[1]).not.toHaveProperty('credentials')
  })

  it("resolves data URI images and reuses the processed-media cache", async () => {
    const value = [{ id: "photo", type: "img", url: `data:image/png;base64,${PNG_DATA}`, width: "50%", children: [{ text: "" }] }] as any
    const first = await resolvePlateMedia(value)
    const second = await resolvePlateMedia(value)
    expect(first.images).toHaveLength(1)
    expect(first.images[0].id).toContain("img_photo_")
    expect(first.assetManifest.byNodeId.get("photo")?.id).toBe(first.images[0].id)
    expect(second.images[0].id).toContain("img_photo_")
    expect(second.images[0].file.name).toBe(first.images[0].file.name)
    expect(mocks.compressImage).not.toHaveBeenCalled()
  })

  it("uses a stable traversal path for images without an ID and rejects oversized uploads", async () => {
    const missingId = await resolvePlateMedia([
      { type: "img", url: `data:image/png;base64,${PNG_DATA}`, children: [{ text: "" }] },
    ] as any)
    expect(missingId.assetManifest.byNodeId.has("0")).toBe(true)

    const oversized = new File([new Uint8Array(25 * 1024 * 1024 + 1)], "oversized.png", { type: "image/png" })
    const rejected = await resolvePlateMedia([{ id: "oversized", type: "img", file: oversized }] as any)
    expect(rejected.images).toEqual([])
    expect(rejected.assetManifest.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error",
      blockId: "oversized",
      message: expect.stringContaining("maximum is 25 MB"),
    }))
  })

  it("handles invalid data images and aborted work without throwing unrelated errors", async () => {
    const invalid = await resolvePlateMedia([{ id: "bad", type: "img", url: "data:not-a-real-image" }] as any)
    expect(invalid.images).toEqual([])
    const textData = await resolvePlateMedia([{ id: "text-data", type: "img", url: "data:text/plain,hello%20world" }] as any)
    expect(textData.images[0].file.type).toBe("text/plain")
    const defaultMime = await resolvePlateMedia([{ id: "default-mime", type: "img", url: "data:,hello" }] as any)
    expect(defaultMime.images[0].file.type).toBe("application/octet-stream")
    const defaultExtension = await resolvePlateMedia([{ id: "default-extension", type: "img", url: "data:custom,hello" }] as any)
    expect(defaultExtension.images[0].file.name).toBe("image.bin")
    const malformedEscape = await resolvePlateMedia([{ id: "malformed-escape", type: "img", url: "data:text/plain,%E0%A4%A" }] as any)
    expect(malformedEscape.images).toEqual([])
    const malformedData = await resolvePlateMedia([{ id: "malformed-data", type: "img", url: "data:image/png;base64,%" }] as any)
    expect(malformedData.images).toEqual([])
    const controller = new AbortController()
    controller.abort()
    await expect(resolvePlateMedia([{ id: "abort", type: "mermaid", source: "x" }] as any, undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" })
  })

  it("loads file and imageUrl media, including failed remote responses", async () => {
    const localFile = new File(["local"], "local.jpg", { type: "image/jpeg" })
    const local = await resolvePlateMedia([
      { id: "local", type: "img", file: localFile },
      { id: "missing-url", type: "img" },
    ] as any)
    expect(local.images[0].file).toBe(localFile)
    expect(local.assetManifest.byNodeId.has("missing-url")).toBe(false)

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/not-found")) return { ok: false, blob: async () => new Blob() }
      if (url.endsWith("/no-type")) return { ok: true, blob: async () => new Blob(["remote"]) }
      if (url.endsWith("/throws")) throw new Error("network down")
      return { ok: true, blob: async () => new Blob(["remote"], { type: "image/webp" }) }
    })
    vi.stubGlobal("fetch", fetchMock)
    const remote = await resolvePlateMedia([
      { id: "remote", type: "img", imageUrl: "https://media-export-test.invalid/image" },
      { id: "not-found", type: "img", url: "https://media-export-test.invalid/not-found" },
      { id: "no-type", type: "img", url: "https://media-export-test.invalid/no-type" },
      { id: "throws", type: "img", url: "https://media-export-test.invalid/throws" },
      { id: "unsupported", type: "img", url: "ftp://media-export-test.invalid/image" },
    ] as any)
    expect(remote.images.map((img) => img.file.name).sort()).toEqual(["image.png", "image.webp"])
    expect(remote.images).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("rejects excessive media before starting any remote fetch", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const value = Array.from({ length: 101 }, (_, index) => ({
      id: `too-many-${index}`,
      type: "img",
      url: `https://media-preflight.invalid/${index}.png`,
      children: [{ text: "" }],
    }))
    const result = await resolvePlateMedia(value as any)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.images).toEqual([])
    expect(result.assetManifest.diagnostics[0]?.message).toContain("more than 100")
  })

  it("rejects excessive nesting before recursive work", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    let node: any = { id: "leaf", type: "img", url: "https://media-preflight.invalid/deep.png", children: [{ text: "" }] }
    for (let index = 0; index < 101; index++) {
      node = { id: `wrapper-${index}`, type: "p", children: [node] }
    }
    const result = await resolvePlateMedia([node] as any)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.assetManifest.diagnostics[0]?.message).toContain("nesting depth")
  })

  it("applies image crop and compression while keeping originals on failures", async () => {
    const original = new File(["a large original"], "original.png", { type: "image/png" })
    const cropped = new File(["cropped"], "cropped.png", { type: "image/png" })
    mocks.applyImageCrop.mockResolvedValueOnce(cropped)
    mocks.compressImage.mockResolvedValueOnce(new File(["small"], "small.png", { type: "image/png" }))
    const compressed = await resolvePlateMedia([
      { id: "compressed", type: "img", file: original, crop: { x: 1, y: 1, width: 2, height: 2 }, width: "25%", naturalWidth: 800 },
    ] as any, { imageCompression: { enabled: true, level: 80 } } as any)
    expect(compressed.images[0].file.name).toBe("small.png")
    expect(mocks.getTargetWidth).toHaveBeenCalledWith(25, 800, expect.any(Number))

    mocks.applyImageCrop.mockRejectedValueOnce(new Error("crop failed"))
    mocks.compressImage.mockRejectedValueOnce(new Error("compression failed"))
    const originalKept = await resolvePlateMedia([
      { id: "kept", type: "img", file: original, crop: { x: 0, y: 0, width: 0.5, height: 0.5 }, width: "not-a-width" },
    ] as any, { imageCompression: { enabled: true } } as any)
    expect(originalKept.images[0].file).toBe(original)

    mocks.applyImageCrop.mockRejectedValueOnce("string crop failure")
    const dotName = await resolvePlateMedia([{ id: "dot-name", type: "img", file: new File(["dot"], "", { type: "image/png" }), crop: { x: 0, y: 0, width: 0.5, height: 0.5 } }] as any)
    expect(dotName.assetManifest.byNodeId.get("dot-name")?.ext).toBe("png")

    mocks.compressImage.mockResolvedValueOnce(new File(["larger than original"], "larger.png", { type: "image/png" }))
    const larger = await resolvePlateMedia([{ id: "larger", type: "img", file: original }] as any, { imageCompression: { enabled: true } } as any)
    expect(larger.images[0].file).toBe(original)
  })

  it("renders Mermaid SVG and rasterizes foreign-object diagrams", async () => {
    const value = [{ id: "flow", type: "mermaid", source: "flowchart LR\nA-->B", children: [{ text: "" }] }] as any
    const svg = await resolvePlateMedia(value)
    expect(svg.images[0].id).toContain("mermaid_flow_")
    expect(svg.assetManifest.byNodeId.get("flow")?.ext).toBe("svg")

    mocks.containsForeignObject.mockReturnValue(true)
    const png = await resolvePlateMedia([{ ...value[0], id: "flow-raster" }] as any)
    expect(png.assetManifest.byNodeId.get("flow-raster")?.ext).toBe("png")
    expect(mocks.svgToPngBlob).toHaveBeenCalled()

    mocks.svgToPngBlob.mockRejectedValueOnce(new Error("canvas unavailable"))
    const svgFallback = await resolvePlateMedia([{ id: "flow-raster-fallback", type: "mermaid", source: "flowchart LR\nA-->B" }] as any)
    expect(svgFallback.images).toEqual([])
    expect(svgFallback.assetManifest.diagnostics[0]).toMatchObject({ severity: "error" })

    const cached = await resolvePlateMedia([{ ...value[0], id: "flow-raster" }] as any)
    expect(cached.images).toHaveLength(1)
    expect(mocks.renderMermaid).toHaveBeenCalledTimes(3)
  })

  it("falls back safely when Mermaid rendering fails", async () => {
    mocks.renderMermaid.mockRejectedValueOnce(new Error("bad diagram"))
    const result = await resolvePlateMedia([{ id: "flow", type: "mermaid", source: "bad" }] as any)
    expect(result.images).toEqual([])
    expect(result.assetManifest.diagnostics[0]?.message).toContain("could not be rendered")
    expect(result.assetManifest.byNodeId.has("flow")).toBe(false)
    mocks.renderMermaid.mockRejectedValueOnce("string failure")
    await resolvePlateMedia([{ id: "flow-string", type: "mermaid", source: "bad" }] as any)
    await resolvePlateMedia([{ id: "no-source", type: "mermaid", source: 42 }] as any)
  })

  it("renders regular and eraser drawings", async () => {
    const value = [{ id: "drawing", type: "drawing", strokes: [{ id: 1 }], children: [{ text: "" }] }] as any
    const svg = await resolvePlateMedia(value)
    expect(svg.assetManifest.byNodeId.get("drawing")?.ext).toBe("svg")
    mocks.hasEraseStrokes.mockReturnValue(true)
    const png = await resolvePlateMedia([{ ...value[0], id: "drawing-raster", strokes: [{ id: 2 }] }] as any)
    expect(png.assetManifest.byNodeId.get("drawing-raster")?.ext).toBe("png")
    expect(mocks.rasterizeDrawingToPng).toHaveBeenCalled()

    const cached = await resolvePlateMedia([{ ...value[0], id: "drawing-raster", strokes: [{ id: 2 }] }] as any)
    expect(cached.images).toHaveLength(1)
    expect(mocks.rasterizeDrawingToPng).toHaveBeenCalledTimes(1)
  })

  it("leaves empty drawings and child nodes intact", async () => {
    const value = [{ id: "empty", type: "drawing", strokes: [], children: [null] }]
    const result = await resolvePlateMedia(value as any)
    expect(result.images).toEqual([])
    expect(value[0].children).toEqual([null])
  })

  it("handles drawing failures and recursively processes nested media", async () => {
    mocks.renderDrawingSvg.mockImplementationOnce(() => { throw new Error("drawing failed") })
    const result = await resolvePlateMedia([{
      id: "parent",
      type: "group",
      children: [
        { id: "nested-image", type: "img", file: new File(["nested"], "nested.png", { type: "image/png" }) },
        { id: "broken-drawing", type: "drawing", strokes: [{ id: 3 }] },
        null,
      ],
    }] as any)
    expect(result.images).toHaveLength(1)
    expect(result.assetManifest.byNodeId.get("nested-image")?.id).toContain("img_nested-image_")
    expect(result.assetManifest.byNodeId.has("broken-drawing")).toBe(false)

    mocks.renderDrawingSvg.mockImplementationOnce(() => { throw "string drawing failure" })
    await resolvePlateMedia([{ id: "broken-string", type: "drawing", strokes: [{ id: 4 }] }] as any)
  })

  it("bounds processed media cache growth", async () => {
    const value = Array.from({ length: 65 }, (_, index) => ({
      id: `cache-${index}`,
      type: "img",
      file: new File([String(index)], `${index}.png`, { type: "image/png" }),
    }))
    const result = await resolvePlateMedia(value as any)
    expect(result.images).toHaveLength(65)
    const repeat = await resolvePlateMedia([{ ...value[0] }] as any)
    expect(repeat.images).toHaveLength(1)
  })

  it("enforces the document media-count limit and reports skipped images", async () => {
    const value = Array.from({ length: 101 }, (_, index) => ({
      id: `limited-${index}`,
      type: "img",
      file: new File([`asset-${index}`], `asset-${index}.png`, { type: "image/png" }),
    }))

    const result = await resolvePlateMedia(value as any)
    expect(result.images).toEqual([])
    expect(result.assetManifest.byNodeId.size).toBe(0)
    expect(result.assetManifest.diagnostics).toContainEqual(expect.objectContaining({
      severity: "error",
      message: "The document contains more than 100 media assets.",
    }))
  })
})

describe("media audit regressions", () => {
  beforeEach(() => { resetProcessedMediaCache(); vi.clearAllMocks() })
  afterEach(() => vi.unstubAllGlobals())
  it("does not write IDs into frozen Plate text leaves or containers", async () => {
    const leaf = Object.freeze({ text: "Text" })
    const value = Object.freeze([Object.freeze({ id: "p", type: "p", children: Object.freeze([leaf]) })])
    await expect(resolvePlateMedia(value as any)).resolves.toMatchObject({ images: [] })
    expect(leaf).toEqual({ text: "Text" })
  })
  it("bounds concurrency across nested containers, not separately inside each branch", async () => {
    let active = 0, maximum = 0
    vi.stubGlobal("fetch", vi.fn(async () => {
      active++; maximum = Math.max(maximum, active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active--
      return { ok: true, blob: async () => new Blob(["image"], { type: "image/png" }) }
    }))
    const value = Array.from({ length: 6 }, (_, outer) => ({ id: `group${outer}`, type: "column", children: Array.from({ length: 6 }, (_, inner) => ({ id: `image${outer}-${inner}`, type: "img", url: `https://media.invalid/${outer}/${inner}` })) }))
    const result = await resolvePlateMedia(value as any)
    expect(result.images).toHaveLength(36)
    expect(maximum).toBeLessThanOrEqual(3)
  })
  it("cancels promptly while sharing a remote fetch with a later revision", async () => {
    let finish!: (value: any) => void
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { finish = resolve })))
    const value = [{ id: "img", type: "img", url: "https://media.invalid/shared" }]
    const controller = new AbortController()
    const first = resolvePlateMedia(value as any, undefined, controller.signal)
    const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" })
    controller.abort()
    await rejected
    const second = resolvePlateMedia(value as any)
    finish({ ok: true, blob: async () => new Blob(["image"], { type: "image/png" }) })
    expect((await second).images).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
