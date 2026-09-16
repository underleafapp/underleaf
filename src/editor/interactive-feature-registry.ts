import { HistoryPlugin, TrailingBlockPlugin } from "platejs"

import { AlignKit } from "@/components/editor/plugins/align-kit"
import { AutoformatKit } from "@/components/editor/plugins/autoformat-kit"
import { BasicBlocksKit } from "@/components/editor/plugins/basic-blocks-kit"
import { BasicMarksKit } from "@/components/editor/plugins/basic-marks-kit"
import { BlockSelectionKit } from "@/components/editor/plugins/block-selection-kit"
import { createInteractiveCalloutKit } from "@/editor/features/callout/callout-element"
import { CodeBlockKit } from "@/components/editor/plugins/code-block-kit"
import { ColumnKit } from "@/components/editor/plugins/column-kit"
import { DateKit } from "@/components/editor/plugins/date-kit"
import { DndKit } from "@/components/editor/plugins/dnd-kit"
import { ExitBreakKit } from "@/components/editor/plugins/exit-break-kit"
import { FloatingToolbarKit } from "@/components/editor/plugins/floating-toolbar-kit"
import { FixedToolbarKit } from "@/components/editor/plugins/fixed-toolbar-kit"
import { FontKit } from "@/components/editor/plugins/font-kit"
import { FootnoteKit } from "@/components/editor/plugins/footnote-kit"
import { IndentKit } from "@/components/editor/plugins/indent-kit"
import { LineHeightKit } from "@/components/editor/plugins/line-height-kit"
import { LinkKit } from "@/components/editor/plugins/link-kit"
import { ListKit } from "@/components/editor/plugins/list-kit"
import { MathKit } from "@/components/editor/plugins/math-kit"
import { MediaKit } from "@/components/editor/plugins/media-kit"
import { MarkdownPluginConfig } from "@/components/editor/plugins/markdown-kit"
import { SlashKit } from "@/components/editor/plugins/slash-kit"
import { TableKit } from "@/components/editor/plugins/table-kit"
import { TocKit } from "@/components/editor/plugins/toc-kit"
import { ToggleKit } from "@/components/editor/plugins/toggle-kit"
import { PageBreakKit } from "@/components/editor/plugins/page-break-kit"

import { INTERACTIVE_CUSTOM_NODE_REGISTRY } from "./document/interactive-node-registry"
import {
  createSurfaceFeatureRegistry,
  type SurfaceFeaturePluginBindings,
} from "./editor-feature-surface"

const customFeatureBindings = Object.fromEntries(
  INTERACTIVE_CUSTOM_NODE_REGISTRY.map((node) => [`custom:${node.type}`, node.editorKit]),
) as SurfaceFeaturePluginBindings

/** Interactive package bindings projected through the canonical descriptor order. */
const interactiveFeatureBindings: SurfaceFeaturePluginBindings = {
  "block-selection": BlockSelectionKit,
  history: [HistoryPlugin],
  "basic-blocks": BasicBlocksKit,
  "code-block": CodeBlockKit,
  table: TableKit,
  toggle: ToggleKit,
  toc: TocKit,
  media: MediaKit,
  callout: createInteractiveCalloutKit(),
  column: ColumnKit,
  math: MathKit,
  date: DateKit,
  link: LinkKit,
  "page-break": PageBreakKit,
  ...customFeatureBindings,
  "basic-marks": BasicMarksKit,
  font: FontKit,
  list: ListKit,
  align: AlignKit,
  "line-height": LineHeightKit,
  indent: IndentKit,
  slash: SlashKit,
  autoformat: AutoformatKit,
  dnd: DndKit,
  "exit-break": ExitBreakKit,
  "trailing-block": [TrailingBlockPlugin],
  footnote: FootnoteKit,
  markdown: [MarkdownPluginConfig],
  "fixed-toolbar": FixedToolbarKit,
  "floating-toolbar": FloatingToolbarKit,
}

/** Interactive feature registrations in descriptor-defined order. */
export const INTERACTIVE_EDITOR_FEATURE_REGISTRY = createSurfaceFeatureRegistry(
  "interactive",
  interactiveFeatureBindings,
)
