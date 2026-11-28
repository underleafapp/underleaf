import { describe, expect, it } from "vitest"
import { buildPrintCss } from "./print-css"
import { renderPrintHtml } from "./print-document"

describe("print touches", () => {
  it("builds a running header with the title and the current section", () => {
    const css = buildPrintCss({ header: true, headerText: "{title} / {section}", headerSection: true }, { title: "Report", hasCover: false })
    expect(css).toContain(`@top-left { content: "Report" " / " string(ul-section);`)
    expect(css).toContain("@top-right { content: string(ul-section);")
    expect(css).toContain("string-set: ul-section content(text)")
  })

  it("adds a footer text and a watermark as an escaped page background", () => {
    const css = buildPrintCss({ footerText: "Confidential", watermark: "Draft <b>" }, { title: "T", hasCover: false })
    expect(css).toContain(`@bottom-left { content: "Confidential";`)
    expect(css).toMatch(/background: url\("data:image\/svg\+xml,/)
    expect(css).not.toContain("<b>")
  })

  it("runs a full-bleed cover to the paper edge and picks a readable text color", () => {
    const dark = buildPrintCss({ coverFullBleed: true, coverBackground: "#14213d" }, { title: "T", hasCover: true })
    expect(dark).toContain("@page cover { margin: 0mm;")
    expect(dark).toContain("background: #14213d;")
    expect(dark).toContain("color: #ffffff;")
    expect(buildPrintCss({ coverFullBleed: true, coverBackground: "url(x)" }, { title: "T", hasCover: true })).toContain("background: #16181d;")
    expect(buildPrintCss({ coverFullBleed: true }, { title: "T", hasCover: false })).not.toContain("margin: 0mm")
  })

  it("prints links as anchors but drops unsafe schemes", async () => {
    const link = (url: string) => ({ type: "p", id: "p", children: [{ type: "a", url, children: [{ text: "x" }] }] })
    const ok = await renderPrintHtml({ title: "T", content: [link("https://underleaf.xyz")] })
    expect(ok.body).toContain('<a href="https://underleaf.xyz"')
    const bad = await renderPrintHtml({ title: "T", content: [link("javascript:alert(1)")] })
    expect(bad.body).not.toContain("javascript:")
  })
})
