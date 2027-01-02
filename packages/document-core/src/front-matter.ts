import { z } from "zod"

/**
 * Academic front matter: title block, authors with affiliation marks, an
 * abstract and keywords. It lives in `publishing.frontMatter` and the PDF
 * renderer prints it at the start of the document body (full width in
 * two-column templates). Authors point at affiliations by zero-based index
 * into `affiliations`; the PDF shows them as superscripts 1, 2, ….
 */

export const ORCID_PATTERN = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/
const EMAIL_PATTERN = /^[^\s@<>(){}\\"]+@[^\s@<>(){}\\"]+\.[^\s@<>(){}\\"]+$/

export const FRONT_MATTER_AUTHOR_SCHEMA = z.object({
  name: z.string().trim().min(1).max(200),
  /** Zero-based indexes into `frontMatter.affiliations`. */
  affiliations: z.array(z.number().int().min(0).max(99)).max(20).optional(),
  email: z.string().trim().max(200).regex(EMAIL_PATTERN, "Use an e-mail address such as jane@example.org").optional(),
  orcid: z.string().trim().regex(ORCID_PATTERN, "Use an ORCID iD such as 0000-0002-1825-0097").optional(),
  corresponding: z.boolean().optional(),
}).strict()

export const FRONT_MATTER_SCHEMA = z.object({
  title: z.string().trim().max(500).optional(),
  subtitle: z.string().trim().max(500).optional(),
  authors: z.array(FRONT_MATTER_AUTHOR_SCHEMA).max(100).optional(),
  affiliations: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  /** Plain text; a blank line starts a new paragraph. */
  abstract: z.string().max(20000).optional(),
  keywords: z.array(z.string().trim().min(1).max(100)).max(40).optional(),
  /** Free text such as "2026-10-30" or "October 2026". */
  date: z.string().trim().max(100).optional(),
}).strict()

export type FrontMatterAuthor = z.infer<typeof FRONT_MATTER_AUTHOR_SCHEMA>
export type FrontMatter = z.infer<typeof FRONT_MATTER_SCHEMA>

/** True when the front matter has anything to print. */
export function frontMatterHasContent(frontMatter: FrontMatter | undefined): boolean {
  if (!frontMatter) return false
  return Boolean(
    frontMatter.title?.trim() || frontMatter.subtitle?.trim() || frontMatter.authors?.length
    || frontMatter.affiliations?.length || frontMatter.abstract?.trim() || frontMatter.keywords?.length || frontMatter.date?.trim(),
  )
}

/** Parse untrusted front matter; undefined when absent or malformed. */
export function parseFrontMatter(value: unknown): FrontMatter | undefined {
  if (value === undefined || value === null) return undefined
  const parsed = FRONT_MATTER_SCHEMA.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
