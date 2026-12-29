import modelConstants from "@underleaf/document-core/model-constants.json"

/**
 * Paper sizes and margins, in millimetres. The one table the print
 * stylesheet and the editor pages share.
 */
export type PublishingMargin = "compact" | "normal" | "wide"

export const PAPER_SIZES_MM: Readonly<Record<string, readonly [width: number, height: number]>> = modelConstants.paperSizesMm as unknown as Readonly<Record<string, readonly [number, number]>>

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
