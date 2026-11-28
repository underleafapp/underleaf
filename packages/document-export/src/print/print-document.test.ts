import { describe, expect, it } from "vitest"
import { renderPrintHtml } from "./print-document"
import { getContentArea, printPageGeometry } from "../page-geometry"

describe("renderPrintHtml", () => {
  it("prints a toggle expanded, with its title and body", async () => {
    const { html } = await renderPrintHtml({
      title: "Toggles",
      content: [
        { id: "tg", type: "toggle", title: "More details", children: [{ id: "tg-p", type: "p", children: [{ text: "Toggle body" }] }] },
      ],
    } as never)
    expect(html).toContain("More details")
    expect(html).toContain("Toggle body")
    expect(html).not.toMatch(/<details\b/)
  })

  it("draws an image with no stored width across the text width, as the editor does", async () => {
    const { html } = await renderPrintHtml({
      title: "Images",
      content: [
        { id: "im", type: "img", url: "https://example.com/a.png", children: [{ text: "" }] },
      ],
    } as never)
    expect(html).toMatch(/<img[^>]*src="https:\/\/example.com\/a.png"[^>]*style="width:100%"/)
  })
})

describe("page geometry", () => {
  it("shares one paper and margin table with the print stylesheet", () => {
    expect(printPageGeometry({ paperSize: "us-letter", margin: "wide" })).toEqual({ widthMm: 215.9, heightMm: 279.4, marginMm: 35 })
    expect(printPageGeometry({ paperSize: "unknown" })).toEqual({ widthMm: 210, heightMm: 297, marginMm: 25 })
    expect(getContentArea({ paperSize: "a4", margin: "compact" })).toEqual({ width: 180, height: 267 })
  })
})
