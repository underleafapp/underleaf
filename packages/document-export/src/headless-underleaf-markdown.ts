import { HEADLESS_STATIC_EDITOR_KIT } from "./headless-editor-kit"
import { createUnderleafMarkdownCodec } from "./underleaf-markdown"

/** Node and server composition of the Underleaf Markdown codec with the UI-free kit. */
export const underleafMarkdown = createUnderleafMarkdownCodec({ plugins: HEADLESS_STATIC_EDITOR_KIT })
