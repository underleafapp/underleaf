import { FRONT_MATTER_AUTHOR_SCHEMA, FRONT_MATTER_SCHEMA, ORCID_PATTERN, type FrontMatter, type FrontMatterAuthor } from "@underleaf/document-core/front-matter"

/** The editable draft keeps blank rows that the saved front matter drops. */
export interface FrontMatterDraft {
  title: string
  subtitle: string
  date: string
  authors: Array<{ name: string; affiliations: number[]; email: string; orcid: string; corresponding: boolean }>
  affiliations: string[]
  abstract: string
  keywords: string
}

export function draftFromFrontMatter(frontMatter: FrontMatter | undefined): FrontMatterDraft {
  return {
    title: frontMatter?.title ?? "",
    subtitle: frontMatter?.subtitle ?? "",
    date: frontMatter?.date ?? "",
    authors: (frontMatter?.authors ?? []).map((author) => ({
      name: author.name, affiliations: author.affiliations ?? [], email: author.email ?? "", orcid: author.orcid ?? "", corresponding: author.corresponding === true,
    })),
    affiliations: frontMatter?.affiliations ?? [],
    abstract: frontMatter?.abstract ?? "",
    keywords: (frontMatter?.keywords ?? []).join(", "),
  }
}

export function parseKeywords(value: string): string[] {
  return value.split(/[,;\n]/).map((keyword) => keyword.trim()).filter(Boolean)
}

export function isValidEmail(value: string): boolean {
  return value.trim() === "" || FRONT_MATTER_AUTHOR_SCHEMA.shape.email.safeParse(value).success
}

export function isValidOrcid(value: string): boolean {
  return value.trim() === "" || ORCID_PATTERN.test(value.trim())
}

/**
 * The front matter to save: empty fields and nameless authors are dropped, and
 * so is an e-mail or ORCID that would fail validation (the form flags it), so
 * a half-typed value can never make the document unsavable. `undefined` means
 * there is nothing to print.
 */
export function frontMatterFromDraft(draft: FrontMatterDraft): FrontMatter | undefined {
  const authors: FrontMatterAuthor[] = draft.authors.flatMap((author) => {
    const name = author.name.trim()
    if (!name) return []
    const affiliations = [...new Set(author.affiliations)].filter((index) => index >= 0 && index < draft.affiliations.length).sort((a, b) => a - b)
    return [{
      name,
      ...(affiliations.length ? { affiliations } : {}),
      ...(author.email.trim() && isValidEmail(author.email) ? { email: author.email.trim() } : {}),
      ...(author.orcid.trim() && isValidOrcid(author.orcid) ? { orcid: author.orcid.trim() } : {}),
      ...(author.corresponding ? { corresponding: true } : {}),
    }]
  })
  const affiliations = draft.affiliations.map((line) => line.trim())
  // Keep indexes stable: blank affiliations stay as slots only while some author points past them.
  const used = authors.some((author) => author.affiliations?.length)
  const keywords = parseKeywords(draft.keywords)
  const result: FrontMatter = {
    ...(draft.title.trim() ? { title: draft.title.trim() } : {}),
    ...(draft.subtitle.trim() ? { subtitle: draft.subtitle.trim() } : {}),
    ...(authors.length ? { authors } : {}),
    ...(affiliations.some(Boolean) || used ? { affiliations: affiliations.map((line, index) => line || `Affiliation ${index + 1}`) } : {}),
    ...(draft.abstract.trim() ? { abstract: draft.abstract.trim() } : {}),
    ...(keywords.length ? { keywords } : {}),
    ...(draft.date.trim() ? { date: draft.date.trim() } : {}),
  }
  const parsed = FRONT_MATTER_SCHEMA.safeParse(result)
  return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : undefined
}

/** Publishing settings with this front matter, or none of it when there is nothing to print. */
export function withFrontMatter<T extends { frontMatter?: unknown }>(publishing: T, frontMatter: FrontMatter | undefined): T {
  const { frontMatter: _previous, ...rest } = publishing
  return (frontMatter ? { ...rest, frontMatter } : rest) as T
}

/** Removing an affiliation shifts every later index down, so marks stay attached to the right line. */
export function removeAffiliation(draft: FrontMatterDraft, index: number): FrontMatterDraft {
  return {
    ...draft,
    affiliations: draft.affiliations.filter((_, at) => at !== index),
    authors: draft.authors.map((author) => ({
      ...author,
      affiliations: author.affiliations.filter((value) => value !== index).map((value) => value > index ? value - 1 : value),
    })),
  }
}

export function toggleAffiliation(affiliations: number[], index: number): number[] {
  return affiliations.includes(index) ? affiliations.filter((value) => value !== index) : [...affiliations, index].sort((a, b) => a - b)
}
