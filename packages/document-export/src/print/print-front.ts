import { frontMatterHasContent, type FrontMatter } from "@underleaf/document-core/front-matter"
import { isNodeRecord } from "../node-utils"

/** HTML for the cover page and the front matter title block. */

export interface CoverPageConfig {
  title?: string
  author?: string
  subject?: string
  college?: string
  registrationNumber?: string
  date?: string
  lines?: Array<{ label: string; value: string }>
  enabled?: boolean
  variant?: "centered" | "minimal" | "academic"
  fontFamily?: string
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)
}

/** PUBLISHING_SCHEMA keeps coverPage extras, so narrow the render fields before use. */
export function normalizeCoverPageConfig(value: unknown): CoverPageConfig | undefined {
  if (!isNodeRecord(value)) return undefined
  const config: CoverPageConfig = {}
  for (const key of ["title", "author", "subject", "college", "registrationNumber", "date", "fontFamily"] as const) {
    if (typeof value[key] === "string") config[key] = value[key] as string
  }
  if (typeof value.enabled === "boolean") config.enabled = value.enabled
  if (value.variant === "centered" || value.variant === "minimal" || value.variant === "academic") config.variant = value.variant
  if (Array.isArray(value.lines)) {
    config.lines = value.lines.flatMap((line): Array<{ label: string; value: string }> => {
      if (!isNodeRecord(line) || typeof line.label !== "string" || typeof line.value !== "string") return []
      return [{ label: line.label, value: line.value }]
    })
  }
  return config
}

