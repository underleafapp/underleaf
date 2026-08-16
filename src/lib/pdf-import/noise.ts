import type { RawLine } from "./line-model"

/**
 * Header/footer/page-number noise stripping for the deterministic engine.
 *
 * Operates across the whole document so repeated edge lines (running heads,
 * footers) can be recognized: a line near the top/bottom edge whose exact
 * text repeats on another page is almost certainly chrome, not content.
 * Bare page numbers change value every page, so they get their own test: a
 * digit in the same horizontal slot on `minOccurrences`+ pages whose values
 * form a plausible sequential run (steps bounded by PAGE_NUMBER_MAX_STEP) is
 * a page number. Anything that does not look sequential is kept — content
 * must never be lost to a chrome heuristic. Pure; page units match the
 * caller's coordinate space.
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
/** Horizontal bucket (page units) for matching a digit's slot across pages. */
const PAGE_NUMBER_SLOT_BUCKET = 40
/** Max |delta| between consecutive observed values for a slot to read as a run. */
const PAGE_NUMBER_MAX_STEP = 3

type EdgeSide = "top" | "bottom"

/** Which vertical edge band a line sits in, or null when it is mid-page. */
function edgeSideOf(line: RawLine, pageHeight: number, edgeRatio: number): EdgeSide | null {
  if (pageHeight <= 0) return null
  if (line.y < pageHeight * edgeRatio) return "top"
  if (line.y > pageHeight * (1 - edgeRatio)) return "bottom"
  return null
}

interface PageNumberSlot {
  /** Page number (1-based) → bare digit observed in this slot. */
  values: Map<number, number>
}

/**
 * A slot reads as a page-number run when bare digits sit at the same
 * horizontal position on at least `minOccurrences` pages and consecutive
 * observed values are plausibly sequential (|step| <= PAGE_NUMBER_MAX_STEP).
 * Anything else — a table's trailing value at the page bottom, a stray
 * digit — is kept.
 */
function isPageNumberRun(slot: PageNumberSlot, minOccurrences: number): boolean {
  if (slot.values.size < minOccurrences) return false
  const pages = [...slot.values.keys()].sort((a, b) => a - b)
  for (let i = 1; i < pages.length; i++) {
    const prev = slot.values.get(pages[i - 1]) ?? 0
    const curr = slot.values.get(pages[i]) ?? 0
    if (Math.abs(curr - prev) > PAGE_NUMBER_MAX_STEP) return false
  }
  return true
}

function slotKey(side: EdgeSide, line: RawLine): string {
  const bucket = Math.round(line.minX / PAGE_NUMBER_SLOT_BUCKET)
  return `${side}:${bucket}`
}

/**
 * Strip chrome lines from each page. Mutates nothing — returns new page
 * line arrays. A line is removed when it is a bare page number belonging to
 * a verified page-number run, or when its text repeats on
 * `minOccurrences`+ distinct pages in the same edge band. Content-bearing
 * lines are never removed: a page that is entirely "chrome-looking" keeps
 * its lines (the caller decides whether the page is blank).
 */
export function stripNoise(pages: PageLines[], options?: StripNoiseOptions): PageLines[] {
  const edgeRatio = options?.edgeRatio ?? DEFAULT_EDGE_RATIO
  const minOccurrences = options?.minOccurrences ?? DEFAULT_MIN_OCCURRENCES

  const edgeTextCounts = new Map<string, number>()
  const pageNumberSlots = new Map<string, PageNumberSlot>()
  for (const page of pages) {
    const seen = new Set<string>()
    for (const line of page.lines) {
      const side = edgeSideOf(line, page.pageHeight, edgeRatio)
      if (side === null) continue
      const text = line.text.trim()
      if (!text) continue
      if (PAGE_NUMBER_RE.test(text)) {
        const key = slotKey(side, line)
        let slot = pageNumberSlots.get(key)
        if (!slot) {
          slot = { values: new Map() }
          pageNumberSlots.set(key, slot)
        }
        slot.values.set(page.pageNumber, Number.parseInt(text, 10))
        continue
      }
      if (seen.has(text)) continue
      seen.add(text)
      edgeTextCounts.set(text, (edgeTextCounts.get(text) ?? 0) + 1)
    }
  }

  const pageNumberRuns = new Set<string>()
  for (const [key, slot] of pageNumberSlots) {
    if (isPageNumberRun(slot, minOccurrences)) pageNumberRuns.add(key)
  }

  return pages.map((page) => {
    const cleaned = page.lines.filter((line) => {
      const side = edgeSideOf(line, page.pageHeight, edgeRatio)
      if (side === null) return true
      const text = line.text.trim()
      if (PAGE_NUMBER_RE.test(text)) return !pageNumberRuns.has(slotKey(side, line))
      if ((edgeTextCounts.get(text) ?? 0) >= minOccurrences) return false
      return true
    })
    return { ...page, lines: cleaned }
  })
}
