import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ENTRY_KIND_DEFINITIONS, ENTRY_KINDS, createEntryNode } from "@underleaf/document-core/entry"
import { EntryPreview } from "./entry-element-static"
import { cleanNumberText, contactHref, formatAmount, invoiceTotals, parseAmount } from "./entry-pages"
import { coverWithFrontMatter, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml } from "./print/print-front"

describe("whole-page record blocks", () => {
  it("works out an invoice's subtotal, tax and total from its line items", () => {
    const totals = invoiceTotals({ taxRate: "10", items: [{ quantity: "2", price: "1,200.50" }, { price: "99" }, { description: "note only" }] })
    expect(totals).toEqual({ subtotal: 2500, tax: 250, total: 2750, rate: 10 })
    expect(formatAmount(2750, "$")).toBe("$2,750.00")
  })

  it("drops everything but a plain number typed into a numeric field", () => {
    expect(cleanNumberText("-50abc")).toBe("50")
    expect(cleanNumberText("7.5.2")).toBe("7.52")
    expect(cleanNumberText("abc")).toBe("")
    expect(cleanNumberText("12,50")).toBe("12.50")
    expect(cleanNumberText("1.234,56")).toBe("1234.56")
    expect(cleanNumberText("1,234.56")).toBe("1234.56")
  })

  it("reads amounts written with either decimal separator, in scientific notation, or negative in parentheses", () => {
    expect(parseAmount("12,50")).toBe(12.5)
    expect(parseAmount("€1.234,56")).toBe(1234.56)
    expect(parseAmount("$1,234.56")).toBe(1234.56)
    expect(parseAmount("1,234")).toBe(1234)
    expect(parseAmount("1e3")).toBe(1000)
    expect(parseAmount("(100)")).toBe(-100)
    expect(parseAmount("-5")).toBe(-5)
    expect(parseAmount("1 234,5")).toBe(1234.5)
    expect(parseAmount("abc")).toBe(0)
  })

  it("links an email and a web address on a resume, but not a phone number", () => {
    expect(contactHref("jane@example.com", "")).toBe("mailto:jane@example.com")
    expect(contactHref("github.com/jane", "")).toBe("https://github.com/jane")
    expect(contactHref("555-123-4567", "")).toBe("")
    expect(contactHref("Portfolio", "https://jane.dev")).toBe("https://jane.dev")
    expect(contactHref("Notes", "file:///etc/passwd")).toBe("")
    expect(contactHref("Open", "underleaf://localhost/x")).toBe("")
  })

  it("prints a cover block with its fields, leaving out the ones left empty", () => {
    const html = renderToStaticMarkup(<EntryPreview entry={{ ...createEntryNode("cover"), title: "Self-Attention", author: "Jane Doe" }} />)
    expect(html).toContain("Self-Attention")
    expect(html).toContain("Jane Doe")
    expect(html).not.toContain("Subject or subtitle")
    expect(renderToStaticMarkup(<EntryPreview entry={createEntryNode("cover")} />)).toContain("Untitled")
  })

  it("prints a resume and an invoice without placeholders or edit controls", () => {
    const resume = renderToStaticMarkup(<EntryPreview entry={ENTRY_KIND_DEFINITIONS.resume.example} />)
    expect(resume).toContain("Jane Doe")
    expect(resume).toContain('href="mailto:jane@example.com"')
    expect(resume).not.toContain("data-edit")
    const invoice = renderToStaticMarkup(<EntryPreview entry={ENTRY_KIND_DEFINITIONS.invoice.example} />)
    expect(invoice).toContain("$2,640.00")
    expect(invoice).toContain("$264.00")
    expect(invoice).toContain("$2,904.00")
    // A new, empty block prints nothing it was not given.
    expect(renderToStaticMarkup(<EntryPreview entry={createEntryNode("invoice")} />)).not.toContain("Item or service")
  })

  it("has no resume-only records left", () => {
    expect(ENTRY_KINDS).not.toContain("experience")
    expect(ENTRY_KINDS).toContain("resume")
  })
})

describe("cover page", () => {
  const cover = { enabled: true, title: "Report", author: "Jane", variant: "minimal" as const }

  it("marks every field, empty ones too, only for the editor", () => {
    const editable = renderCoverHtml(cover, undefined, { editable: true })
    expect(editable).toContain('data-cover-field="title"')
    // An empty field is kept for typing into and marked, so the page view can leave it out as print does.
    expect(editable).toContain('data-cover-field="college" data-placeholder="University or organization" data-empty-part></div>')
    const print = renderCoverHtml(cover)
    expect(print).not.toContain("data-cover-field")
    expect(print).not.toContain("ul-cover-college")
  })

  it("draws a logo above the title in every layout, and only a safe image data URL", () => {
    const logo = "data:image/png;base64,iVBORw0KGgo="
    for (const variant of ["centered", "minimal", "academic"] as const) {
      const html = renderCoverHtml({ ...cover, variant, logo })
      expect(html).toContain(`<img class="ul-cover-logo" src="${logo}" alt="">`)
      expect(html.indexOf("ul-cover-logo")).toBeLessThan(html.indexOf("ul-cover-title"))
    }
    expect(renderCoverHtml({ ...cover, logo }, undefined, { editable: true })).toContain("data-cover-logo")
    expect(renderCoverHtml(cover)).not.toContain("ul-cover-logo")
    for (const unsafe of ['https://example.com/logo.png', 'data:text/html;base64,PHA+', 'data:image/png;base64,AA" onerror="x']) {
      expect(normalizeCoverPageConfig({ logo: unsafe })).toEqual({})
      expect(renderCoverHtml({ ...cover, logo: unsafe })).not.toContain("<img")
    }
  })
})

describe("the title block under the older cover setting", () => {
  const front = { title: "Report", authors: [{ name: "Ada" }], affiliations: ["Acme"], abstract: "What we found.", keywords: ["one"] }

  it("leaves the title and authors to the cover and keeps the abstract", () => {
    const html = renderFrontMatterHtml(front, { afterCover: true })
    expect(html).not.toContain("ul-front-title")
    expect(html).not.toContain("Ada")
    expect(html).toContain("What we found.")
    expect(html).toContain("one")
    expect(renderFrontMatterHtml({ title: "Report" }, { afterCover: true })).toBe("")
    expect(renderFrontMatterHtml(front)).toContain("ul-front-title")
  })

  it("puts the affiliations on the cover", () => {
    expect(coverWithFrontMatter({ enabled: true }, front)?.college).toBe("Acme")
    expect(coverWithFrontMatter({ enabled: true, college: "Own" }, front)?.college).toBe("Own")
  })
})
