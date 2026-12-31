import type { Value } from "platejs"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { coverWithFrontMatter, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml } from "@underleaf/document-export/print/print-front"
import { buildVariableContext, resolveBlockData } from "@underleaf/document-export/variables"

type Publishing = UnderleafDocument["publishing"]
type Variables = UnderleafDocument["variables"]

export function exportFrontMatter(title: string, publishing?: Publishing): string {
  const front = publishing?.frontMatter
  const cover = coverWithFrontMatter(normalizeCoverPageConfig(publishing?.coverPage), front)
  const coverHtml = cover?.enabled ? renderCoverHtml(cover, undefined, { documentTitle: title }) : ""
  return coverHtml + renderFrontMatterHtml(front, { afterCover: !!coverHtml })
}

export function resolveExportValue(value: Value, publishing?: Publishing, variables?: Variables): Value {
  const context = buildVariableContext(normalizeCoverPageConfig(publishing?.coverPage), variables ?? [])
  return value.map((node) => resolveBlockData(node, context))
}

export async function editableHtml(title: string, value: Value, publishing?: Publishing): Promise<string> {
  const { plateToHtml } = await import("./html")
  return exportFrontMatter(title, publishing) + await plateToHtml(value, { includeNodeMetadata: false })
}
