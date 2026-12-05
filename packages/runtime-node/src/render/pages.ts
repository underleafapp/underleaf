import { RuntimeError } from "../errors"

/** Pages in a PDF this engine wrote (page objects are not hidden in object streams). */
export function countPdfPages(bytes: Uint8Array): number {
  const text = Buffer.from(bytes).toString("latin1")
  return (text.match(/\/Type\s*\/Page(?![a-z])/g) ?? []).length
}

export const DEFAULT_PNG_PPI = 144
const MIN_PPI = 36
const MAX_PPI = 600
const MAX_PAGE_PIXELS = 40_000_000
const MAX_TOTAL_PIXELS = 200_000_000

export function assertPpi(ppi: number | undefined): number {
  const value = ppi ?? DEFAULT_PNG_PPI
  if (!Number.isInteger(value) || value < MIN_PPI || value > MAX_PPI) {
    throw new RuntimeError("INVALID_INPUT", `PNG resolution must be an integer from ${MIN_PPI} to ${MAX_PPI} PPI.`)
  }
  return value
}

/** Requested pages, sorted, each once; the engine checks them against the page count. */
export function requestedPages(requested: readonly number[] | undefined): number[] | undefined {
  if (!requested) return undefined
  const seen = new Set<number>()
  for (const page of requested) {
    if (!Number.isInteger(page) || page < 1) throw new RuntimeError("INVALID_INPUT", `Requested PNG page ${String(page)} is not a page number.`)
    if (seen.has(page)) throw new RuntimeError("INVALID_INPUT", `PNG page ${page} was requested more than once.`)
    seen.add(page)
  }
  if (seen.size === 0) throw new RuntimeError("INVALID_INPUT", "PNG rendering requires at least one selected page.")
  return [...seen].sort((left, right) => left - right)
}

/** Refuse page images too large to hold, before laying anything out. */
export function assertPixelBudget(pageSizeMm: readonly [number, number], ppi: number, pages: number | undefined): void {
  const width = Math.round((pageSizeMm[0] / 25.4) * ppi)
  const height = Math.round((pageSizeMm[1] / 25.4) * ppi)
  if (width * height > MAX_PAGE_PIXELS || (pages !== undefined && width * height * pages > MAX_TOTAL_PIXELS)) {
    throw new RuntimeError("INVALID_INPUT", "The requested PNG pages exceed the safe pixel limit. Select fewer pages or a lower PPI.")
  }
}
