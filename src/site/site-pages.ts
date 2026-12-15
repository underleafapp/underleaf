/**
 * Every public page of underleaf.xyz with what search engines, link previews and agents
 * should know about it: title, description, structured data and a Markdown copy.
 * `scripts/build-site.tsx` turns this into per-page HTML, `.md` files, sitemap.xml,
 * llms.txt and llms-full.txt after the Vite build.
 */
import { FAQ_ITEMS, PROMISES } from "@/components/landing/landing-copy"
import { blogPosts } from "@/lib/blog-content"
import { guideContent, guides } from "@/lib/help-content"
import { blogPostMarkdown, helpGuideMarkdown } from "@/site/site-markdown"

export const SITE_URL = "https://underleaf.xyz"
export const SITE_NAME = "Underleaf"
export const GITHUB_URL = "https://github.com/underleafapp/underleaf"
export const RELEASES_URL = `${GITHUB_URL}/releases/latest`
export const SOCIAL_IMAGE = { url: `${SITE_URL}/underleafthumb.jpg`, width: 1200, height: 712, alt: "The Underleaf editor with a finished page and the Agent panel" }

export const TAGLINE = "Let your agent write it. Get a finished page."
export const SUMMARY = "Underleaf is a free, open source document editor for Mac, Windows and Linux. Your own AI (Claude, Codex, Antigravity or OpenCode) does the writing, and every page comes out ready to print as a PDF. No account; documents are files on your computer."

export type JsonLd = Record<string, unknown>

export interface SitePage {
  /** The page's path, without a trailing slash ("/" for the landing). */
  path: string
  /** The `<title>`, at most about 60 characters. */
  title: string
  /** The meta description, about 150 characters. */
  description: string
  /** The page as Markdown, served at `markdownPath` and shown to crawlers that run no JavaScript. */
  markdown: string
  /** Where the Markdown copy is served. */
  markdownPath: string
  ogType: "website" | "article"
  /** ISO date of the last change, for the sitemap. */
  lastModified?: string
  publishedTime?: string
  jsonLd: JsonLd[]
  /** Listed in llms.txt under this heading. */
  section: "Product" | "Help" | "Blog" | "Legal"
}

export const INSTALL_MARKDOWN = [
  "```sh",
  "# macOS and Linux",
  "curl -fsSL https://underleaf.xyz/install.sh | sh",
  "# Windows (PowerShell)",
  "powershell -c \"irm https://underleaf.xyz/install.ps1 | iex\"",
  "# Only the command line and MCP server, without the app",
  "curl -fsSL https://underleaf.xyz/install-cli.sh | sh",
  "powershell -c \"irm https://underleaf.xyz/install-cli.ps1 | iex\"",
  "```",
].join("\n")

const LANDING_FEATURES: ReadonlyArray<[string, string]> = [
  ["Set like a journal page", "Numbered, cross-referenced and set like a journal page, whether you write them or your AI does."],
  ["Use the AI you already pay for", "Pick Claude, Codex, Antigravity or OpenCode the first time you open Underleaf. It installs the ones you choose and signs you in."],
  ["Write alongside your agent", "Watch its edits land on the page as it makes them, and keep typing while it works."],
  ["Type Markdown, get the page", "Markdown becomes the finished page as you type or paste it. Your agent writes the same Markdown, so you both work on the same text."],
  ["Every version, kept", "Every change, yours or your agent's, is saved. Go back to any version in one click."],
  ["Change the whole look at once", "Pick a typeface, a color and a layout in the side panel, and every page follows."],
  ["The page on screen is the PDF", "The editor and the PDF come from the same layout, so what you see is exactly what prints."],
  ["Bring it in, take it out", "Paste Markdown, drop in images, import a BibTeX library or an Underleaf file. Take out a PDF, or the file itself with its images."],
]

function landingMarkdown(): string {
  return [
    `# ${TAGLINE}`,
    "A document editor for Mac, Windows and Linux. Your AI does the writing, and every page comes out ready to print.",
    "Free and open source · No account",
    "## Install",
    INSTALL_MARKDOWN,
    `Or download the app from [GitHub releases](${RELEASES_URL}), or [try the editor in your browser](${SITE_URL}/write).`,
    "## Why Underleaf",
    PROMISES.map((promise) => `- **${promise.title}.** ${promise.body}`).join("\n"),
    "## Features",
    LANDING_FEATURES.map(([title, body]) => `- **${title}.** ${body}`).join("\n"),
    "## For AI agents",
    `Underleaf ships an MCP server and a command line, so any agent can read and edit Underleaf documents. See [Command Line and MCP](${SITE_URL}/help/command-line.md) and [llms.txt](${SITE_URL}/llms.txt).`,
    "## Questions",
    FAQ_ITEMS.map((item) => `### ${item.question}\n\n${item.answer}`).join("\n\n"),
    "Anything else? Write to support@underleaf.xyz.",
  ].join("\n\n")
}

