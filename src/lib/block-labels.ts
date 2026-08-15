import type { Block } from "@/types/block"
import { sanitizeLabel } from "@/lib/templates/escape-typst"
import { renderMarkdown } from "@/lib/templates/markdown"

export interface BlockLabel {
  label: string
  type: string
  description?: string
}

function blockDescription(block: Block): string | undefined {
  const data = block.data as Record<string, unknown>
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

// Mirrors renderSection: a section only emits its label when it renders
// non-empty output. Decorative variants emit a plain block that Typst
// refuses to reference ("cannot reference block"), so they are excluded.
function sectionEmitsLabel(data: Record<string, unknown>): boolean {
  if (data.variant === "decorative") return false
  if (str(data, "heading").trim()) return true
  if (str(data, "backgroundColor").trim()) return true
  return !!renderMarkdown(str(data, "content")).trim()
}

// Mirrors renderImage/renderMermaidBlock/renderDrawingBlock: without an
// uploaded image the renderer emits nothing, so the label never appears.
function figureEmitsLabel(data: Record<string, unknown>): boolean {
  return !!str(data, "_imageId")
}

// Mirrors renderMath: only block equations emit labels; inline equations
// are unnumbered and Typst refuses references to them.
function mathEmitsLabel(data: Record<string, unknown>): boolean {
  if (data.isBlock === false) return false
  return !!str(data, "equation").trim()
}

const labelEmitting: Record<string, (data: Record<string, unknown>) => boolean> = {
  section: sectionEmitsLabel,
  image: figureEmitsLabel,
  mermaid: figureEmitsLabel,
  drawing: figureEmitsLabel,
  math: mathEmitsLabel,
}

export function collectBlockLabels(blocks: Block[]): BlockLabel[] {
  const seen = new Set<string>()
  const labels: BlockLabel[] = []
  for (const block of blocks || []) {
    if (block.disabled) continue
    const data = block.data as Record<string, unknown>
    const raw = str(data, "label")
    const label = sanitizeLabel(raw)
    if (!label || seen.has(label)) continue
    const emits = labelEmitting[block.type]
    if (emits && !emits(data)) continue
    seen.add(label)
    labels.push({ label, type: block.type, description: blockDescription(block) })
  }
  return labels.sort((a, b) => a.label.localeCompare(b.label))
}