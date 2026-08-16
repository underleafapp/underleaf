import type { RawLine } from "./line-model"

/**
 * Header/footer/page-number noise stripping for the deterministic engine.
 *
 * Operates across the whole document so repeated edge lines (running heads,
 * footers, page numbers) can be recognized: a line near the top/bottom edge
 * whose exact text repeats on another page is almost certainly chrome, not
 * content. Pure; page units match the caller's coordinate space.
 */

export interface PageLines {
  pageNumber: number
  pageHeight: number
  lines: RawLine[]
}

export interface StripNoiseOptions {
  /** Fraction of page height that counts as the top/bottom edge. */
  edgeRatio?: number
  /** Minimum pages on which a repeated edge line must appear to be chrome. */
  minOccurrences?: number
}

const DEFAULT_EDGE_RATIO = 0.12
const DEFAULT_MIN_OCCURRENCES = 2

const PAGE_NUMBER_RE = /^\s*\d{1,4}\s*$/

function isInEdge(line: RawLine, pageHeight: number, edgeRatio: number): boolean {
  if (pageHeight <= 0) return false
  return line.y < pageHeight * edgeRatio || line.y > pageHeight * (1 - edgeRatio)
}

/**
 * Strip chrome lines from each page. Mutates nothing — returns new page
 * line arrays. A line is removed when it is a bare page number in the edge
 * band, or when its text repeats on `minOccurrences`+ distinct pages in the
 * same edge band. Content-bearing lines are never removed: a page that is
 * entirely "chrome-looking" keeps its lines (the caller decides whether the
 * page is blank).
 */
export function stripNoise(pages: PageLines[], options?: StripNoiseOptions): PageLines[] {
  const edgeRatio = options?.edgeRatio ?? DEFAULT_EDGE_RATIO
  const minOccurrences = options?.minOccurrences ?? DEFAULT_MIN_OCCURRENCES

  const edgeTextCounts = new Map<string, number>()
  for (const page of pages) {
    const seen = new Set<string>()
    for (const line of page.lines) {
      if (!isInEdge(line, page.pageHeight, edgeRatio)) continue
      const text = line.text.trim()
      if (!text) continue
      if (seen.has(text)) continue
      seen.add(text)
      edgeTextCounts.set(text, (edgeTextCounts.get(text) ?? 0) + 1)
    }
  }

  return pages.map((page) => {
    const cleaned = page.lines.filter((line) => {
      if (!isInEdge(line, page.pageHeight, edgeRatio)) return true
      const text = line.text.trim()
      if (PAGE_NUMBER_RE.test(text)) return false
      if ((edgeTextCounts.get(text) ?? 0) >= minOccurrences) return false
      return true
    })
    return { ...page, lines: cleaned }
  })
}