const ORGANIZATION: JsonLd = {
  "@type": "Organization",
  "@id": `${SITE_URL}/#organization`,
  name: SITE_NAME,
  url: SITE_URL,
  logo: `${SITE_URL}/underleaf-app-icon-512.png`,
  email: "support@underleaf.xyz",
  sameAs: [GITHUB_URL],
}

const WEBSITE: JsonLd = {
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: SITE_NAME,
  url: SITE_URL,
  description: SUMMARY,
  publisher: { "@id": `${SITE_URL}/#organization` },
  inLanguage: "en",
}

const APPLICATION: JsonLd = {
  "@type": "SoftwareApplication",
  "@id": `${SITE_URL}/#app`,
  name: SITE_NAME,
  description: SUMMARY,
  url: SITE_URL,
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "Document editor",
  operatingSystem: "macOS, Windows, Linux",
  downloadUrl: RELEASES_URL,
  installUrl: `${SITE_URL}/install.sh`,
  image: SOCIAL_IMAGE.url,
  screenshot: SOCIAL_IMAGE.url,
  license: "https://www.gnu.org/licenses/gpl-3.0.html",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@id": `${SITE_URL}/#organization` },
  featureList: LANDING_FEATURES.map(([title]) => title),
}

function graph(...nodes: JsonLd[]): JsonLd[] {
  return [{ "@context": "https://schema.org", "@graph": nodes }]
}

function breadcrumbs(...trail: Array<[string, string]>): JsonLd {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, path], index) => ({ "@type": "ListItem", position: index + 1, name, item: `${SITE_URL}${path}` })),
  }
}

function markdownPathOf(path: string): string {
  return path === "/" ? "/index.md" : `${path}.md`
}

/** "July 26, 2026" → "2026-07-26". */
export function isoDate(text: string): string | undefined {
  const time = Date.parse(`${text} 12:00 UTC`)
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().slice(0, 10)
}

function legalPage(path: string, title: string, description: string, markdown: string, lastUpdated: string): SitePage {
  return {
    path,
    title: `${title} · Underleaf`,
    description,
    markdown: `# ${title}\n\n_Last updated: ${lastUpdated}_\n\n${markdown}`,
    markdownPath: markdownPathOf(path),
    ogType: "website",
    lastModified: isoDate(lastUpdated),
    jsonLd: graph({ "@type": "WebPage", name: title, url: `${SITE_URL}${path}`, isPartOf: { "@id": `${SITE_URL}/#website` } }, breadcrumbs([SITE_NAME, "/"], [title, path])),
    section: "Legal",
  }
}

export interface LegalText {
  title: string
  lastUpdated: string
  markdown: string
}

/**
 * The pages. Legal pages are JSX, so the build script renders them to Markdown and passes
 * them in; everything else is plain data.
 */
