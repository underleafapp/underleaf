import { describe, it, expect } from "vitest"
import { defaultPdfOptions, getTypstSource } from "./api"

describe("defaultPdfOptions", () => {
  it("has all required defaults", () => {
    expect(defaultPdfOptions.pageNumbers).toBe(true)
    expect(defaultPdfOptions.pageNumberStart).toBe(1)
    expect(defaultPdfOptions.header).toBe(true)
    expect(defaultPdfOptions.footer).toBe(true)
    expect(defaultPdfOptions.syntaxHighlighting).toBe(true)
    expect(defaultPdfOptions.margin).toBe("normal")
    expect(defaultPdfOptions.paperSize).toBe("a4")
  })
})

describe("getTypstSource", () => {
  it("generates source for section block", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello", content: "World" } }] as any
    const result = getTypstSource("Test", blocks)
    expect(result).toContain("= Hello")
    expect(result).toContain("World")
  })

  it("generates source with page setup", () => {
    const result = getTypstSource("My Doc", [])
    expect(result).toContain("#set page(")
    expect(result).toContain("My Doc")
  })

  it("skips disabled blocks", () => {
    const blocks = [
      { id: "1", type: "section", disabled: true, data: { heading: "Hidden", content: "" } },
      { id: "2", type: "section", data: { heading: "Visible", content: "shown" } },
    ] as any
    const result = getTypstSource("T", blocks)
    expect(result).not.toContain("Hidden")
    expect(result).toContain("Visible")
  })

  it("processes group blocks recursively", () => {
    const blocks = [{
      id: "1", type: "group", data: {
        title: "G", blocks: [
          { id: "2", type: "section", data: { heading: "Nested", content: "deep" } },
        ],
      },
    }] as any
    const result = getTypstSource("T", blocks)
    expect(result).toContain("= Nested")
    expect(result).toContain("deep")
  })

  it("strips file and preview from image blocks", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "pic.png", { type: "image/png" }),
        preview: "blob:...", caption: "Pic", width: "100%",
      },
    }] as any
    const result = getTypstSource("T", blocks)
    expect(result).toContain("/images/image1.png")
    expect(result).toContain("Pic")
  })

  it("handles image block without file", () => {
    const blocks = [{
      id: "1", type: "image", data: { preview: "", caption: "", width: "100%" },
    }] as any
    const result = getTypstSource("T", blocks)
    expect(result).not.toContain("_imageId")
  })

  it("passes pdfOptions to renderTemplate", () => {
    const result = getTypstSource("T", [], { margin: "compact" } as any)
    expect(result).toContain("1.5cm")
  })
})
