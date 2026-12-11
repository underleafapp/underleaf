import type { ReferenceNumbering } from "@underleaf/document-core/numbering"

/**
 * Numbers the print engine writes as text. They come from
 * `computeReferenceNumbering`, the same rules the editor shows, so the PDF
 * never relies on CSS counters (which Paged.js resets per page fragment).
 */

type Rec = Record<string, unknown>

/** Anchor id of a block in the print HTML (the static renderer's convention). */
export function blockAnchor(id: string): string {
  return `block-${id}`
}

/** "2.1" for a numbered heading, undefined without heading numbering. */
export function headingNumber(node: Rec, numbering: ReferenceNumbering): string | undefined {
  const direct = numbering.headingNumbers.get(node)
  if (direct !== undefined) return direct
  // The node may be a copy (prepared values copy changed subtrees): look it up by id.
  if (numbering.headingNumbers.size === 0 || typeof node.id !== "string") return undefined
  const target = numbering.byId.get(node.id)
  // Only a numbered heading's label is "Section <number>"; others carry their title.
  return target?.kind === "heading" && target.numberLabel !== undefined && target.label === `Section ${target.numberLabel}` ? target.numberLabel : undefined
}

/**
 * "Figure 2", "Table 1": the label a caption starts with. Undefined for a
 * node that is not numbered (no caption and never referenced).
 */
export function captionLabel(node: Rec, numbering: ReferenceNumbering): string | undefined {
  if (typeof node.id !== "string") return undefined
  const target = numbering.byId.get(node.id)
  if (!target || target.provisional || (target.kind !== "figure" && target.kind !== "table")) return undefined
  return target.label
}
