import { createHash } from "node:crypto"
import { createCanvas, loadImage } from "@napi-rs/canvas"
import { afterEach, describe, expect, it } from "vitest"
import { validateRenderOptions } from "./options"
import { makeDocument, requestFor, trackedRenderService, closeRenderServices } from "./render-test-harness"

afterEach(closeRenderServices)

describe("headless Node render service: page layout", () => {
  it("fits a tall SVG inside the printable page without clipping its top or bottom", async () => {
    const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="1000" viewBox="0 0 100 1000"><rect width="100" height="1000" fill="white"/><rect width="100" height="100" fill="red"/><rect y="900" width="100" height="100" fill="blue"/></svg>')
    const document = makeDocument([{ id: "tall-image", type: "img", url: "underleaf-asset://tall-svg", children: [{ text: "" }] }])
    const service = trackedRenderService()
    const result = await service.render(await requestFor(document, "png", [{ nodeId: "tall-image", assetId: "tall-svg", mimeType: "image/svg+xml", bytes, sha256: createHash("sha256").update(bytes).digest("hex") }]))
    expect(result.pageCount).toBe(1)
    const image = await loadImage(Buffer.from(result.artifact.bytes))
    const canvas = createCanvas(image.width, image.height)
    const context = canvas.getContext("2d")
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let red = 0
    let blue = 0
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset] > 240 && pixels[offset + 1] < 15 && pixels[offset + 2] < 15) red++
      if (pixels[offset] < 15 && pixels[offset + 1] < 15 && pixels[offset + 2] > 240) blue++
    }
    canvas.width = canvas.height = 0
    expect(red).toBeGreaterThan(100)
    expect(blue).toBeGreaterThan(100)
  }, 60_000)

  it("reports layout overflow as block-scoped diagnostics instead of requiring visual inspection", async () => {
    const equation = (id: string, tex: string) => ({ id, type: "equation", texExpression: tex, children: [{ text: "" }] })
    const service = trackedRenderService()

    const clean = await service.render(await requestFor(makeDocument([equation("short", "E = mc^2")]), "pdf"))
    expect(clean.diagnostics.filter(({ code }) => code.startsWith("layout-overflow"))).toEqual([])

    // Display math wider than the text column is LaTeX's overfull hbox.
    const wide = equation("wide", Array.from({ length: 60 }, (_, index) => `x_{${index}}`).join(" + "))
    const result = await service.render(await requestFor(makeDocument([wide]), "pdf"))
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "layout-overflow-equation", severity: "warning", path: ["wide"], message: expect.stringContaining("equation") }),
    ]))
  }, 60_000)

  it("strictly validates render options before render work is queued", () => {
    expect(() => validateRenderOptions("docx", { orientation: "sideways" })).toThrow(/Invalid docx render option/)
    expect(() => validateRenderOptions("docx", { unexpected: true })).toThrow(/Invalid docx render option/)
    expect(() => validateRenderOptions("pdf", { creationTimestamp: 253_402_300_800 })).toThrow(/Invalid pdf render option/)
    expect(() => validateRenderOptions("markdown", { creationTimestamp: 1 })).toThrow(/Invalid markdown render option/)
    expect(() => validateRenderOptions("docx", { orientation: "landscape", margin: "wide" })).not.toThrow()
  })
})
