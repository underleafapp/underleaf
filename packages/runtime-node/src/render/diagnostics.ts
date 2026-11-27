import type { Diagnostic } from "@underleaf/contracts/agent/results"

type ExportFormat = "html" | "docx"

interface LossCount {
  code: string
  label: string
  count: number
}

interface AssetKind {
  nodeId: string
  mimeType: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Describe the format-specific information that cannot be represented faithfully. */
export function exportDiagnostics(
  content: readonly unknown[],
  format: ExportFormat,
  assets: readonly AssetKind[] = [],
): Diagnostic[] {
  const counts = new Map<string, LossCount>()
  const assetsByNodeId = new Map(assets.map((asset) => [asset.nodeId, asset]))
  const add = (code: string, label: string): void => {
    const existing = counts.get(code)
    counts.set(code, { code, label, count: (existing?.count ?? 0) + 1 })
  }

  const pending: unknown[] = []
  for (let index = content.length - 1; index >= 0; index -= 1) pending.push(content[index])
  while (pending.length > 0) {
    const candidate = pending.pop()
    if (!isRecord(candidate)) continue
    if (Array.isArray(candidate.children)) {
      for (let index = candidate.children.length - 1; index >= 0; index -= 1) {
        pending.push(candidate.children[index])
      }
    }

    switch (candidate.type) {
      case "equation":
      case "inline_equation":
        if (format === "docx") add("docx-equation-as-text", "equation is preserved as LaTeX text rather than a native Word equation")
        break
      case "video":
      case "audio":
      case "media_embed":
        if (format === "docx") add("docx-media-as-link", "media playback is represented by its source link in Word")
        break
      case "drawing":
        if (format === "docx") add("docx-drawing-rasterized", "drawing is embedded as a static image in Word; editable strokes are not retained")
        break
      case "footnoteDefinition":
        if (format === "docx") add("docx-footnote-flattened", "footnote references and definitions are preserved as readable text in Word")
        break
      case "footnoteReference":
        if (format === "docx") add("docx-footnote-flattened", "footnote references and definitions are preserved as readable text in Word")
        break
      case "mermaid":
        if (format === "docx") add("docx-diagram-rasterized", "diagram is embedded as a static image in Word; its source is included as text")
        break
      case "img":
        if (format === "docx" && typeof candidate.id === "string" && assetsByNodeId.get(candidate.id)?.mimeType.toLowerCase() === "image/gif") {
          add("docx-animation-flattened", "animated GIF is flattened to a still image in Word")
        }
        break
    }
  }

  return [...counts.values()].map(({ code, label, count }) => ({
    code,
    severity: "info",
    message: `${count} item${count === 1 ? "" : "s"}: ${label}.`,
  }))
}
