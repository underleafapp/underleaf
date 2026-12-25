import { HistoryPlugin, TrailingBlockPlugin } from "platejs"

import { AlignKit } from "@/components/editor/plugins/align-kit"
import { AutoformatKit } from "@/components/editor/plugins/autoformat-kit"
import { BasicBlocksKit } from "@/components/editor/plugins/basic-blocks-kit"
import { BasicMarksKit } from "@/components/editor/plugins/basic-marks-kit"
import { BlockSelectionKit } from "@/components/editor/plugins/block-selection-kit"
import { CalloutElement } from "@/editor/features/callout/callout-element"
import { CalloutPlugin } from "@platejs/callout/react"
import { CodeBlockKit } from "@/components/editor/plugins/code-block-kit"
import { ColumnKit } from "@/components/editor/plugins/column-kit"
import { DateKit } from "@/components/editor/plugins/date-kit"
import { DndKit } from "@/components/editor/plugins/dnd-kit"
import { ExitBreakKit } from "@/components/editor/plugins/exit-break-kit"
import { FloatingToolbarKit } from "@/components/editor/plugins/floating-toolbar-kit"
import { FontKit } from "@/components/editor/plugins/font-kit"
import { FootnoteKit } from "@/components/editor/plugins/footnote-kit"
import { ReferencesKit } from "@/editor/features/references/interactive"
import { TheoremKit } from "@/editor/features/theorem/interactive"
import { EntryKit } from "@/editor/features/entry/interactive"
import { IndentKit } from "@/components/editor/plugins/indent-kit"
import { LineHeightKit } from "@/components/editor/plugins/line-height-kit"
import { LinkKit } from "@/components/editor/plugins/link-kit"
import { ListKit } from "@/components/editor/plugins/list-kit"
import { MathKit } from "@/components/editor/plugins/math-kit"
import { MediaKit } from "@/components/editor/plugins/media-kit"
import { SlashKit } from "@/components/editor/plugins/slash-kit"
import { TableKit } from "@/components/editor/plugins/table-kit"
import { TocKit } from "@/components/editor/plugins/toc-kit"
import { ToggleKit } from "@/components/editor/plugins/toggle-kit"
import { UndoPausePlugin } from "@/components/editor/plugins/undo-pause-plugin"
import { SelectionSyncPlugin } from "@/components/editor/plugins/selection-sync-plugin"
import { PageBreakKit } from "@/components/editor/plugins/page-break-kit"
import { ChangeMarksKit } from "@/features/review/change-marks-kit"
import { FindKit } from "@/components/editor/plugins/find-kit"
import { DataImagesPlugin } from "@/components/editor/plugins/data-images-plugin"
import { ClipboardOutPlugin } from "@/components/editor/plugins/clipboard-out-plugin"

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
  history: [HistoryPlugin, UndoPausePlugin, SelectionSyncPlugin],
  "basic-blocks": BasicBlocksKit,
  "code-block": CodeBlockKit,
  table: TableKit,
  toggle: ToggleKit,
  toc: TocKit,
  media: [...MediaKit, DataImagesPlugin, ClipboardOutPlugin],
  callout: [CalloutPlugin.withComponent(CalloutElement)],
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
  references: ReferencesKit,
  theorem: TheoremKit,
  entry: EntryKit,
  "floating-toolbar": FloatingToolbarKit,
  // Both draw over the text without changing it: matches, and what agents changed.
  find: [...FindKit, ...ChangeMarksKit],
}

/** Interactive feature registrations in descriptor-defined order. */
export const INTERACTIVE_EDITOR_FEATURE_REGISTRY = createSurfaceFeatureRegistry(
  "interactive",
  interactiveFeatureBindings,
)
