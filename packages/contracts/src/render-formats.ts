/**
 * The formats `render` and `export` accept, in the CLI, the MCP server and the job queue.
 *
 * DOCX and LaTeX export are switched off for now: the serializers still exist
 * (`document-export/src/docx.ts`, `document-export/src/latex/`) but nothing offers them, so
 * there is nothing to support while the rest of the product settles. To turn one back on, add
 * it here and restore its help text, guide section and the editor's export option.
 */
export const RENDER_FORMATS = ["pdf", "png", "html", "markdown", "web", "slides", "email"] as const

export type EnabledRenderFormat = (typeof RENDER_FORMATS)[number]

/** "pdf, png, ..., slides or email" for help text and error messages. */
export const RENDER_FORMATS_TEXT = `${RENDER_FORMATS.slice(0, -1).join(", ")} or ${RENDER_FORMATS.at(-1)}`
