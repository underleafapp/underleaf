import { HistoryPlugin, TrailingBlockPlugin } from "platejs"

import { AlignKit } from "@/components/editor/plugins/align-kit"
import { AutoformatKit } from "@/components/editor/plugins/autoformat-kit"
import { BasicBlocksKit } from "@/components/editor/plugins/basic-blocks-kit"
import { BasicMarksKit } from "@/components/editor/plugins/basic-marks-kit"
import { BlockSelectionKit } from "@/components/editor/plugins/block-selection-kit"
import { CalloutKit } from "@/components/editor/plugins/callout-kit"
import { CodeBlockKit } from "@/components/editor/plugins/code-block-kit"
import { ColumnKit } from "@/components/editor/plugins/column-kit"
import { DateKit } from "@/components/editor/plugins/date-kit"
import { DndKit } from "@/components/editor/plugins/dnd-kit"
import { ExitBreakKit } from "@/components/editor/plugins/exit-break-kit"
import { FixedToolbarKit } from "@/components/editor/plugins/fixed-toolbar-kit"
import { FloatingToolbarKit } from "@/components/editor/plugins/floating-toolbar-kit"
import { FontKit } from "@/components/editor/plugins/font-kit"
import { FootnoteKit } from "@/components/editor/plugins/footnote-kit"
import { IndentKit } from "@/components/editor/plugins/indent-kit"
import { LineHeightKit } from "@/components/editor/plugins/line-height-kit"
import { LinkKit } from "@/components/editor/plugins/link-kit"
import { ListKit } from "@/components/editor/plugins/list-kit"
import { MarkdownKit } from "@/components/editor/plugins/markdown-kit"
import { MathKit } from "@/components/editor/plugins/math-kit"
import { MediaKit } from "@/components/editor/plugins/media-kit"
import { SlashKit } from "@/components/editor/plugins/slash-kit"
import { TableKit } from "@/components/editor/plugins/table-kit"
import { TocKit } from "@/components/editor/plugins/toc-kit"
import { ToggleKit } from "@/components/editor/plugins/toggle-kit"

import { AcademicKit } from "@/components/editor/plugins/academic-kit"
import { ChartKit } from "@/components/editor/plugins/chart-kit"
import { DrawingKit } from "@/components/editor/plugins/drawing-kit"
import { MermaidKit } from "@/components/editor/plugins/mermaid-kit"
import { PageBreakKit } from "@/components/editor/plugins/page-break-kit"

/**
 * Single source of truth for Underleaf editor plugins.
 *
 * Every document surface (editor route, exports, static viewer) composes from
 * this list. Add product-specific plugins in UnderleafKit, not inline.
 */
export const EditorKit = [
  // Selection must be registered before element plugins that provide their
  // own select-all behavior (notably tables, code blocks, and columns).
  // Keeping this first makes Cmd/Ctrl+A deterministic across block types.
  ...BlockSelectionKit,
  // Keep Slate history in the shared kit so every editor surface has the
  // same undo/redo semantics, including keyboard shortcuts and toolbar actions.
  HistoryPlugin,

  // Elements
  ...BasicBlocksKit,
  ...CodeBlockKit,
  ...TableKit,
  ...ToggleKit,
  ...TocKit,
  ...MediaKit,
  ...CalloutKit,
  ...ColumnKit,
  ...MathKit,
  ...DateKit,
  ...LinkKit,
  ...PageBreakKit,
  ...MermaidKit,
  ...DrawingKit,
  ...ChartKit,
  ...AcademicKit,

  // Marks
  ...BasicMarksKit,
  ...FontKit,

  // Block style
  ...ListKit,
  ...AlignKit,
  ...LineHeightKit,
  ...IndentKit,

  // Editing
  ...SlashKit,
  ...AutoformatKit,
  ...DndKit,
  ...ExitBreakKit,
  TrailingBlockPlugin,

  // Parsers
  ...MarkdownKit,
  ...FootnoteKit,

  // UI
  ...FixedToolbarKit,
  ...FloatingToolbarKit,
]

export type UnderleafPluginConfig = (typeof EditorKit)[number]
