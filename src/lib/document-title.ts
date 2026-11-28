export const MAX_TITLE_CHARS = 60

export const GENERIC_TITLE_PATTERN =
  /^(document|assignment|report|lab report|research paper|thesis|resume|untitled|untitled document|my document|paper|essay|project|note|article|draft|document \d+)$/i

export const DEFAULT_TITLE_PATTERN =
  /^(untitled document|untitled|document \d+)$/i

/**
 * Checks whether a title is considered default/generic (i.e. not deliberately customized by the user).
 */
export function isDefaultTitle(title?: string | null): boolean {
  const t = (title ?? "").trim()
  if (!t) return true
  return DEFAULT_TITLE_PATTERN.test(t) || GENERIC_TITLE_PATTERN.test(t)
}

/**
 * Cleans, sanitizes, and bounds an AI-generated title string.
 * Removes quotes, introductory prefixes like "Title:", markdown, and trailing punctuation.
 * Returns an empty string if the raw title is invalid, generic, or an AI refusal.
 */
export function cleanGeneratedTitle(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return ""
  let t = raw.trim()

  // Remove common AI prefixes like "Title: ...", "**Title:** ..."
  t = t.replace(/^(\*{1,2}|_{1,2})?title(\*{1,2}|_{1,2})?\s*[:：]\s*/i, "")
  t = t.replace(/^subject\s*[:：]\s*/i, "")

  // Strip surrounding quotes/brackets and trailing punctuation
  for (let i = 0; i < 3; i++) {
    t = t.replace(/^["'`“”«»\[\](){}*#\s]+|["'`“”«»\[\](){}*#\s]+$/g, "")
    t = t.replace(/^[:—–·•-]+|[:—–·•-]+$/g, "").trim()
    t = t.replace(/[.!…]+$/, "").trim()
  }

  if (!t) return ""

  // Bound length to MAX_TITLE_CHARS without breaking mid-word if possible
  if (t.length > MAX_TITLE_CHARS) {
    const cut = t.slice(0, MAX_TITLE_CHARS)
    const lastSpace = cut.lastIndexOf(" ")
    t = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd().replace(/[.!…]+$/, "").trimEnd()
  }

  // Reject generic or empty titles
  if (GENERIC_TITLE_PATTERN.test(t)) return ""

  // Reject refusal or conversational filler patterns
  if (
    /^(i\s+)?(can'?t|cannot|couldn'?t|unable|unfortunately|sorry|failed|no (title|meaningful)|here is|here's)/i.test(
      t,
    )
  ) {
    return ""
  }
  if (/\b(couldn'?t|cannot|unable to)\b/i.test(t)) return ""

  return t
}
