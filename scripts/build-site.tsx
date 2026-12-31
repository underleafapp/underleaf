/**
 * After `vite build`: gives every public page of underleaf.xyz its own HTML file with its
 * title, description, canonical address, link previews and structured data, plus the
 * page's text for crawlers that run no JavaScript; writes a Markdown copy of each page,
 * the agent guides under /docs, sitemap.xml, robots.txt, llms.txt and llms-full.txt.
 * Page data: src/site/site-pages.ts. Run: `bun scripts/build-site.tsx [dist]`.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { privacyDocument } from "@/features/legal/privacy-content"
import { termsDocument } from "@/features/legal/terms-content"
import { proseHtmlToMarkdown } from "@/site/site-markdown"
import { htmlFileOf, llmsFullTxt, llmsTxt, renderPage, robotsTxt, sitemapXml, type AgentGuide } from "@/site/site-html"
import { sitePages, SITE_URL } from "@/site/site-pages"

const HEADERS_MARK = "# Written by scripts/build-site.tsx"
const root = path.resolve(import.meta.dir, "..")
const dist = path.resolve(process.argv[2] ?? path.join(root, "dist"))

function write(relative: string, content: string) {
  const file = path.join(dist, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function markdownToHtml(markdown: string): string {
  return renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>)
}

function legal(document: typeof privacyDocument) {
  return { title: document.title, lastUpdated: document.lastUpdated, markdown: proseHtmlToMarkdown(renderToStaticMarkup(<>{document.content}</>)) }
}

/** The guides the MCP server offers as underleaf://guide/* resources, published for agents that are not connected yet. */
function agentGuides(): AgentGuide[] {
  const resources = JSON.parse(readFileSync(path.join(root, "crates/underleaf-mcp/assets/resources.json"), "utf8")) as Array<{ uri: string; description: string; contents: Array<{ text: string }> }>
  const published: Record<string, { slug: string; title: string }> = {
    "underleaf://guide/academic": { slug: "authoring", title: "Authoring guide (Underleaf Markdown)" },
    "underleaf://guide/visuals": { slug: "visuals", title: "Charts, graphs, drawings and diagrams" },
    "underleaf://guide/operations": { slug: "operations", title: "Operations guide (MCP tools)" },
  }
  return resources.flatMap((resource) => {
    const entry = published[resource.uri]
    const text = resource.contents[0]?.text
    if (!entry || !text) return []
    const note = `> The Underleaf MCP server's \`${resource.uri}\` resource. Install Underleaf and connect the MCP server first: ${SITE_URL}/help/command-line.md`
    return [{ ...entry, description: resource.description, markdown: `${note}\n\n${text.trim()}` }]
  })
}

// index.html as Vite wrote it; app.html keeps a copy, so the script can run again on its own output.
const built = readFileSync(path.join(dist, "index.html"), "utf8")
const template = built.includes('<div class="site-static">') ? readFileSync(path.join(dist, "app.html"), "utf8") : built
// The desktop app serves the bare shell (apps/desktop/src/protocol.ts): no website head or text.
write("app.html", template)

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version?: string }
const pages = sitePages({ privacy: legal(privacyDocument), terms: legal(termsDocument), version: pkg.version })
const guides = agentGuides()

// Latin subsets of the website's text face (Geist) and the landing's headline face (EB Garamond).
const assets = readdirSync(path.join(dist, "assets"))
const font = (prefix: string) => assets.filter((file) => file.startsWith(prefix) && file.endsWith(".woff2")).map((file) => `/assets/${file}`)
const textFont = font("geist-latin-wght-normal-")
const headlineFont = font("eb-garamond-latin-wght-normal-")

for (const page of pages) {
  const preload = page.path === "/" ? [...headlineFont, ...textFont] : textFont
  write(htmlFileOf(page.path), renderPage(template, page, markdownToHtml(page.markdown), preload))
  write(page.markdownPath.slice(1), `${page.markdown}\n`)
}
for (const guide of guides) write(`docs/${guide.slug}.md`, `${guide.markdown}\n`)

write("sitemap.xml", sitemapXml(pages))
write("robots.txt", robotsTxt())
write("llms.txt", llmsTxt(pages, guides))
write("llms-full.txt", llmsFullTxt(pages, guides))

// Markdown is served as Markdown, and agents may cache the text files for a while.
const markdownFiles = [...pages.map((page) => page.markdownPath), ...guides.map((guide) => `/docs/${guide.slug}.md`)]
const headers = [
  ...markdownFiles.map((file) => `${file}\n  Content-Type: text/markdown; charset=utf-8`),
  "/llms.txt\n  Content-Type: text/plain; charset=utf-8",
  "/llms-full.txt\n  Content-Type: text/plain; charset=utf-8",
]
const headersFile = path.join(dist, "_headers")
const ownHeaders = readFileSync(headersFile, "utf8").split(HEADERS_MARK)[0].trimEnd()
writeFileSync(headersFile, `${ownHeaders}\n${HEADERS_MARK}\n${headers.join("\n")}\n`)

console.log(`site: ${pages.length} pages, ${guides.length} agent guides, sitemap, robots.txt, llms.txt, llms-full.txt`)
