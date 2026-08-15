import type { Block } from "@/types/block"
import { sanitizeLabel } from "@/lib/templates/escape-typst"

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

export function collectBlockLabels(blocks: Block[]): BlockLabel[] {
  const seen = new Set<string>()
  const labels: BlockLabel[] = []
  for (const block of blocks || []) {
    if (block.disabled) continue
    const data = block.data as Record<string, unknown>
    const raw = typeof data.label === "string" ? data.label : ""
    const label = sanitizeLabel(raw)
    if (!label || seen.has(label)) continue
    seen.add(label)
    labels.push({ label, type: block.type, description: blockDescription(block) })
  }
  return labels.sort((a, b) => a.label.localeCompare(b.label))
}