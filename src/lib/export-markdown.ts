import { marked } from "marked"
import type { Block, BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/templates/render"
import { renderBlockPngDataUrl } from "@/lib/export-block"

interface MarkdownContext {
  media: Record<string, string>
  blockId: string
}

type MdRenderer = (data: any, ctx: MarkdownContext) => string[]

function mdCell(value: unknown): string {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim()
}

function mdLines(value: unknown): string[] {
  return String(value ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
}

const mdRenderers: Partial<Record<BlockType, MdRenderer>> = {
  section: (data) => {
    const level = Math.min(6, Math.max(1, Number(data.level) || 2))
    const heading = String(data.heading ?? "").trim()
    const content = String(data.content ?? "").trim()
    const lines: string[] = []
    if (heading) lines.push(`${"#".repeat(level)} ${heading}`)
    if (content) lines.push(content)
    return lines
  },

  code: (data) => {
    const lang = String(data.language || "").trim()
    return ["```" + lang, String(data.code ?? ""), "```"]
  },

  image: (data, ctx) => {
    const url = ctx.media[ctx.blockId]
    if (!url) return []
    const alt = String(data.caption ?? "").replace(/"/g, "'")
    return [`![${alt}](${url})`]
  },

  problem: (data) => {
    const lines: string[] = []
    const question = String(data.question ?? "").trim()
    if (question) {
      const num = Number(data.number) ? ` ${data.number}` : ""
      lines.push(`### Problem${num}`)
      lines.push(question)
    }
    const solution = String(data.solution ?? "").trim()
    if (solution) {
      lines.push("**Solution:**")
      lines.push(solution)
    }
    return lines
  },

  table: (data) => {
    const headers = Array.isArray(data.headers) ? data.headers : []
    const rows = Array.isArray(data.rows) ? data.rows : []
    if (headers.length === 0) return []
    const lines: string[] = []
    if (String(data.caption ?? "").trim()) {
      lines.push(`**${String(data.caption).trim()}**`)
    }
    lines.push(`| ${headers.map(mdCell).join(" | ")} |`)
    lines.push(`| ${headers.map(() => "---").join(" | ")} |`)
    for (const row of rows) {
      if (Array.isArray(row)) lines.push(`| ${row.map(mdCell).join(" | ")} |`)
    }
    return lines
  },

  toc: (data) => {
    const title = String(data.title || "Table of Contents").trim()
    return title ? [`## ${title}`] : []
  },

  appendix: (data) => {
    const lines: string[] = []
    const title = String(data.title ?? "").trim()
    if (title) lines.push(`## Appendix: ${title}`)
    const content = String(data.content ?? "").trim()
    if (content) lines.push(content)
    return lines
  },

  hr: () => ["---"],

  pagebreak: () => [],

  math: (data) => {
    const equation = String(data.equation ?? "").trim()
    if (!equation) return []
    return data.isBlock ? [`$$\n${equation}\n$$`] : [`$ ${equation} $`]
  },

  barchart: (data, ctx) => {
    const url = ctx.media[ctx.blockId]
    if (!url) return []
    const caption = String(data.caption || data.title || "").replace(/"/g, "'")
    return [`![${caption}](${url})`]
  },

  mermaid: (data) => {
    const source = String(data.source ?? "").trim()
    if (!source) return []
    return ["```mermaid", source, "```"]
  },

  drawing: (data, ctx) => {
    const url = ctx.media[ctx.blockId]
    if (!url) return []
    const caption = String(data.caption ?? "").replace(/"/g, "'")
    return [`![${caption}](${url})`]
  },

  callout: (data) => {
    const content = String(data.content ?? "").trim()
    if (!content) return []
    return mdLines(content).map((l) => `> ${l}`)
  },

  blockquote: (data) => {
    const lines = mdLines(data.quote ?? "").map((l) => `> ${l}`)
    const citation = String(data.citation ?? "").trim()
    if (citation) lines.push(`> — ${citation}`)
    return lines
  },

  definition: (data) => {
    const term = String(data.term ?? "").trim()
    const definition = String(data.definition ?? "").trim()
    if (!term && !definition) return []
    return [`**${term}**: ${definition}`]
  },

  contact: (data) => {
    const lines: string[] = []
    if (String(data.name ?? "").trim()) lines.push(`### ${data.name.trim()}`)
    if (String(data.title ?? "").trim()) lines.push(`*${data.title.trim()}*`)
    const info: string[] = []
    if (String(data.email ?? "").trim()) info.push(`Email: ${data.email.trim()}`)
    if (String(data.phone ?? "").trim()) info.push(`Phone: ${data.phone.trim()}`)
    if (String(data.location ?? "").trim()) info.push(`Location: ${data.location.trim()}`)
    for (const link of data.links || []) {
      if (link?.label && link?.url) info.push(`[${link.label}](${link.url})`)
    }
    lines.push(...info.map((i) => `- ${i}`))
    return lines
  },

  experience: (data) => {
    const lines: string[] = []
    const role = String(data.role ?? "").trim()
    const company = String(data.company ?? "").trim()
    if (role && company) lines.push(`### ${role} @ ${company}`)
    else if (role || company) lines.push(`### ${role || company}`)
    const dates = [String(data.startDate ?? "").trim(), data.isCurrent ? "Present" : String(data.endDate ?? "").trim()]
      .filter(Boolean)
      .join(" – ")
    if (dates) lines.push(`*${dates}*`)
    const description = String(data.description ?? "").trim()
    if (description) lines.push(description)
    for (const bullet of data.bullets || []) {
      if (String(bullet ?? "").trim()) lines.push(`- ${bullet}`)
    }
    const tech = (data.technologies || []).map((t: unknown) => String(t ?? "").trim()).filter(Boolean)
    if (tech.length > 0) lines.push(`**Technologies:** ${tech.join(", ")}`)
    return lines
  },

  education: (data) => {
    const lines: string[] = []
    const degree = String(data.degree ?? "").trim()
    const school = String(data.school ?? "").trim()
    if (degree && school) lines.push(`### ${degree} — ${school}`)
    else if (degree || school) lines.push(`### ${degree || school}`)
    const dates = [String(data.startDate ?? "").trim(), String(data.endDate ?? "").trim()]
      .filter(Boolean)
      .join(" – ")
    if (dates) lines.push(`*${dates}*`)
    if (String(data.field ?? "").trim()) lines.push(`Field: ${data.field.trim()}`)
    if (String(data.gpa ?? "").trim()) lines.push(`GPA: ${data.gpa.trim()}`)
    if (String(data.honors ?? "").trim()) lines.push(`Honors: ${data.honors.trim()}`)
    if (String(data.relevantCoursework ?? "").trim()) lines.push(`Relevant coursework: ${data.relevantCoursework.trim()}`)
    return lines
  },

  project: (data) => {
    const lines: string[] = []
    const name = String(data.name ?? "").trim()
    if (name) lines.push(`### ${name}`)
    const meta: string[] = []
    if (String(data.role ?? "").trim()) meta.push(data.role.trim())
    if (String(data.url ?? "").trim()) meta.push(`[Link](${data.url.trim()})`)
    const dates = [String(data.startDate ?? "").trim(), String(data.endDate ?? "").trim()]
      .filter(Boolean)
      .join(" – ")
    if (dates) meta.push(dates)
    if (meta.length > 0) lines.push(`*${meta.join(" · ")}*`)
    const description = String(data.description ?? "").trim()
    if (description) lines.push(description)
    for (const bullet of data.bullets || []) {
      if (String(bullet ?? "").trim()) lines.push(`- ${bullet}`)
    }
    const tech = (data.technologies || []).map((t: unknown) => String(t ?? "").trim()).filter(Boolean)
    if (tech.length > 0) lines.push(`**Technologies:** ${tech.join(", ")}`)
    return lines
  },

  shape: (_data, ctx) => {
    const url = ctx.media[ctx.blockId]
    if (!url) return []
    return [`![Shape](${url})`]
  },

  list: (data) => {
    const items: string[] = (data.items || [])
      .map((i: unknown) => String(i ?? "").trim())
      .filter(Boolean)
    if (items.length === 0) return []
    if (data.ordered) {
      const start = Number(data.start) || 1
      return items.map((item, i) => `${start + i}. ${item}`)
    }
    return items.map((item) => `- ${item}`)
  },

  footnote: (data) => {
    const content = String(data.content ?? "").trim()
    if (!content) return []
    return mdLines(content).map((l) => `> Footnote: ${l}`)
  },

  ref: () => [],

  bibliography: (data) => {
    const lines: string[] = []
    const title = String(data.title || "References").trim()
    if (title) lines.push(`## ${title}`)
    for (const entry of data.entries || []) {
      const author = String(entry?.author ?? "").trim()
      const year = String(entry?.year ?? "").trim()
      const entryTitle = String(entry?.title ?? "").trim()
      const parts: string[] = []
      if (author) parts.push(author)
      if (year) parts.push(`(${year})`)
      if (entryTitle) parts.push(`*${entryTitle}*`)
      let text = parts.join(", ")
      if (String(entry?.url ?? "").trim()) text += ` — ${entry.url.trim()}`
      if (text.trim()) lines.push(`- ${text}`)
    }
    return lines
  },
}

export interface PortableExportOptions {
  pdfOptions?: Partial<PdfOptions>
}

async function resolveEmbeddedMedia(
  blocks: Block[],
  pdfOptions?: Partial<PdfOptions>
): Promise<Record<string, string>> {
  const media: Record<string, string> = {}
  await Promise.all(
    blocks.map(async (b) => {
      if (b.type === "image" || b.type === "drawing" || b.type === "barchart" || b.type === "shape") {
        const url = await renderBlockPngDataUrl(b, pdfOptions)
        if (url) media[b.id] = url
      }
    })
  )
  return media
}

async function assembleMarkdown(title: string, blocks: Block[], opts?: PortableExportOptions): Promise<string> {
  const media = await resolveEmbeddedMedia(blocks, opts?.pdfOptions)
  const parts: string[] = []

  // The cover page (document-level config) replaces the top-level heading.
  const cover = opts?.pdfOptions?.coverPage
  if (cover?.enabled) {
    const lines: string[] = []
    if (cover.title?.trim()) lines.push(`# ${cover.title.trim()}`)
    const meta = [cover.author, cover.subject, cover.college, cover.date, cover.registrationNumber]
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
    if (meta.length > 0) lines.push(meta.join(" · "))
    for (const line of cover.lines ?? []) {
      if (line?.label || line?.value) lines.push(`**${line.label || ""}**: ${line.value || ""}`.trim())
    }
    if (lines.length > 0) {
      lines.push("---")
      parts.push(lines.join("\n"))
    }
  } else if (title.trim()) {
    parts.push(`# ${title.trim()}`)
  }

  for (const block of blocks) {
    if (block.disabled) continue
    const renderer = mdRenderers[block.type]
    if (!renderer) continue
    const out = renderer(block.data, { media, blockId: block.id })
    if (out.length > 0) parts.push(out.join("\n"))
  }
  return parts.join("\n\n")
}

export async function exportToMarkdownBlob(
  title: string,
  blocks: Block[],
  opts?: PortableExportOptions
): Promise<Blob> {
  const md = await assembleMarkdown(title, blocks, opts)
  return new Blob([md], { type: "text/markdown;charset=utf-8" })
}

const MERMAID_BLOCK_PATTERN = /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g

const HTML_SHELL_STYLE = `
body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; line-height: 1.6; color: #1a1a1a; }
img { max-width: 100%; height: auto; }
pre { background: #f6f8fa; padding: 12px; border-radius: 6px; overflow-x: auto; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 16px 0; }
th, td { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; }
blockquote { border-left: 4px solid #d0d7de; margin: 16px 0; padding: 0 16px; color: #57606a; }
.mermaid { text-align: center; margin: 16px 0; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 24px 0; }
h1, h2, h3 { line-height: 1.25; }
`

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export async function exportToHtmlBlob(
  title: string,
  blocks: Block[],
  opts?: PortableExportOptions
): Promise<Blob> {
  const md = await assembleMarkdown(title, blocks, opts)
  const rendered = (marked.parse(md) as string).replace(
    MERMAID_BLOCK_PATTERN,
    (_match, code: string) => `<div class="mermaid">${code.replace(/\n$/, "")}</div>`
  )
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${HTML_SHELL_STYLE}</style>
</head>
<body>
${rendered}
</body>
</html>
`
  return new Blob([html], { type: "text/html;charset=utf-8" })
}
