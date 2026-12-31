/**
 * The per-page HTML, sitemap, robots.txt and llms.txt that `scripts/build-site.tsx` writes
 * into `dist/` after the Vite build. Pure string functions, so they are tested without a build.
 */
import escapeHtml from "escape-html"
import { AGENT_CLI_INSTALL_PROMPT } from "@/lib/install-cli-commands"
import { GITHUB_URL, INSTALL_MARKDOWN, RELEASES_URL, SITE_NAME, SITE_URL, SOCIAL_IMAGE, SUMMARY, TAGLINE, TWITTER_HANDLE, type SitePage } from "@/site/site-pages"

export { escapeHtml }

export const HEAD_START = "<!-- site-head -->"
export const HEAD_END = "<!-- /site-head -->"
const ROOT = '<div id="root"></div>'

export function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`
}

/** JSON in a script element: "<" must never close it. */
function jsonScript(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`
}

/** Title, description, canonical, link previews, the Markdown copy and structured data for one page. */
export function pageHead(page: SitePage): string {
  const url = canonicalUrl(page.path)
  const meta = (attribute: "name" | "property", key: string, value: string) => `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`
  const lines = [
    `<title>${escapeHtml(page.title)}</title>`,
    meta("name", "description", page.description),
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" type="text/markdown" href="${SITE_URL}${page.markdownPath}" title="${escapeHtml(page.title)} (Markdown)" />`,
    meta("name", "robots", "index, follow, max-image-preview:large"),
    meta("property", "og:site_name", SITE_NAME),
    meta("property", "og:type", page.ogType),
    meta("property", "og:url", url),
    meta("property", "og:title", page.title),
    meta("property", "og:description", page.description),
    meta("property", "og:image", SOCIAL_IMAGE.url),
    meta("property", "og:image:type", SOCIAL_IMAGE.type),
    meta("property", "og:image:width", String(SOCIAL_IMAGE.width)),
    meta("property", "og:image:height", String(SOCIAL_IMAGE.height)),
    meta("property", "og:image:alt", SOCIAL_IMAGE.alt),
    meta("property", "og:locale", "en_US"),
    ...(page.publishedTime ? [meta("property", "article:published_time", page.publishedTime)] : []),
    ...(page.ogType === "article" && page.lastModified ? [meta("property", "article:modified_time", page.lastModified)] : []),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:site", TWITTER_HANDLE),
    meta("name", "twitter:title", page.title),
    meta("name", "twitter:description", page.description),
    meta("name", "twitter:image", SOCIAL_IMAGE.url),
    meta("name", "twitter:image:alt", SOCIAL_IMAGE.alt),
    ...page.jsonLd.map(jsonScript),
  ]
  return lines.join("\n    ")
}

const NAV: ReadonlyArray<[string, string]> = [
  ["Underleaf", "/"],
  ["Write in your browser", "/write"],
  ["Help", "/help"],
  ["Command line and MCP", "/help/command-line"],
  ["Blog", "/blog"],
  ["Download", RELEASES_URL],
  ["GitHub", GITHUB_URL],
]

const FOOTER: ReadonlyArray<[string, string]> = [
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
  ["llms.txt", "/llms.txt"],
]

/**
 * The page's text for readers that run no JavaScript (search and AI crawlers, link
 * readers). The inline script in index.html adds `has-js` to <html> before anything is
 * painted, and that hides it; the app then replaces it with the real page.
 */
export function staticBody(page: SitePage, bodyHtml: string): string {
  const links = (items: ReadonlyArray<[string, string]>) => items.map(([label, href]) => `<a href="${href}">${escapeHtml(label)}</a>`).join(" · ")
  return [
    '<div id="root"><div class="site-static">',
    `<header><nav>${links(NAV)}</nav></header>`,
    `<main>${bodyHtml}</main>`,
    `<footer><p>${links(FOOTER)} · <a href="${page.markdownPath}">This page as Markdown</a></p></footer>`,
    "</div></div>",
  ].join("\n")
}

