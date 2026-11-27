/**
 * Paper sizes, margins and the usable content area, in millimetres. The one
 * table the print stylesheet, the editor pages and image downscaling share.
 */
export type PublishingMargin = "compact" | "normal" | "wide"

export const PAPER_SIZES_MM: Readonly<Record<string, readonly [width: number, height: number]>> = {
  a4: [210, 297],
  "us-letter": [215.9, 279.4],
  legal: [215.9, 355.6],
  a3: [297, 420],
  a5: [148, 210],
  b5: [176, 250],
}

export const MARGINS_MM: Readonly<Record<PublishingMargin, number>> = { compact: 15, normal: 25, wide: 35 }

export interface PrintPageGeometry {
  widthMm: number
  heightMm: number
  marginMm: number
}

export function printPageGeometry(publishing?: { paperSize?: string; margin?: string }): PrintPageGeometry {
  const [widthMm, heightMm] = PAPER_SIZES_MM[publishing?.paperSize ?? "a4"] ?? PAPER_SIZES_MM.a4!
  const marginMm = MARGINS_MM[(publishing?.margin ?? "normal") as PublishingMargin] ?? MARGINS_MM.normal
  return { widthMm, heightMm, marginMm }
}

export function getContentArea(publishing?: { paperSize?: string; margin?: string }): { width: number; height: number } {
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  return { width: widthMm - 2 * marginMm, height: heightMm - 2 * marginMm }
}
