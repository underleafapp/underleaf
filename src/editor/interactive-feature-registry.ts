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
import { FloatingToolbarKit } from "@/components/editor/plugins/floating-toolbar-kit"
import { FontKit } from "@/components/editor/plugins/font-kit"
import { FootnoteKit } from "@/components/editor/plugins/footnote-kit"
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
import { PageBreakKit } from "@/components/editor/plugins/page-break-kit"

import { DocumentNodeRegistry } from "./document/node-registry"
import { defineSurfaceFeature } from "./editor-feature-surface"

const customFeatures = DocumentNodeRegistry.map((node) =>
  defineSurfaceFeature(`custom:${node.type}`, "interactive", node.editorKit),
)

/** Ordered interactive feature registrations. */
export const INTERACTIVE_EDITOR_FEATURE_REGISTRY = Object.freeze([
  defineSurfaceFeature("block-selection", "interactive", BlockSelectionKit),
  defineSurfaceFeature("history", "interactive", [HistoryPlugin]),
  defineSurfaceFeature("basic-blocks", "interactive", BasicBlocksKit),
  defineSurfaceFeature("code-block", "interactive", CodeBlockKit),
  defineSurfaceFeature("table", "interactive", TableKit),
  defineSurfaceFeature("toggle", "interactive", ToggleKit),
  defineSurfaceFeature("toc", "interactive", TocKit),
  defineSurfaceFeature("media", "interactive", MediaKit),
  defineSurfaceFeature("callout", "interactive", CalloutKit),
  defineSurfaceFeature("column", "interactive", ColumnKit),
  defineSurfaceFeature("math", "interactive", MathKit),
  defineSurfaceFeature("date", "interactive", DateKit),
  defineSurfaceFeature("link", "interactive", LinkKit),
  defineSurfaceFeature("page-break", "interactive", PageBreakKit),
  ...customFeatures,
  defineSurfaceFeature("basic-marks", "interactive", BasicMarksKit),
  defineSurfaceFeature("font", "interactive", FontKit),
  defineSurfaceFeature("list", "interactive", ListKit),
  defineSurfaceFeature("align", "interactive", AlignKit),
  defineSurfaceFeature("line-height", "interactive", LineHeightKit),
  defineSurfaceFeature("indent", "interactive", IndentKit),
  defineSurfaceFeature("slash", "interactive", SlashKit),
  defineSurfaceFeature("autoformat", "interactive", AutoformatKit),
  defineSurfaceFeature("dnd", "interactive", DndKit),
  defineSurfaceFeature("exit-break", "interactive", ExitBreakKit),
  defineSurfaceFeature("trailing-block", "interactive", [TrailingBlockPlugin]),
  // Static-only Markdown is deliberately absent from this surface.
  defineSurfaceFeature("footnote", "interactive", FootnoteKit),
  defineSurfaceFeature("floating-toolbar", "interactive", FloatingToolbarKit),
])

