import type { RawFragment } from "./line-model"

/**
 * pdfjs adapter for the deterministic engine. Converts a page's text
 * content into the DOM-free fragment model used by the pure pipeline.
 */

const BOLD_FONT_RE = /\b(Bold|Black|Heavy|Demi|Medium)\b/i
const MONOSPACE_FONT_RE = /\b(Courier|Consolas|Mono|Monaco|Menlo|SFMono|Code\b)/i

export interface PdfTextItem {
  str: string
  transform: number[]
  width: number
  height: number
  fontName: string
}

/**
 * Extract fragments from a pdfjs page's text content. Rotated fragments
 * (non-zero `b`/`c` in the transform) are included with their placed
 * position — `transform[4]/[5]` are always the translation.
 */
export function textContentToFragments(items: PdfTextItem[]): RawFragment[] {
  const fragments: RawFragment[] = []
  for (const item of items) {
    if (!item.str) continue
    const [a, , , , e, f] = item.transform
    const size = Math.abs(a) > 0 ? Math.abs(a) : (item.height > 0 ? item.height : 10)
    fragments.push({
      text: item.str,
      x: e,
      y: f,
      width: item.width > 0 ? item.width : item.str.length * size * 0.5,
      height: item.height > 0 ? item.height : size,
      bold: BOLD_FONT_RE.test(item.fontName || ""),
      monospace: MONOSPACE_FONT_RE.test(item.fontName || ""),
      size,
    })
  }
  return fragments
}
