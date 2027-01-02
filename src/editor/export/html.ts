import { createElement, type ReactNode } from "react"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { createHtmlCodec, type PlateToHtmlOptions as BasePlateToHtmlOptions } from "@underleaf/document-export/html"
import { nodeChildren, nodeType } from "@underleaf/document-export/node-utils"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, findBibliography } from "@underleaf/document-core/references"
import { loadCitationStyle } from "@underleaf/document-core/citation-format"
import { StaticEditorKit } from "@/editor/static-editor-kit"
import { StaticExportContext, ViewPublishingContext } from "@/features/page-view/view-publishing"

export interface PlateToHtmlOptions extends BasePlateToHtmlOptions {
  /** Publishing settings for theme-aware charts, plots, Mermaid diagrams, TOC, and heading numbers. */
  publishing?: Partial<PublishingSettings>
}

/** Bind shared serialization to the browser's complete static editor kit. */
const codec = createHtmlCodec({ plugins: StaticEditorKit })
export const plateToHtml = async (value: Parameters<typeof codec.plateToHtml>[0], options?: PlateToHtmlOptions) => {
  const hasPlot = (node: unknown): boolean => nodeType(node) === "plot" || nodeChildren(node).some(hasPlot)
  const bibliography = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(findBibliography(value))
  await Promise.all([
    value.some(hasPlot) ? import("@/lib/markdown-parse").then(({ loadDocumentWasm }) => loadDocumentWasm()) : undefined,
    bibliography.success && bibliography.data.entries.length ? loadCitationStyle(bibliography.data.style ?? "ieee") : undefined,
  ])
  const { publishing, wrapper, ...rest } = options ?? {}
  const wrap: ((element: ReactNode) => ReactNode) | undefined = publishing !== undefined
    ? (element) => createElement(
        StaticExportContext.Provider,
        { value: true },
        createElement(
          ViewPublishingContext.Provider,
          { value: publishing as PublishingSettings },
          wrapper ? wrapper(element) : element,
        ),
      )
    : wrapper
  return codec.plateToHtml(value, { ...rest, wrapper: wrap })
}
export const htmlToPlateValue = codec.htmlToPlateValue
export const htmlToPlateClipboardValue = codec.htmlToPlateClipboardValue
export const wrapHtmlDocument = codec.wrapHtmlDocument
