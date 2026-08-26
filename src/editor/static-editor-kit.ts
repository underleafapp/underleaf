import { BaseAlignKit } from "@/components/editor/plugins/align-base-kit"
import { BaseBasicBlocksKit } from "@/components/editor/plugins/basic-blocks-base-kit"
import { BaseBasicMarksKit } from "@/components/editor/plugins/basic-marks-base-kit"
import { BaseCalloutKit } from "@/components/editor/plugins/callout-base-kit"
import { BaseCodeBlockKit } from "@/components/editor/plugins/code-block-base-kit"
import { BaseColumnKit } from "@/components/editor/plugins/column-base-kit"
import { BaseDateKit } from "@/components/editor/plugins/date-base-kit"
import { BaseFootnoteKit } from "@/components/editor/plugins/footnote-base-kit"
import { BaseFontKit } from "@/components/editor/plugins/font-base-kit"
import { BaseLineHeightKit } from "@/components/editor/plugins/line-height-base-kit"
import { BaseLinkKit } from "@/components/editor/plugins/link-base-kit"
import { BaseListKit } from "@/components/editor/plugins/list-base-kit"
import { MarkdownKit } from "@/components/editor/plugins/markdown-kit"
import { BaseMathKit } from "@/components/editor/plugins/math-base-kit"
import { BaseMediaKit } from "@/components/editor/plugins/media-base-kit"
import { BaseTableKit } from "@/components/editor/plugins/table-base-kit"
import { BaseTocKit } from "@/components/editor/plugins/toc-base-kit"
import { BaseToggleKit } from "@/components/editor/plugins/toggle-base-kit"

import { BaseAcademicKit } from "@/components/editor/plugins/academic-base-kit"
import { BaseChartKit } from "@/components/editor/plugins/chart-base-kit"
import { BaseDrawingKit } from "@/components/editor/plugins/drawing-base-kit"
import { BaseMermaidKit } from "@/components/editor/plugins/mermaid-base-kit"
import { BasePageBreakKit } from "@/components/editor/plugins/page-break-base-kit"

/**
 * Static plugin composition for non-interactive surfaces: Markdown/HTML/DOCX
 * serialization, imports and the read-only viewer.
 *
 * Must mirror EditorKit (src/editor/editor-kit.ts) — every interactive plugin
 * needs its base counterpart here or its content silently degrades on export.
 */
export const StaticEditorKit = [
  ...BaseBasicBlocksKit,
  ...BaseCodeBlockKit,
  ...BaseTableKit,
  ...BaseToggleKit,
  ...BaseTocKit,
  ...BaseMediaKit,
  ...BaseCalloutKit,
  ...BaseColumnKit,
  ...BaseMathKit,
  ...BaseDateKit,
  ...BaseLinkKit,
  ...BasePageBreakKit,
  ...BaseMermaidKit,
  ...BaseDrawingKit,
  ...BaseChartKit,
  ...BaseAcademicKit,

  ...BaseBasicMarksKit,
  ...BaseFontKit,

  ...BaseListKit,
  ...BaseAlignKit,
  ...BaseLineHeightKit,

  ...MarkdownKit,
  ...BaseFootnoteKit,
]
