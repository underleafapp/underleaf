import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { createEntryNode } from "@underleaf/document-core/entry"
import { EntryPreview } from "./entry-element-static"
import { coverWithFrontMatter, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml } from "./print/print-front"

describe("cover block", () => {
  it("prints a cover block with its fields, leaving out the ones left empty", () => {
    const html = renderToStaticMarkup(<EntryPreview entry={{ ...createEntryNode("cover"), title: "Self-Attention", author: "Jane Doe" }} />)
    expect(html).toContain("Self-Attention")
    expect(html).toContain("Jane Doe")
    expect(html).not.toContain("Subject or subtitle")
    expect(renderToStaticMarkup(<EntryPreview entry={createEntryNode("cover")} />)).toContain("Untitled")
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
