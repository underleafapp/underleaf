import { describe, expect, it } from "vitest"
import { detectImportKind, HOME_IMPORT_ACCEPT } from "./import-registry"

function file(name: string, type = "text/plain") {
  return new File(["content"], name, { type })
}

describe("document import registry", () => {
  it.each([
    ["notes.underleaf", "underleaf"],
    ["notes.md", "markdown"],
    ["notes.markdown", "markdown"],
    ["notes.html", "html"],
    ["scan.pdf", "pdf"],
    ["report.docx", "docx"],
    ["main.ts", "code"],
    ["photo.png", "image"],
    ["notes.txt", "text"],
  ] as const)("detects %s as %s", (name, kind) => {
    const type = name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".png") ? "image/png" : "text/plain"
    expect(detectImportKind(file(name, type))).toBe(kind)
  })

  it("falls back to text for an unknown extension", () => {
    expect(detectImportKind(file("notes.unknown"))).toBe("text")
    expect(HOME_IMPORT_ACCEPT).toContain(".underleaf")
  })
})
