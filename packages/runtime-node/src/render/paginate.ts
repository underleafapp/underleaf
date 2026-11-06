import type { Page } from "playwright"

/**
 * Lay the print HTML out into pages before `page.pdf()`. This placeholder
 * leaves pagination to Chromium's native print; the Paged.js paginator
 * (footnotes, page references) replaces it.
 */
export async function paginate(_page: Page): Promise<{ pages?: number; pageOf: Record<string, number> }> {
  return { pageOf: {} }
}
