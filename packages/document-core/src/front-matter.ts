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

/** A value YAML reads back unchanged without quotes: what agents write by hand. */
const PLAIN_SCALAR = /^[^\s"'[\]{}#&*!|>%@`?:,-][^\n]*$/
const YAML_WORDS = /^(?:true|false|yes|no|on|off|null|~|[-+]?\d[\d._]*(?:e[-+]?\d+)?)$/i

/** Plain when that reads back as the same string, JSON-quoted otherwise; `inList` also quotes commas (lists split on them). */
export function plainOrQuoted(value: string, inList = false): string {
  const plain = PLAIN_SCALAR.test(value) && !/:\s|\s#|:$|\s$/.test(value) && !YAML_WORDS.test(value) && !(inList && value.includes(","))
  return plain ? value : JSON.stringify(value)
}

/** Cover fields the `cover:` map carries, by their YAML names. */
const COVER_YAML_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ["title", "title"], ["subject", "subject"], ["author", "author"], ["date", "date"],
  ["college", "organization"], ["registrationNumber", "registration-number"], ["variant", "variant"],
]

/**
 * The title block as the YAML front matter agents write (`title:`, `author:` with `affiliation`,
 * `abstract:`, `cover:`...), so a compact read shows it in the same form a write accepts and the
 * text an agent wrote is the text it finds again. Strings are plain where YAML reads them back
 * unchanged and JSON-quoted otherwise. Cover fields with no YAML form (logo, font) are left out.
 */
export function frontMatterYaml(frontMatter: FrontMatter | undefined, numberSections?: boolean, coverPage?: unknown, maxPages?: unknown, options: { quoted?: boolean } = {}): string {
  const lines: string[] = []
  const quote = (value: string) => (options.quoted ? JSON.stringify(value) : yamlScalar(value))
  const yamlScalar = (value: string, inList = false) => (options.quoted ? JSON.stringify(value) : plainOrQuoted(value, inList))
  if (frontMatter) {
    if (frontMatter.title) lines.push(`title: ${quote(frontMatter.title)}`)
    if (frontMatter.subtitle) lines.push(`subtitle: ${quote(frontMatter.subtitle)}`)
    if (frontMatter.authors?.length) {
      lines.push("author:")
      for (const author of frontMatter.authors) {
        lines.push(`  - name: ${quote(author.name)}`)
        const names = (author.affiliations ?? []).map((index) => frontMatter.affiliations?.[index]).filter((name): name is string => Boolean(name))
        if (names.length === 1) lines.push(`    affiliation: ${yamlScalar(names[0]!, true)}`)
        else if (names.length > 1) lines.push(`    affiliations: [${names.map((name) => yamlScalar(name, true)).join(", ")}]`)
        if (author.email) lines.push(`    email: ${quote(author.email)}`)
        if (author.orcid) lines.push(`    orcid: ${quote(author.orcid)}`)
        if (author.corresponding) lines.push("    corresponding: true")
      }
    }
    if (frontMatter.date) lines.push(`date: ${quote(frontMatter.date)}`)
    if (frontMatter.abstract) lines.push(`abstract: ${quote(frontMatter.abstract)}`)
    if (frontMatter.keywords?.length) lines.push(`keywords: [${frontMatter.keywords.map((keyword) => yamlScalar(keyword, true)).join(", ")}]`)
  }
  if (numberSections !== undefined && lines.length) lines.push(`number-sections: ${numberSections}`)
  if (typeof maxPages === "number") lines.push(`max-pages: ${maxPages}`)
  const cover = coverPage !== null && typeof coverPage === "object" && !Array.isArray(coverPage) ? coverPage as Record<string, unknown> : undefined
  if (cover && cover.enabled !== false) {
    const fields = COVER_YAML_FIELDS.filter(([key]) => typeof cover[key] === "string" && (cover[key] as string).trim())
      .map(([key, name]) => `  ${name}: ${quote(cover[key] as string)}`)
    const coverLines = Array.isArray(cover.lines) ? cover.lines.filter((line): line is { label: string; value: string } => line !== null && typeof line === "object" && typeof line.label === "string" && typeof line.value === "string") : []
    if (coverLines.length) fields.push("  lines:", ...coverLines.map((line) => `    - ${JSON.stringify(line.label ? `${line.label}: ${line.value}` : line.value)}`))
    lines.push(fields.length ? "cover:" : "cover: true", ...fields)
  }
  return lines.length ? `---\n${lines.join("\n")}\n---` : ""
}

/** Cover-page fields the compact read's `cover:` YAML already shows; the rest stay in its JSON header. */
export const COVER_FIELDS_IN_YAML: ReadonlySet<string> = new Set(["enabled", "lines", ...COVER_YAML_FIELDS.map(([key]) => key)])
