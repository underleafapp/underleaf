import { describe, expect, it } from "vitest"
import { detectImportKind, HOME_IMPORT_ACCEPT, IMPORT_REGISTRY } from "./import-registry"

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

  it.each([
    ["REPORT.PDF", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf"],
    ["report.docx", "application/pdf", "docx"],
    ["report", "application/pdf", "pdf"],
    ["photo.PNG", "", "image"],
    ["notes.unknown", "application/octet-stream", "text"],
  ] as const)("uses extension precedence and safe fallbacks for %s", (name, type, kind) => {
    expect(detectImportKind(file(name, type))).toBe(kind)
  })

  it("derives picker acceptance from every registered adapter", () => {
    for (const adapter of IMPORT_REGISTRY) {
      for (const accepted of adapter.acceptedExtensions) {
        expect(HOME_IMPORT_ACCEPT.split(",")).toContain(accepted.includes("*") ? accepted : `.${accepted}`)
      }
    }
    expect(HOME_IMPORT_ACCEPT).toContain(".typ")
    expect(HOME_IMPORT_ACCEPT).toContain("image/*")
  })
})