function frontMatterAuthorNames(frontMatter: FrontMatter): string {
  const names = (frontMatter.authors ?? []).map((author) => author.name)
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** An empty cover field falls back to the front matter's value. */
export function coverWithFrontMatter(cover: CoverPageConfig | undefined, frontMatter: FrontMatter | undefined): CoverPageConfig | undefined {
  if (!cover || !frontMatter) return cover
  const merged: CoverPageConfig = { ...cover }
  const fill = (key: "title" | "author" | "subject" | "date", value: string | undefined) => {
    if (!merged[key]?.trim() && value?.trim()) merged[key] = value.trim()
  }
  fill("title", frontMatter.title)
  fill("author", frontMatterAuthorNames(frontMatter))
  fill("subject", frontMatter.subtitle)
  fill("date", frontMatter.date)
  return merged
}

function div(className: string, value: string | undefined, style = ""): string {
  return value?.trim() ? `<div class="${className}"${style ? ` style="${style}"` : ""}>${escapeHtml(value.trim())}</div>` : ""
}

function spacer(height: string): string {
  return `<div style="height:${height}"></div>`
}

export function renderCoverHtml(cover: CoverPageConfig, fontCss?: string): string {
  const variant = cover.variant ?? "centered"
  const lines = (cover.lines ?? []).filter((line) => line.label && line.value).map((line) => `<div>${escapeHtml(line.label)}: ${escapeHtml(line.value)}</div>`).join("")
  const font = fontCss ? ` style="font-family:${escapeHtml(fontCss)}"` : ""
  if (variant === "minimal") {
    return `<section class="ul-cover ul-cover-minimal"${font}>
${spacer("38mm")}
<h1 class="ul-cover-title" style="font-size:3em">${escapeHtml(cover.title || "Untitled")}</h1>
${div("ul-cover-subject", cover.subject)}
<div class="ul-cover-rule" style="margin-top:18mm"></div>
${div("ul-cover-author", cover.author)}
${div("ul-cover-college", cover.college)}
${div("ul-cover-meta", cover.registrationNumber)}
${lines}
${cover.date?.trim() ? `${spacer("3mm")}${div("ul-cover-meta", cover.date, "font-size:0.9em")}` : ""}
</section>`
  }
  if (variant === "academic") {
    return `<section class="ul-cover ul-cover-centered ul-cover-academic"${font}>
${spacer("22mm")}
${div("ul-cover-college", cover.college, "font-size:1.45em;font-weight:700;margin-bottom:9mm")}
<div class="ul-cover-rule" style="margin-top:0"></div>
<h1 class="ul-cover-title">${escapeHtml(cover.title || "Untitled")}</h1>
${div("ul-cover-subject", cover.subject)}
${spacer("18mm")}
${div("ul-cover-author", cover.author, "font-size:1.1em")}
${div("ul-cover-meta", cover.registrationNumber)}
${lines}
${cover.date?.trim() ? `${spacer("12mm")}${div("ul-cover-meta", cover.date, "font-size:0.9em")}` : ""}
</section>`
  }
  return `<section class="ul-cover ul-cover-centered"${font}>
${spacer("28mm")}
<h1 class="ul-cover-title" style="font-size:2.9em">${escapeHtml(cover.title || "Untitled")}</h1>
${spacer("9mm")}
${div("ul-cover-college", cover.college)}
${div("ul-cover-meta", cover.registrationNumber)}
${spacer("12mm")}
${div("ul-cover-subject", cover.subject)}
${div("ul-cover-author", cover.author, "margin-top:3mm")}
${lines ? `<div class="ul-cover-meta" style="margin-top:3mm">${lines}</div>` : ""}
${cover.date?.trim() ? `${spacer("9mm")}${div("ul-cover-meta", cover.date)}` : ""}
</section>`
}

function paragraphs(value: string): string[] {
  return value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
}

export function renderFrontMatterHtml(frontMatter: FrontMatter | undefined): string {
  if (!frontMatter || !frontMatterHasContent(frontMatter)) return ""
  const parts: string[] = []
  const affiliations = frontMatter.affiliations ?? []
  const authors = frontMatter.authors ?? []
  if (frontMatter.title?.trim()) parts.push(`<h1 class="ul-front-title">${escapeHtml(frontMatter.title.trim())}</h1>`)
  if (frontMatter.subtitle?.trim()) parts.push(`<div class="ul-front-subtitle">${escapeHtml(frontMatter.subtitle.trim())}</div>`)
  if (authors.length > 0) {
    const names = authors.map((author) => {
      const marks = [
        ...(author.affiliations ?? []).filter((index) => index < affiliations.length).map((index) => String(index + 1)),
        ...(author.corresponding ? ["*"] : []),
      ]
      return `<span class="ul-front-author">${escapeHtml(author.name)}${marks.length ? `<sup>${marks.join(",")}</sup>` : ""}</span>`
    })
    parts.push(`<div class="ul-front-authors">${names.join(`<span style="display:inline-block;width:1.2em"></span>`)}</div>`)
  }
  if (affiliations.length > 0) {
    parts.push(`<div class="ul-front-affiliations">${affiliations.map((line, index) => `<div><sup>${index + 1}</sup>${escapeHtml(line)}</div>`).join("")}</div>`)
  }
  const contacts = authors.flatMap((author) => {
    const bits = [
      author.email ? escapeHtml(author.email) : "",
      author.orcid ? `ORCID <a href="https://orcid.org/${encodeURIComponent(author.orcid)}">${escapeHtml(author.orcid)}</a>` : "",
    ].filter(Boolean)
    return bits.length ? [`<div>${author.corresponding ? "*" : ""}${escapeHtml(author.name)}: ${bits.join(", ")}</div>`] : []
  })
  if (contacts.length > 0) parts.push(`<div class="ul-front-contact">${contacts.join("")}</div>`)
  if (frontMatter.date?.trim()) parts.push(`<div class="ul-front-date">${escapeHtml(frontMatter.date.trim())}</div>`)
  const abstract = paragraphs(frontMatter.abstract ?? "")
  const abstractHtml = abstract.length > 0
    ? `<div class="ul-front-abstract">${abstract.map((paragraph, index) => `<p>${index === 0 ? `<span class="ul-front-abstract-label">Abstract.</span> ` : ""}${escapeHtml(paragraph)}</p>`).join("")}</div>`
    : ""
  const keywords = frontMatter.keywords?.length ? `<div class="ul-front-keywords"><strong>Keywords:</strong> ${frontMatter.keywords.map(escapeHtml).join(", ")}</div>` : ""
  return `<header class="ul-front"><div style="text-align:center">${parts.join("\n")}</div>${abstractHtml}${keywords}</header>`
}
