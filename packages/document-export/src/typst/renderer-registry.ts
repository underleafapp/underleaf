import { TYPST_INLINE_TYPES } from "./contract"
import { renderBarChart } from "./render-charts"
import { renderBibliography } from "./render-references"
import { renderTheorem } from "./render-theorem"
import { renderEntry } from "./render-entry"
import { renderColumn, renderColumnGroup, renderToggle } from "./render-layout"
import { renderDrawing, renderImage, renderMermaid, renderPlaceholder, mediaLinkCard } from "./render-media"
import { renderBlockquote, renderCodeBlock, renderEquation, renderFootnoteDefinition, renderFootnoteInput, renderHeading, renderHr, renderPageBreak, renderParagraph, renderPassthroughNode, renderCallout, renderToc } from "./render-text-blocks"
import { renderTable } from "./render-tables"
import { renderListRun } from "./render-lists"
import { serializeInline } from "./serialize-text"
import type { TypstRenderer } from "./types"

const inlineRenderer: TypstRenderer = (node, ctx) => serializeInline([node], ctx)

/** The explicit Typst export registry, assembled from domain renderers. */
export const typstNodeRenderers: Record<string, TypstRenderer> = {
  p: renderParagraph,
  h1: renderHeading,
  h2: renderHeading,
  h3: renderHeading,
  h4: renderHeading,
  h5: renderHeading,
  h6: renderHeading,
  blockquote: renderBlockquote,
  hr: renderHr,
  code_block: renderCodeBlock,
  code_line: renderPassthroughNode,
  code_syntax: renderPassthroughNode,
  li: (node, ctx) => renderListRun([node], ctx),
  lic: (node, ctx) => renderListRun([node], ctx),
  table: renderTable,
  tr: renderPassthroughNode,
  table_row: renderPassthroughNode,
  td: renderPassthroughNode,
  th: renderPassthroughNode,
  table_cell: renderPassthroughNode,
  table_header_cell: renderPassthroughNode,
  equation: renderEquation,
  callout: renderCallout,
  toc: renderToc,
  pagebreak: renderPageBreak,
  img: renderImage,
  video: (node, ctx) => mediaLinkCard(node, "Video", ctx),
  audio: (node, ctx) => mediaLinkCard(node, "Audio", ctx),
  file: (node, ctx) => mediaLinkCard(node, "File", ctx),
  media_embed: (node, ctx) => mediaLinkCard(node, "Embed", ctx),
  placeholder: renderPlaceholder,
  mermaid: renderMermaid,
  drawing: renderDrawing,
  barchart: renderBarChart,
  bibliography: renderBibliography,
  theorem: renderTheorem,
  entry: renderEntry,
  toggle: renderToggle,
  column_group: renderColumnGroup,
  column: renderColumn,
  footnoteDefinition: renderFootnoteDefinition,
  footnoteInput: renderFootnoteInput,
}

for (const inlineType of TYPST_INLINE_TYPES) typstNodeRenderers[inlineType] = inlineRenderer
