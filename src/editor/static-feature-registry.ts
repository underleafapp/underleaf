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
import { BasePageBreakKit } from "@/components/editor/plugins/page-break-base-kit"

import { DocumentNodeRegistry } from "./document/node-registry"
import { defineSurfaceFeature } from "./editor-feature-surface"

const customFeatures = DocumentNodeRegistry.map((node) =>
  defineSurfaceFeature(`custom:${node.type}`, "static", node.staticKit),
)

/** Ordered static feature registrations for codecs and read-only surfaces. */
export const STATIC_EDITOR_FEATURE_REGISTRY = Object.freeze([
  defineSurfaceFeature("basic-blocks", "static", BaseBasicBlocksKit),
  defineSurfaceFeature("code-block", "static", BaseCodeBlockKit),
  defineSurfaceFeature("table", "static", BaseTableKit),
  defineSurfaceFeature("toggle", "static", BaseToggleKit),
  defineSurfaceFeature("toc", "static", BaseTocKit),
  defineSurfaceFeature("media", "static", BaseMediaKit),
  defineSurfaceFeature("callout", "static", BaseCalloutKit),
  defineSurfaceFeature("column", "static", BaseColumnKit),
  defineSurfaceFeature("math", "static", BaseMathKit),
  defineSurfaceFeature("date", "static", BaseDateKit),
  defineSurfaceFeature("link", "static", BaseLinkKit),
  defineSurfaceFeature("page-break", "static", BasePageBreakKit),
  ...customFeatures,
  defineSurfaceFeature("basic-marks", "static", BaseBasicMarksKit),
  defineSurfaceFeature("font", "static", BaseFontKit),
  defineSurfaceFeature("list", "static", BaseListKit),
  defineSurfaceFeature("align", "static", BaseAlignKit),
  defineSurfaceFeature("line-height", "static", BaseLineHeightKit),
  defineSurfaceFeature("markdown", "static", MarkdownKit),
  defineSurfaceFeature("footnote", "static", BaseFootnoteKit),
])

