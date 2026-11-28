import { createMarkdownCodec } from "./markdown"
import { HEADLESS_STATIC_EDITOR_KIT } from "./headless-editor-kit"

/** Node composition supplies its static kit; the codec itself has no runtime default. */
const codec = createMarkdownCodec({ plugins: HEADLESS_STATIC_EDITOR_KIT })
export const plateToMarkdown = codec.plateToMarkdown
export const markdownToPlateValue = codec.markdownToPlateValue
export const markdownPasteToPlateValue = codec.markdownPasteToPlateValue
export const validateMarkdownValue = codec.validate
