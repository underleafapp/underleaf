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

export interface FrontMatterIssue {
  code: "front-matter-invalid" | "front-matter-affiliation-range" | "front-matter-abstract-empty"
  severity: "error" | "info"
  message: string
}

/** True when the front matter has anything to print. */
export function frontMatterHasContent(frontMatter: FrontMatter | undefined): boolean {
  if (!frontMatter) return false
  return Boolean(
    frontMatter.title?.trim() || frontMatter.subtitle?.trim() || frontMatter.authors?.length
    || frontMatter.abstract?.trim() || frontMatter.keywords?.length || frontMatter.date?.trim(),
  )
}

/** Parse untrusted front matter; undefined when absent or malformed. */
export function parseFrontMatter(value: unknown): FrontMatter | undefined {
  if (value === undefined || value === null) return undefined
  const parsed = FRONT_MATTER_SCHEMA.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/** Static problems in `publishing.frontMatter`, reported by checks and renders. */
export function frontMatterIssues(value: unknown): FrontMatterIssue[] {
  if (value === undefined || value === null) return []
  const parsed = FRONT_MATTER_SCHEMA.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return [{
      code: "front-matter-invalid",
      severity: "error",
      message: `publishing.frontMatter is invalid${issue ? ` (${issue.path.join(".") || "frontMatter"}: ${issue.message})` : ""}; it is not rendered.`.slice(0, 400),
    }]
  }
  const frontMatter = parsed.data
  const issues: FrontMatterIssue[] = []
  const count = frontMatter.affiliations?.length ?? 0
  const bad = new Map<number, string[]>()
  frontMatter.authors?.forEach((author) => {
    for (const index of author.affiliations ?? []) {
      if (index >= count) bad.set(index, [...(bad.get(index) ?? []), author.name])
    }
  })
  for (const [index, names] of bad) {
    issues.push({
      code: "front-matter-affiliation-range",
      severity: "error",
      message: `Author ${names.join(", ")} points at affiliation ${index}, but frontMatter.affiliations has ${count} entr${count === 1 ? "y" : "ies"} (indexes are zero-based).`,
    })
  }
  if (frontMatter.keywords?.length && !frontMatter.abstract?.trim()) {
    issues.push({ code: "front-matter-abstract-empty", severity: "info", message: "Front matter lists keywords but has no abstract." })
  }
  return issues
}

/**
 * The title block as the YAML front matter agents write (`title:`, `author:` with `affiliation`,
 * `abstract:`...), so a compact read shows it in the same form a write accepts. Strings are
 * JSON-quoted, which the front-matter reader parses back exactly.
 */
export function frontMatterYaml(frontMatter: FrontMatter | undefined, numberSections?: boolean): string {
  const lines: string[] = []
  const quote = (value: string) => JSON.stringify(value)
  if (frontMatter) {
    if (frontMatter.title) lines.push(`title: ${quote(frontMatter.title)}`)
    if (frontMatter.subtitle) lines.push(`subtitle: ${quote(frontMatter.subtitle)}`)
    if (frontMatter.authors?.length) {
      lines.push("author:")
      for (const author of frontMatter.authors) {
        lines.push(`  - name: ${quote(author.name)}`)
        const names = (author.affiliations ?? []).map((index) => frontMatter.affiliations?.[index]).filter((name): name is string => Boolean(name))
        if (names.length === 1) lines.push(`    affiliation: ${quote(names[0]!)}`)
        else if (names.length > 1) lines.push(`    affiliations: [${names.map(quote).join(", ")}]`)
        if (author.email) lines.push(`    email: ${quote(author.email)}`)
        if (author.orcid) lines.push(`    orcid: ${quote(author.orcid)}`)
        if (author.corresponding) lines.push("    corresponding: true")
      }
    }
    if (frontMatter.date) lines.push(`date: ${quote(frontMatter.date)}`)
    if (frontMatter.abstract) lines.push(`abstract: ${quote(frontMatter.abstract)}`)
    if (frontMatter.keywords?.length) lines.push(`keywords: [${frontMatter.keywords.map(quote).join(", ")}]`)
  }
  if (numberSections !== undefined && lines.length) lines.push(`number-sections: ${numberSections}`)
  return lines.length ? `---\n${lines.join("\n")}\n---` : ""
}
