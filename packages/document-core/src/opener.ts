import { frontMatterHasContent, parseFrontMatter, type FrontMatter } from "./front-matter"

/**
 * A document opens with one of two things: a cover page (a page of its own) or
 * a title block (title, authors and abstract at the top of the first page).
 * Never both: they would print the same title twice. Switching from one to the
 * other carries the shared fields across, so nothing typed is lost:
 *
 * | Title block | Cover        |
 * |-------------|--------------|
 * | title       | title        |
 * | subtitle    | subject      |
 * | authors     | author       |
 * | affiliations| college      |
 * | date        | date         |
 *
 * The title block's abstract and keywords have no place on a cover; they
 * become ordinary paragraphs after it (`openingParagraphs`).
 */

/** The cover fields that the title block can fill. */
export interface CoverOpenerFields {
  title?: string
  subject?: string
  author?: string
  college?: string
  date?: string
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/** Names joined as a cover prints them: "Ada", "Ada and Alan", "Ada, Alan and Grace". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** A cover's author line split back into names. */
function splitNames(line: string): string[] {
  return line.split(/\s*(?:,|;|\band\b|&)\s*/).map((name) => name.trim()).filter(Boolean)
}

/** The cover fields the front matter fills; fields it lacks are left out. */
export function coverFieldsFromFrontMatter(value: unknown): CoverOpenerFields {
  const frontMatter = parseFrontMatter(value)
  if (!frontMatter) return {}
  const fields: CoverOpenerFields = {}
  if (text(frontMatter.title)) fields.title = text(frontMatter.title)
  if (text(frontMatter.subtitle)) fields.subject = text(frontMatter.subtitle)
  const names = (frontMatter.authors ?? []).map((author) => author.name.trim()).filter(Boolean)
  if (names.length > 0) fields.author = joinNames(names)
  const affiliations = (frontMatter.affiliations ?? []).map((line) => line.trim()).filter(Boolean)
  if (affiliations.length > 0) fields.college = affiliations.join("; ")
  if (text(frontMatter.date)) fields.date = text(frontMatter.date)
  return fields
}

/**
 * The front matter a cover's fields make (a cover block or the older `coverPage` setting), on top of what the document
 * already has: a field the cover leaves empty keeps the front matter's own. `undefined` when there is nothing to print.
 */
export function frontMatterFromCover(cover: Record<string, unknown> | undefined, current?: unknown): FrontMatter | undefined {
  const base: FrontMatter = { ...(parseFrontMatter(current) ?? {}) }
  if (cover) {
    if (text(cover.title)) base.title = text(cover.title)
    if (text(cover.subject)) base.subtitle = text(cover.subject)
    const college = text(cover.college)
    const names = splitNames(text(cover.author))
    if (college && !(base.affiliations?.length)) base.affiliations = [college]
    if (names.length > 0 && !(base.authors?.length)) {
      base.authors = names.map((name) => ({ name, ...(base.affiliations?.length === 1 ? { affiliations: [0] } : {}) }))
    }
    if (text(cover.date)) base.date = text(cover.date)
  }
  return frontMatterHasContent(base) ? base : undefined
}

export interface OpeningParagraph {
  label: string
  text: string
}

/** What of the front matter a cover cannot show, as labelled paragraphs to put after it: the abstract, then the keywords. */
export function openingParagraphs(value: unknown): OpeningParagraph[] {
  const frontMatter = parseFrontMatter(value)
  if (!frontMatter) return []
  const paragraphs = (frontMatter.abstract ?? "").split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
  const out: OpeningParagraph[] = paragraphs.map((paragraph, index) => ({ label: index === 0 ? "Abstract." : "", text: paragraph }))
  if (frontMatter.keywords?.length) out.push({ label: "Keywords:", text: frontMatter.keywords.join(", ") })
  return out
}

/** True when the document has a cover: a cover block among its top-level blocks, or the older `coverPage` setting on. */
export function documentHasCover(content: readonly unknown[], publishing: { coverPage?: unknown } | undefined): boolean {
  const legacy = publishing?.coverPage as { enabled?: unknown } | undefined
  return legacy?.enabled === true || content.some(isCoverBlock)
}

export function isCoverBlock(node: unknown): boolean {
  const element = node as { type?: unknown; kind?: unknown } | null
  return element?.type === "entry" && element.kind === "cover"
}
