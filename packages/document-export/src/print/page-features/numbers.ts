import type { ReferenceNumbering } from "@underleaf/document-core/numbering"

/**
 * Numbers written as text. They come from `computeReferenceNumbering`, the
 * same rules the editor shows, so no CSS counters are involved.
 */

type Rec = Record<string, unknown>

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
