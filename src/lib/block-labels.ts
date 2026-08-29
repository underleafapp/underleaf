import type { Block } from "@/types/block"
import { sanitizeLabel } from "@/lib/templates/escape-typst"
import { renderMarkdown } from "@/lib/templates/markdown"
import { sectionEmitsOutput, sectionLabelIsReferenceable } from "@/lib/templates/block-variants"

export interface BlockLabel {
  label: string
  type: string
  description?: string
}

/**
 * Label-affecting PDF options. When a numbering family is disabled the
 * renderer wraps labels in `numbering: none` figures, which Typst refuses to
 * reference ("cannot reference figure without numbering" — pinned in
 * ref-labels-wasm.test.ts), so those targets must not be offered.
 * `undefined` means the option is enabled (the PdfOptions defaults).
 */
export interface BlockLabelOptions {
  /** Omitted means headings are unnumbered and cannot be Typst references. */
  headingNumbering?: string
  figureLabels?: boolean
  tableLabels?: boolean
  mathLabels?: boolean
}

function blockDescription(block: Block): string | undefined {
  const data = block.data as Record<string, unknown>
  if (block.type === "heading") {
    const text = typeof data.text === "string" ? data.text.trim() : ""
    return text || undefined
  }
  if (block.type === "section") {
    const heading = typeof data.heading === "string" ? data.heading.trim() : ""
    return heading || undefined
  }
  const caption = typeof data.caption === "string" ? data.caption.trim() : ""
  return caption || undefined
}

function str(data: Record<string, unknown>, key: string): string {
  return typeof data[key] === "string" ? (data[key] as string) : ""
}

// Emission rules live in the renderers (block-variants.ts / render.ts) and
// are imported here, never re-mirrored, so the picker cannot drift from what
// the PDF actually emits. What the picker still encodes on top of emission is
// referenceability: a label that compiles into `#ref` output.

function headingEmitsLabel(data: Record<string, unknown>): boolean {
  if (data.variant === "decorative") return false
  return !!str(data, "text").trim()
}

function sectionEmitsLabel(data: Record<string, unknown>, opts?: BlockLabelOptions): boolean {
  // The renderer checks the markdown-rendered content, so render it first —
  // sectionEmitsOutput sees exactly the string renderSection checks.
  return (
    !!opts?.headingNumbering &&
    sectionLabelIsReferenceable(data) &&
    sectionEmitsOutput({ ...data, content: renderMarkdown(str(data, "content")) })
  )
}

function figureEmitsLabel(data: Record<string, unknown>, opts?: BlockLabelOptions): boolean {
  return !!str(data, "_imageId") && opts?.figureLabels !== false
}

function mathEmitsLabel(data: Record<string, unknown>, opts?: BlockLabelOptions): boolean {
  // Truthiness mirrors renderMath's `isBlock ?` check — a non-boolean or
  // missing value renders as inline math, whose label is un-referenceable.
  if (!data.isBlock) return false
  if (!str(data, "equation").trim()) return false
  return opts?.mathLabels !== false
}

function codeEmitsLabel(_data: Record<string, unknown>, opts?: BlockLabelOptions): boolean {
  return opts?.figureLabels !== false
}

function tableEmitsLabel(_data: Record<string, unknown>, opts?: BlockLabelOptions): boolean {
  return opts?.tableLabels !== false
}

const labelEmitting: Record<
  string,
  (data: Record<string, unknown>, opts?: BlockLabelOptions) => boolean
> = {
  heading: headingEmitsLabel,
  section: sectionEmitsLabel,
  image: figureEmitsLabel,
  mermaid: figureEmitsLabel,
  drawing: figureEmitsLabel,
  code: codeEmitsLabel,
  table: tableEmitsLabel,
  math: mathEmitsLabel,
}

export function collectBlockLabels(blocks: Block[], opts?: BlockLabelOptions): BlockLabel[] {
  const seen = new Set<string>()
  const labels: BlockLabel[] = []
  for (const block of blocks || []) {
    if (block.disabled) continue
    const data = block.data as Record<string, unknown>
    const raw = str(data, "label")
    const label = sanitizeLabel(raw)
    if (!label || seen.has(label)) continue
    const emits = labelEmitting[block.type]
    if (!emits || !emits(data, opts)) continue
    seen.add(label)
    labels.push({ label, type: block.type, description: blockDescription(block) })
  }
  return labels.sort((a, b) => a.label.localeCompare(b.label))
}