export function sitePages(legal: { privacy: LegalText; terms: LegalText }): SitePage[] {
  const pages: SitePage[] = []

  pages.push({
    path: "/",
    title: "Underleaf · AI document editor for Mac, Windows and Linux",
    description: "Let your own AI agent write it and get a finished, print-ready page. Free, open source document editor for Mac, Windows and Linux. No account.",
    markdown: landingMarkdown(),
    markdownPath: "/index.md",
    ogType: "website",
    jsonLd: graph(ORGANIZATION, WEBSITE, APPLICATION, {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQ_ITEMS.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
    }),
    section: "Product",
  })

  pages.push({
    path: "/write",
    title: "Write in your browser · Underleaf",
    description: "Try the Underleaf editor in your browser: write on the page as it will print, with headings, equations, tables and charts. No account, no install.",
    markdown: [
      "# Write in your browser",
      "underleaf.xyz/write is the Underleaf editor in a web browser. You write on the page as it will print, with headings, equations, tables, charts, diagrams and citations. One draft is kept in your browser's storage; nothing is uploaded.",
      "The AI agent and PDF export are part of the desktop app for Mac, Windows and Linux. Install it with:",
      INSTALL_MARKDOWN,
    ].join("\n\n"),
    markdownPath: "/write.md",
    ogType: "website",
    jsonLd: graph({ "@type": "WebApplication", name: "Underleaf in the browser", url: `${SITE_URL}/write`, applicationCategory: "BusinessApplication", operatingSystem: "Any", browserRequirements: "Requires JavaScript", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, publisher: { "@id": `${SITE_URL}/#organization` } }),
    section: "Product",
  })

  pages.push({
    path: "/help",
    title: "Help Center · Underleaf",
    description: "Guides for Underleaf: install the app, write with your AI agent, the command line and MCP server, blocks, keyboard shortcuts and troubleshooting.",
    markdown: ["# Help Center", "Guides for Underleaf, the document editor your AI agent writes in.", guides.map((guide) => `- [${guide.title}](${SITE_URL}/help/${guide.slug}): ${guide.description}`).join("\n")].join("\n\n"),
    markdownPath: "/help.md",
    ogType: "website",
    jsonLd: graph({ "@type": "CollectionPage", name: "Underleaf Help Center", url: `${SITE_URL}/help`, isPartOf: { "@id": `${SITE_URL}/#website` } }, breadcrumbs([SITE_NAME, "/"], ["Help", "/help"])),
    section: "Help",
  })

  for (const guide of guides) {
    const content = guideContent[guide.slug]
    if (!content) continue
    const path = `/help/${guide.slug}`
    pages.push({
      path,
      title: `${guide.title} · Underleaf Help`,
      description: `${guide.description}.`,
      markdown: helpGuideMarkdown(content, `${guide.description}.`),
      markdownPath: markdownPathOf(path),
      ogType: "article",
      jsonLd: graph(
        { "@type": "TechArticle", headline: guide.title, description: guide.description, url: `${SITE_URL}${path}`, author: { "@id": `${SITE_URL}/#organization` }, publisher: { "@id": `${SITE_URL}/#organization` }, about: { "@id": `${SITE_URL}/#app` }, inLanguage: "en" },
        breadcrumbs([SITE_NAME, "/"], ["Help", "/help"], [guide.title, path]),
      ),
      section: "Help",
    })
  }

  pages.push({
    path: "/blog",
    title: "Blog · Underleaf",
    description: "Notes on writing with Underleaf, document design and working with AI agents.",
    markdown: ["# Blog", blogPosts.map((post) => `- [${post.title}](${SITE_URL}/blog/${post.slug}) (${post.date}): ${post.excerpt}`).join("\n")].join("\n\n"),
    markdownPath: "/blog.md",
    ogType: "website",
    jsonLd: graph({ "@type": "Blog", name: "Underleaf Blog", url: `${SITE_URL}/blog`, publisher: { "@id": `${SITE_URL}/#organization` } }, breadcrumbs([SITE_NAME, "/"], ["Blog", "/blog"])),
    section: "Blog",
  })

  for (const post of blogPosts) {
    const path = `/blog/${post.slug}`
    const published = isoDate(post.date)
    pages.push({
      path,
      title: `${post.title} · Underleaf`,
      description: post.excerpt,
      markdown: blogPostMarkdown(post),
      markdownPath: markdownPathOf(path),
      ogType: "article",
      publishedTime: published,
      lastModified: published,
      jsonLd: graph(
        { "@type": "BlogPosting", headline: post.title, description: post.excerpt, url: `${SITE_URL}${path}`, datePublished: published, image: SOCIAL_IMAGE.url, author: { "@id": `${SITE_URL}/#organization` }, publisher: { "@id": `${SITE_URL}/#organization` }, mainEntityOfPage: `${SITE_URL}${path}`, inLanguage: "en" },
        breadcrumbs([SITE_NAME, "/"], ["Blog", "/blog"], [post.title, path]),
      ),
      section: "Blog",
    })
  }

  pages.push(legalPage("/privacy", legal.privacy.title, "What leaves your computer when you use Underleaf (anonymous usage events, update checks) and how to turn it off. Your documents are never uploaded.", legal.privacy.markdown, legal.privacy.lastUpdated))
  pages.push(legalPage("/terms", legal.terms.title, "The terms for using the Underleaf desktop app, command line, MCP server and website.", legal.terms.markdown, legal.terms.lastUpdated))

  return pages
}
