import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { FAQ_ITEMS } from "@/components/landing/landing-copy"
import { privacyDocument } from "@/features/legal/privacy-content"
import { termsDocument } from "@/features/legal/terms-content"
import { guides } from "@/lib/help-content"
import { blogPosts } from "@/lib/blog-content"
import { canonicalUrl, HEAD_END, HEAD_START, htmlFileOf, llmsFullTxt, llmsTxt, pageHead, renderPage, robotsTxt, sitemapXml } from "@/site/site-html"
import { helpBlockMarkdown, proseHtmlToMarkdown } from "@/site/site-markdown"
import { isoDate, sitePages, SITE_URL } from "@/site/site-pages"

function legal(document: typeof privacyDocument) {
  return { title: document.title, lastUpdated: document.lastUpdated, markdown: proseHtmlToMarkdown(renderToStaticMarkup(createElement("div", null, document.content))) }
}

const pages = sitePages({ privacy: legal(privacyDocument), terms: legal(termsDocument), version: "0.4.0" })
const template = `<html><head><title>x</title>${HEAD_START}<title>Old</title>${HEAD_END}<script src="/assets/a.js"></script></head><body><div id="root"></div></body></html>`

describe("site pages", () => {
  it("lists the landing, the browser editor, every help guide, every post and the legal pages", () => {
    const paths = pages.map((page) => page.path)
    expect(paths).toEqual(expect.arrayContaining(["/", "/write", "/help", "/blog", "/privacy", "/terms"]))
    for (const guide of guides) expect(paths).toContain(`/help/${guide.slug}`)
    for (const post of blogPosts) expect(paths).toContain(`/blog/${post.slug}`)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it("gives every page its own title and a description search engines show whole", () => {
    expect(new Set(pages.map((page) => page.title)).size).toBe(pages.length)
    for (const page of pages) {
      expect(page.title.length, page.path).toBeLessThanOrEqual(70)
      expect(page.description.length, page.path).toBeGreaterThanOrEqual(40)
      expect(page.description.length, page.path).toBeLessThanOrEqual(170)
      expect(page.markdown.startsWith("# "), page.path).toBe(true)
    }
  })

  it("answers the landing's questions in its FAQ structured data", () => {
    const landing = pages.find((page) => page.path === "/")!
    const graph = landing.jsonLd[0]["@graph"] as Array<Record<string, unknown>>
    const faq = graph.find((node) => node["@type"] === "FAQPage")!
    expect((faq.mainEntity as unknown[]).length).toBe(FAQ_ITEMS.length)
    const app = graph.find((node) => node["@type"] === "SoftwareApplication")!
    expect(app.softwareVersion).toBe("0.4.0")
    expect(app.image).toBe(`${SITE_URL}/opengraph-image.png`)
  })

  it("turns the legal pages into Markdown with their headings, lists and links", () => {
    const privacy = pages.find((page) => page.path === "/privacy")!.markdown
    expect(privacy).toContain("## Your Documents")
    expect(privacy).toMatch(/^- \*\*The desktop app\*\*/m)
    expect(privacy).toContain("](https://github.com/underleafapp/underleaf/issues)")
    expect(privacy).not.toMatch(/<\/?(p|ul|li|strong|a|code|h2)[ >]/)
  })

  it("reads blog dates", () => {
    expect(isoDate("July 26, 2026")).toBe("2026-07-26")
    expect(isoDate("someday")).toBeUndefined()
  })
})

describe("site html", () => {
  it("puts the page's head and its text into the shell", () => {
    const page = pages.find((entry) => entry.path === "/help/command-line")!
    const html = renderPage(template, page, "<h1>Command Line</h1>")
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/help/command-line" />`)
    expect(html).toContain(`<meta property="og:image" content="${SITE_URL}/opengraph-image.png" />`)
    expect(html).toContain('<meta property="og:image:type" content="image/png" />')
    expect(html).toContain('<meta property="og:image:width" content="1200" />')
    expect(html).toContain('<meta property="og:image:height" content="630" />')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).toContain('<meta name="twitter:site" content="@underleafapp" />')
    expect(html).toContain('type="application/ld+json"')
    expect(html).not.toContain("<title>Old</title>")
    expect(html).toContain('<div class="site-static">')
    expect(html).toContain('<script src="/assets/a.js"></script>')
    const post = pages.find((entry) => entry.path === "/blog/underleaf-how-it-works")!
    const postHead = pageHead(post)
    expect(postHead).toContain(`<meta property="article:published_time" content="${post.publishedTime}" />`)
    expect(postHead).toContain(`<meta property="article:modified_time" content="${post.lastModified}" />`)
  })

  it("keeps structured data from closing its script element", () => {
    const page = { ...pages[0], jsonLd: [{ name: "</script><script>alert(1)</script>" }] }
    expect(pageHead(page)).not.toContain("</script><script>")
  })

  it("maps addresses to files Cloudflare Pages serves without the extension", () => {
    expect(htmlFileOf("/")).toBe("index.html")
    expect(htmlFileOf("/help/tips")).toBe("help/tips.html")
    expect(canonicalUrl("/")).toBe(`${SITE_URL}/`)
  })

  it("writes a sitemap, robots.txt and llms.txt that name every page", () => {
    const sitemap = sitemapXml(pages)
    const llms = llmsTxt(pages, [{ slug: "authoring", title: "Authoring", description: "Grammar", markdown: "# Authoring" }])
    for (const page of pages) {
      expect(sitemap).toContain(`<loc>${canonicalUrl(page.path)}</loc>`)
      expect(llms).toContain(`(${SITE_URL}${page.markdownPath})`)
    }
    expect(llms).toMatch(/^# Underleaf\n\n> /)
    expect(llms).toContain("underleaf mcp serve --root")
    expect(llms).toContain(`(${SITE_URL}/docs/authoring.md)`)
    expect(robotsTxt()).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`)
    expect(llmsFullTxt(pages, [])).toContain("## Add the MCP server to an agent")
  })

  it("keeps a Windows path's backslashes in Markdown", () => {
    expect(helpBlockMarkdown({ type: "p", text: "%USERPROFILE%\\.underleaf\\bin" })).toBe("%USERPROFILE%\\\\.underleaf\\bin")
  })
})
