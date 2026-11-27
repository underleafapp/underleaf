import { describe, expect, it } from "vitest"
import { RuntimeError } from "../errors"
import { validateImportSource } from "./source"

const text = new TextEncoder().encode("source")

describe("runtime import source dispatch", () => {
  it.each([
    ["notes.md", "text/markdown", "markdown"],
    ["page.html", "text/html", "html"],
    ["sample.rs", "text/plain", "code"],
    ["sample.txt", "text/plain", "text"],
    ["photo.png", "image/png", "image"],
    ["export.underleaf", "application/json", "native"],
  ] as const)("dispatches %s to its shared import format", (fileName, mimeType, format) => {
    expect(validateImportSource({ fileName, mimeType, bytes: text }).format).toBe(format)
  })

  it("copies source bytes so a caller cannot mutate a pending review", () => {
    const bytes = Uint8Array.from(text)
    const validated = validateImportSource({ fileName: "notes.txt", mimeType: "text/plain", bytes })
    bytes[0] = 0
    expect(validated.bytes).toEqual(text)
  })

  it("rejects MIME types that do not agree with the selected extension", () => {
    expect(() => validateImportSource({ fileName: "notes.html", mimeType: "image/png", bytes: text }))
      .toThrowError(RuntimeError)
    expect(() => validateImportSource({ fileName: "photo.png", mimeType: "image/svg+xml", bytes: text }))
      .toThrowError(RuntimeError)
  })

  it("accepts app-supported image MIME fallback without an extension", () => {
    expect(validateImportSource({ fileName: "photo", mimeType: "image/webp", bytes: text })).toMatchObject({
      format: "image",
      mimeType: "image/webp",
    })
  })
})
