/** Browser compatibility adapter for package-owned HTML node metadata. */
import { readHtmlNodeMetadata as readMetadata } from "@underleaf/document-export/html-node-metadata"
import { StaticEditorKit } from "@/editor/static-editor-kit"

export { addHtmlNodeMetadata } from "@underleaf/document-export/html-node-metadata"
export const readHtmlNodeMetadata = (html: string) => readMetadata(html, StaticEditorKit)
