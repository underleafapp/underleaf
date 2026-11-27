import { describe, expect, it } from "vitest"
import { samplePaper } from "../underleaf-md-sample.test-data"
import { renderEmailHtml, renderPublished, renderSlidesHtml, renderWebPage } from "./publish-html"

const document = (publishing = {}) => ({ title: "Sample paper", content: samplePaper().filter((node) => (node as { id?: string }).id !== "fig-arch"), publishing })

describe("publish outputs", () => {
  it("renders a responsive web page with an outline and the theme", async () => {
    const { html, title } = await renderWebPage(document({ theme: "midnight" }))
    expect(title).toBe("Sample paper")
    expect(html).toContain('name="viewport"')
    expect(html).toContain('class="ul-outline"')
    expect(html).toContain('href="#block-sec-method"')
    expect(html).toContain("--ul-bg")
    expect(html).toContain('name="color-scheme" content="dark"')
  })

  it("renders a slide deck shell that splits at runtime", async () => {
    const { html } = await renderSlidesHtml(document())
    expect(html).toContain("ul-deck-source")
    expect(html).toContain("@page { size: 1280px 720px")
    expect(html).toContain("ArrowRight")
  })

  it("renders email as inline-styled nested tables without scripts or classes", async () => {
    const { html, notes } = await renderEmailHtml(document())
    expect(html).toContain('width="600"')
    expect(html).not.toContain("<script")
    expect(html).toMatch(/<h2[^>]*style="[^"]*font-size/)
    expect(html).not.toMatch(/style="[^"]*"[^>]*style=/)
    expect(notes.map((note) => note.code)).toContain("email-visuals-not-rasterized")
  })

  it("dispatches by kind", async () => {
    expect((await renderPublished("web", document())).html).toContain("ul-doc")
  })
})
