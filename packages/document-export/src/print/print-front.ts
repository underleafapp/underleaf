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
  /** An image data URL (PNG, JPEG, WebP, GIF or SVG) drawn at the top of the cover. */
  logo?: string
}

const COVER_LOGO_RE = /^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/
/** About 3 MB of image once decoded; a logo needs far less. */
export const COVER_LOGO_MAX_LENGTH = 4_000_000

/**
 * The cover logo is stored in the document as a data URL, because the PDF is
 * printed with every network request blocked. Anything else is dropped.
 */
export function safeCoverLogo(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= COVER_LOGO_MAX_LENGTH && COVER_LOGO_RE.test(value) ? value : undefined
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
  const logo = safeCoverLogo(value.logo)
  if (logo) config.logo = logo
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
  // The title block's affiliations are not printed under a cover, so the cover shows them.
  if (!merged.college?.trim() && frontMatter.affiliations?.length) merged.college = frontMatter.affiliations.join("; ")
  return merged
}

function div(className: string, value: string | undefined, style = ""): string {
  return value?.trim() ? `<div class="${className}"${style ? ` style="${style}"` : ""}>${escapeHtml(value.trim())}</div>` : ""
}

function spacer(height: string): string {
  return `<div style="height:${height}"></div>`
}

/** Cover fields that can be edited in place on the page, with what an empty one shows. */
export const COVER_FIELD_PLACEHOLDERS = {
  title: "Title",
  subject: "Subject or subtitle",
  author: "Author",
  college: "University or organization",
  registrationNumber: "Registration or ID number",
  date: "Date",
} as const
export type CoverField = keyof typeof COVER_FIELD_PLACEHOLDERS

export interface CoverHtmlOptions {
  /**
   * For the editor: every field is drawn, empty ones too, marked with
   * `data-cover-field` and a placeholder so it can be edited in place.
   * Print leaves it off, and the HTML is then exactly what print has always had.
   */
  editable?: boolean
  /** A cover with no title of its own shows the document's (templates leave the cover's title empty). */
  documentTitle?: string
}

export function renderCoverHtml(cover: CoverPageConfig, fontCss?: string, options: CoverHtmlOptions = {}): string {
  const editable = options.editable === true
  const variant = cover.variant ?? "centered"
  const lines = (cover.lines ?? []).filter((line) => line.label && line.value).map((line) => `<div>${escapeHtml(line.label)}: ${escapeHtml(line.value)}</div>`).join("")
  const font = fontCss ? ` style="font-family:${escapeHtml(fontCss)}"` : ""
  const field = (key: CoverField, className: string, style = "") => {
    if (!editable) return div(className, cover[key], style)
    const value = cover[key]?.trim() ?? ""
    // Print leaves an empty field out; the editor keeps it (marked) so it can be typed into, and hides it while the cover is not in use.
    return `<div class="${className}"${style ? ` style="${style}"` : ""} data-cover-field="${key}" data-placeholder="${COVER_FIELD_PLACEHOLDERS[key]}"${value ? "" : " data-empty-part"}>${escapeHtml(value)}</div>`
  }
  // A cover with no title of its own shows the document's, the same in the editor and the PDF; with neither it is "Untitled".
  const shownTitle = cover.title?.trim() || options.documentTitle?.trim() || ""
  const title = (style: string) => editable
    ? `<h1 class="ul-cover-title"${style ? ` style="${style}"` : ""} data-cover-field="title" data-placeholder="Untitled">${escapeHtml(shownTitle)}</h1>`
    : `<h1 class="ul-cover-title"${style ? ` style="${style}"` : ""}>${escapeHtml(shownTitle || "Untitled")}</h1>`
  const hasDate = editable || !!cover.date?.trim()
  // The date and the space above it go together; in the editor an empty date takes neither until the cover is in use.
  const dated = (space: string, style = "") => {
    const inner = `${spacer(space)}${field("date", "ul-cover-meta", style)}`
    return editable ? `<div${cover.date?.trim() ? "" : " data-empty-part"}>${inner}</div>` : inner
  }
  const logoSrc = safeCoverLogo(cover.logo)
  // The logo takes its room from the space above the title, so the rest of the cover stays put.
  const top = (height: number, before: number, after: number) => logoSrc
    ? `${spacer(`${before}mm`)}<img class="ul-cover-logo" src="${logoSrc}" alt=""${editable ? " data-cover-logo" : ""}>${spacer(`${after}mm`)}`
    : spacer(`${height}mm`)
  if (variant === "minimal") {
    return `<section class="ul-cover ul-cover-minimal"${font}>
${top(38, 16, 12)}
${title("font-size:3em")}
${field("subject", "ul-cover-subject")}
<div class="ul-cover-rule" style="margin-top:18mm"></div>
${field("author", "ul-cover-author")}
${field("college", "ul-cover-college")}
${field("registrationNumber", "ul-cover-meta")}
${lines}
${hasDate ? dated("3mm", "font-size:0.9em") : ""}
</section>`
  }
  if (variant === "academic") {
    return `<section class="ul-cover ul-cover-centered ul-cover-academic"${font}>
${top(22, 8, 6)}
${field("college", "ul-cover-college", "font-size:1.45em;font-weight:700;margin-bottom:9mm")}
<div class="ul-cover-rule" style="margin-top:0"></div>
${title("")}
${field("subject", "ul-cover-subject")}
${spacer("18mm")}
${field("author", "ul-cover-author", "font-size:1.1em")}
${field("registrationNumber", "ul-cover-meta")}
${lines}
${hasDate ? dated("12mm", "font-size:0.9em") : ""}
</section>`
  }
  return `<section class="ul-cover ul-cover-centered"${font}>
${top(28, 8, 10)}
${title("font-size:2.9em")}
${spacer("9mm")}
${field("college", "ul-cover-college")}
${field("registrationNumber", "ul-cover-meta")}
${spacer("12mm")}
${field("subject", "ul-cover-subject")}
${field("author", "ul-cover-author", "margin-top:3mm")}
${lines ? `<div class="ul-cover-meta" style="margin-top:3mm">${lines}</div>` : ""}
${hasDate ? dated("9mm") : ""}
</section>`
}

function paragraphs(value: string): string[] {
  return value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
}

/**
 * The title block. `afterCover`: the document has the older cover setting on, which shows the title, authors and date
 * (coverWithFrontMatter), so only the abstract and keywords follow it; a document opens with one or the other.
 */
export function renderFrontMatterHtml(frontMatter: FrontMatter | undefined, options: { afterCover?: boolean } = {}): string {
  if (!frontMatter || !frontMatterHasContent(frontMatter)) return ""
  if (options.afterCover) frontMatter = { abstract: frontMatter.abstract, keywords: frontMatter.keywords }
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
  if (parts.length === 0 && !abstractHtml && !keywords) return ""
  return `<header class="ul-front">${parts.length > 0 ? `<div style="text-align:center">${parts.join("\n")}</div>` : ""}${abstractHtml}${keywords}</header>`
}
