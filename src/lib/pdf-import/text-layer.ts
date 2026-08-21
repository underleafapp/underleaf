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
  dir?: "ltr" | "rtl" | "ttb"
  hasEOL?: boolean
}

export interface PdfTextStyle {
  fontFamily?: string
  vertical?: boolean
}

const LIGATURES: Record<string, string> = {
  "ﬀ": "ff",
  "ﬁ": "fi",
  "ﬂ": "fl",
  "ﬃ": "ffi",
  "ﬄ": "ffl",
  "ﬅ": "ft",
  "ﬆ": "st",
}

function normalizePdfText(value: string): string {
  return value
    .replace(/[ﬀﬁﬂﬃﬄﬅﬆ]/g, (character) => LIGATURES[character] ?? character)
    .replace(/\u00ad/g, "")
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
}

function multiplyMatrices(first: number[], second: number[]): number[] {
  return [
    first[0] * second[0] + first[2] * second[1],
    first[1] * second[0] + first[3] * second[1],
    first[0] * second[2] + first[2] * second[3],
    first[1] * second[2] + first[3] * second[3],
    first[0] * second[4] + first[2] * second[5] + first[4],
    first[1] * second[4] + first[3] * second[5] + first[5],
  ]
}

/**
 * Extract fragments from a PDF.js page's text content. PDF.js returns text
 * matrices in PDF/user-space coordinates, so callers must provide the page
 * viewport transform to put text in the same top-left coordinate system as
 * rendered figures and page thumbnails. The identity default keeps this
 * adapter useful in pure unit tests and for already-normalized callers.
 */
export function textContentToFragments(
  items: PdfTextItem[],
  viewportTransform: number[] = [1, 0, 0, 1, 0, 0],
  styles: Record<string, PdfTextStyle> = {},
): RawFragment[] {
  const fragments: RawFragment[] = []
  for (const item of items) {
    const text = normalizePdfText(item.str ?? "")
    if (!text || !Array.isArray(item.transform) || item.transform.length < 6) continue
    const [a, b, c, d, e, f] = multiplyMatrices(viewportTransform, item.transform)
    const size = Math.max(Math.hypot(a, b), Math.hypot(c, d), item.height > 0 ? item.height : 10)
    const family = styles[item.fontName]?.fontFamily ?? ""
    const fontMetadata = `${item.fontName || ""} ${family}`
    fragments.push({
      text,
      x: e,
      y: f,
      width: item.width > 0 ? item.width : text.length * size * 0.5,
      height: item.height > 0 ? item.height : size,
      bold: BOLD_FONT_RE.test(fontMetadata),
      monospace: MONOSPACE_FONT_RE.test(fontMetadata),
      size,
      dir: item.dir ?? (styles[item.fontName]?.vertical ? "ttb" : undefined),
      hasEOL: item.hasEOL,
    })
  }
  return fragments
}
