import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"
import { normalizeImportImage } from "./image-codecs"

const fixture = (name: string): Promise<Buffer> => readFile(new URL(`./fixtures/${name}`, import.meta.url))

function bitmap(width: number, height: number, includePixels = true): Uint8Array {
  const rowBytes = Math.ceil(width * 3 / 4) * 4
  const bytes = Buffer.alloc(54 + (includePixels ? rowBytes * height : 0))
  bytes.write("BM", 0)
  bytes.writeUInt32LE(bytes.byteLength, 2)
  bytes.writeUInt32LE(54, 10)
  bytes.writeUInt32LE(40, 14)
  bytes.writeInt32LE(width, 18)
  bytes.writeInt32LE(height, 22)
  bytes.writeUInt16LE(1, 26)
  bytes.writeUInt16LE(24, 28)
  bytes.writeUInt32LE(0, 30)
  bytes.writeUInt32LE(includePixels ? rowBytes * height : 0, 34)
  for (let offset = 54; offset + 2 < bytes.byteLength; offset += 4) {
    bytes[offset] = 196
    bytes[offset + 1] = 116
    bytes[offset + 2] = 28
  }
  return bytes
}

describe("Node import image codecs", () => {
  it.each([
    ["sample.png", "image/png"],
    ["sample.jpg", "image/jpeg"],
    ["sample.gif", "image/gif"],
    ["sample.webp", "image/webp"],
    ["sample.avif", "image/avif"],
    ["sample.tiff", "image/tiff"],
    ["sample.heic", "image/heic"],
  ] as const)("decodes %s to a bounded PNG asset", async (name, mimeType) => {
    const result = await normalizeImportImage(await fixture(name), mimeType)
    expect(result).toMatchObject({ width: 4, height: 3, sourceWidth: 4, sourceHeight: 3 })
    expect(result.bytes.subarray(0, 8)).toEqual(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]))
    expect(result.bytes.byteLength).toBeLessThan(25 * 1024 * 1024)
  })

  it("encodes HEIC as JPEG when asked, and keeps other formats PNG", async () => {
    const heic = await normalizeImportImage(await fixture("sample.heic"), "image/heic", { heicOutput: "jpeg" })
    expect(heic).toMatchObject({ mimeType: "image/jpeg", width: 4, height: 3 })
    expect(heic.bytes.subarray(0, 3)).toEqual(Uint8Array.from([0xff, 0xd8, 0xff]))
    const png = await normalizeImportImage(await fixture("sample.png"), "image/png", { heicOutput: "jpeg" })
    expect(png.mimeType).toBe("image/png")
  })

  it("decodes BMP without the raster library's unsupported input formats", async () => {
    const result = await normalizeImportImage(bitmap(2, 3), "image/bmp")
    expect(result).toMatchObject({ width: 2, height: 3, sourceWidth: 2, sourceHeight: 3 })
    expect(result.bytes.subarray(0, 4)).toEqual(Uint8Array.from([137, 80, 78, 71]))
  })

  it("rejects mismatched, corrupt, active, and oversized image inputs before storing assets", async () => {
    await expect(normalizeImportImage(await fixture("sample.png"), "image/jpeg")).rejects.toMatchObject({ code: "INVALID_INPUT" })
    await expect(normalizeImportImage(new Uint8Array([1, 2, 3]), "image/heic")).rejects.toMatchObject({ code: "INVALID_INPUT" })
    await expect(normalizeImportImage(bitmap(100_000, 100_000, false), "image/bmp")).rejects.toMatchObject({ code: "INVALID_INPUT" })
    await expect(normalizeImportImage(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      "image/svg+xml",
    )).rejects.toMatchObject({ code: "INVALID_INPUT" })
  })
})
