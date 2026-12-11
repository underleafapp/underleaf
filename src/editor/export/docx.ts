import { createDocxCodec } from "@underleaf/document-export/docx"
import { BaseCalloutPlugin } from "@platejs/callout"
import { BaseCodeBlockPlugin, BaseCodeLinePlugin, BaseCodeSyntaxPlugin } from "@platejs/code-block"
import { BaseMediaEmbedPlugin } from "@platejs/media"
import { StaticEditorKit } from "@/editor/static-editor-kit"
import { CalloutElementDocx } from "@/editor/features/callout/callout-static"
import { CodeBlockElementDocx, CodeLineElementDocx, CodeSyntaxLeafDocx } from "@/components/ui/code-block-node-static"
import { MediaEmbedElementDocx } from "@/components/ui/media-embed-node-static"

/** Word-compatible components are supplied by the browser runtime adapter. */
const codec = createDocxCodec({ editorPlugins: [
  ...StaticEditorKit,
  BaseCodeBlockPlugin.withComponent(CodeBlockElementDocx),
  BaseCodeLinePlugin.withComponent(CodeLineElementDocx),
  BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafDocx),
  BaseCalloutPlugin.withComponent(CalloutElementDocx),
  BaseMediaEmbedPlugin.withComponent(MediaEmbedElementDocx),
] })
export const plateToDocxBlob = codec.export
export const docxToPlateValue = codec.import
export const docxCodec = codec
export { applyVariablesToValue } from "@/lib/templates/variables"
export type {
  DocxCodec,
  DocxCodecRuntime,
  UnderleafDocxExportOptions,
} from "@underleaf/document-export/docx"