/** index.html with this page's head and static text in place of the shared ones. */
export function renderPage(template: string, page: SitePage, bodyHtml: string, preloadFonts: string[] = []): string {
  const start = template.indexOf(HEAD_START)
  const end = template.indexOf(HEAD_END)
  if (start < 0 || end < start) throw new Error(`index.html has no ${HEAD_START} … ${HEAD_END} block`)
  if (!template.includes(ROOT)) throw new Error(`index.html has no ${ROOT}`)
  // The fonts the first screen is set in, fetched with the HTML instead of after the CSS (largest paint, no late swap).
  const fonts = preloadFonts.map((href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin />`)
  const head = `${HEAD_START}\n    ${[...fonts, pageHead(page)].join("\n    ")}\n    `
  return (template.slice(0, start) + head + template.slice(end)).replace(ROOT, () => staticBody(page, bodyHtml))
}

/** Where a page's HTML goes in dist: Cloudflare's static assets serve `blog/x.html` at `/blog/x`. */
export function htmlFileOf(path: string): string {
  return path === "/" ? "index.html" : `${path.slice(1)}.html`
}

export function sitemapXml(pages: SitePage[]): string {
  const entries = pages.map((page) => [
    "  <url>",
    `    <loc>${canonicalUrl(page.path)}</loc>`,
    ...(page.lastModified ? [`    <lastmod>${page.lastModified}</lastmod>`] : []),
    "  </url>",
  ].join("\n"))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`
}

export function robotsTxt(): string {
  return [
    "# Search engines and AI crawlers are welcome. Agents: start at /llms.txt.",
    "User-agent: *",
    "Allow: /",
    // Pages of the desktop app, never linked from the website.
    "Disallow: /live/",
    "Disallow: /settings",
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n")
}

export interface AgentGuide {
  /** Served at /docs/<slug>.md. */
  slug: string
  title: string
  description: string
  markdown: string
}

const SECTIONS: ReadonlyArray<SitePage["section"]> = ["Product", "Help", "Blog", "Legal"]

/** llms.txt (llmstxt.org): what Underleaf is and where the Markdown copies are. */
export function llmsTxt(pages: SitePage[], agentGuides: AgentGuide[]): string {
  const link = (title: string, href: string, description: string) => `- [${title}](${SITE_URL}${href}): ${description}`
  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${SUMMARY}`,
    "",
    `${TAGLINE} Underleaf is a desktop app (Electron, with a Rust engine) whose documents are \`.underleaf\` files (JSON) on your computer. Agents edit them through the Underleaf MCP server or the \`underleaf\` command line, writing Underleaf Markdown. PDFs are printed by the app's Chromium, also headless: \`underleaf export paper.underleaf\` or the MCP action \`underleaf_document\` \`export_pdf\` (with only the command line installed, the first export downloads the app once). Every page below is also available as Markdown at the same address with \`.md\` added (\`/index.md\` for the home page); \`/llms-full.txt\` holds all of them in one file.`,
    "",
    "## Install",
    "",
    INSTALL_MARKDOWN,
    "",
    `Releases: ${RELEASES_URL}. Source: ${GITHUB_URL} (GPL-3.0).`,
    "",
    "## Connect an agent (MCP)",
    "",
    "The install puts the `underleaf` command in `~/.underleaf/bin`; `install-cli.sh` / `install-cli.ps1` install only the command line, without the app. Register a stdio MCP server named `underleaf` with the command `underleaf mcp serve --root <folder with your documents>`, for example:",
    "",
    "```sh",
    "claude mcp add --scope user underleaf -- underleaf mcp serve --root ~/Documents",
    "codex mcp add underleaf -- underleaf mcp serve --root ~/Documents",
    "```",
    "",
    "Then make a PDF of any document, exactly as the app's Export prints it: `underleaf export paper.underleaf --out paper.pdf`, or the MCP action `underleaf_document` `export_pdf`.",
    "",
    "To give someone a browser link, use the MCP action `underleaf_document` `share` or the command `underleaf share paper.underleaf`. Sign in once to publish. Readers can open the continuous copy without signing in.",
    "To show the person a document, or let them edit it, serve the full editor at a local address: the MCP action `underleaf_document` `open` returns `editorUrl` (live while the server runs), and `underleaf open paper.underleaf` does the same from a terminal. Open it in your app's built-in browser or give the person the link; their edits save to the file and your writes show there at once.",
    "",
    "Or paste this prompt into any agent that can run commands or edit its own settings; it installs the command line (no app) and connects itself:",
    "",
    ...AGENT_CLI_INSTALL_PROMPT.split("\n").map((line) => `> ${line}`),
    "",
    "## Docs for agents",
    "",
    ...agentGuides.map((guide) => link(guide.title, `/docs/${guide.slug}.md`, guide.description)),
  ]
  for (const section of SECTIONS) {
    const inSection = pages.filter((page) => page.section === section)
    if (inSection.length === 0) continue
    lines.push("", `## ${section === "Legal" ? "Optional" : section}`, "")
    for (const page of inSection) lines.push(link(page.path === "/" ? "Home" : page.title.replace(/ · Underleaf( Help)?$/, ""), page.markdownPath, page.description))
  }
  return `${lines.join("\n")}\n`
}

/** Every page and agent guide in one Markdown file. */
export function llmsFullTxt(pages: SitePage[], agentGuides: AgentGuide[]): string {
  const parts = [
    `# ${SITE_NAME}\n\n> ${SUMMARY}`,
    ...pages.map((page) => `<!-- ${canonicalUrl(page.path)} -->\n\n${page.markdown}`),
    ...agentGuides.map((guide) => `<!-- ${SITE_URL}/docs/${guide.slug}.md -->\n\n${guide.markdown}`),
  ]
  return `${parts.join("\n\n---\n\n")}\n`
}
