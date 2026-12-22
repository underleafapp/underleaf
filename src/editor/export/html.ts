import { createHtmlCodec } from "@underleaf/document-export/html"
import { StaticEditorKit } from "@/editor/static-editor-kit"

/** Bind shared serialization to the browser's complete static editor kit. */
const codec = createHtmlCodec({ plugins: StaticEditorKit })
export const plateToHtml = codec.plateToHtml
export const htmlToPlateValue = codec.htmlToPlateValue
export const htmlToPlateClipboardValue = codec.htmlToPlateClipboardValue
export const wrapHtmlDocument = codec.wrapHtmlDocument
