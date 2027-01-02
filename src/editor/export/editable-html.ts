import type { Value } from "platejs"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { coverWithFrontMatter, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml } from "@underleaf/document-export/print/print-front"
import { buildVariableContext, resolveBlockData } from "@underleaf/document-export/variables"
import { resolveFontFamily } from "@/lib/fonts"

type Publishing = UnderleafDocument["publishing"]
type Variables = UnderleafDocument["variables"]

export interface ExportFrontParts {
  html: string
  hasCover: boolean
  hasFrontMatter: boolean
  author?: string
  description?: string
}

export function exportFrontParts(title: string, publishing?: Publishing): ExportFrontParts {
  const front = publishing?.frontMatter
  const cover = coverWithFrontMatter(normalizeCoverPageConfig(publishing?.coverPage), front)
  const coverFont = cover?.fontFamily ? resolveFontFamily(cover.fontFamily) : undefined
  const coverHtml = cover?.enabled ? renderCoverHtml(cover, coverFont, { documentTitle: title }) : ""
  const frontMatterHtml = renderFrontMatterHtml(front, { afterCover: !!coverHtml })
  const author = cover?.author?.trim()
    || front?.authors?.map((entry) => entry.name.trim()).filter(Boolean).join(", ")
    || undefined
  const description = front?.abstract?.trim().replace(/\s+/g, " ")
    || front?.subtitle?.trim()
    || cover?.subject?.trim()
    || undefined
  return {
    html: coverHtml + frontMatterHtml,
    hasCover: Boolean(coverHtml),
    hasFrontMatter: Boolean(frontMatterHtml),
    author,
    description,
  }
}

export function exportFrontMatter(title: string, publishing?: Publishing): string {
  return exportFrontParts(title, publishing).html
}

export function resolveExportValue(value: Value, publishing?: Publishing, variables?: Variables): Value {
  const context = buildVariableContext(normalizeCoverPageConfig(publishing?.coverPage), variables ?? [])
  return value.map((node) => resolveBlockData(node, context))
}

export async function editableHtml(title: string, value: Value, publishing?: Publishing): Promise<string> {
  const { plateToHtml } = await import("./html")
  return exportFrontMatter(title, publishing) + await plateToHtml(value, { includeNodeMetadata: false, publishing })
}
