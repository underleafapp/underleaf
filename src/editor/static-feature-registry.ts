import { BaseAlignKit } from "@/components/editor/plugins/align-base-kit"
import { BaseBasicBlocksKit } from "@/components/editor/plugins/basic-blocks-base-kit"
import { BaseBasicMarksKit } from "@/components/editor/plugins/basic-marks-base-kit"
import { createStaticCalloutKit } from "@/editor/features/callout/callout-static"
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
import { BasePageBreakKit } from "@/components/editor/plugins/page-break-base-kit"
import { BaseReferencesKit } from "@/editor/features/references/static"
import { BaseTheoremKit } from "@/editor/features/theorem/static"
import { BaseEntryKit } from "@/editor/features/entry/static"

import { STATIC_CUSTOM_NODE_REGISTRY } from "./document/static-node-registry"
import {
  createSurfaceFeatureRegistry,
  type SurfaceFeaturePluginBindings,
} from "./editor-feature-surface"

const customFeatureBindings = Object.fromEntries(
  STATIC_CUSTOM_NODE_REGISTRY.map((node) => [`custom:${node.type}`, node.staticKit]),
) as SurfaceFeaturePluginBindings

/** Static package bindings projected through the canonical descriptor order. */
const staticFeatureBindings: SurfaceFeaturePluginBindings = {
  "basic-blocks": BaseBasicBlocksKit,
  "code-block": BaseCodeBlockKit,
  table: BaseTableKit,
  toggle: BaseToggleKit,
  toc: BaseTocKit,
  media: BaseMediaKit,
  callout: createStaticCalloutKit(),
  column: BaseColumnKit,
  math: BaseMathKit,
  date: BaseDateKit,
  link: BaseLinkKit,
  "page-break": BasePageBreakKit,
  ...customFeatureBindings,
  "basic-marks": BaseBasicMarksKit,
  font: BaseFontKit,
  list: BaseListKit,
  align: BaseAlignKit,
  "line-height": BaseLineHeightKit,
  markdown: MarkdownKit,
  footnote: BaseFootnoteKit,
  references: BaseReferencesKit,
  theorem: BaseTheoremKit,
  entry: BaseEntryKit,
}

/** Static feature registrations in descriptor-defined order. */
export const STATIC_EDITOR_FEATURE_REGISTRY = createSurfaceFeatureRegistry(
  "static",
  staticFeatureBindings,
)
