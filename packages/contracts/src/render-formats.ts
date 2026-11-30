/**
 * The formats `render`, `export` and `preview` accept, in the CLI, the MCP server and the job queue.
 *
 * Documents leave Underleaf as a PDF; PNG is the page images `preview` makes so an agent can
 * look at a page. Every other export (HTML, Markdown, web page, slides, email, DOCX, LaTeX) is
 * switched off: the serializers still exist (`runtime-node/src/render/`, `document-export/src/docx.ts`,
 * `document-export/src/latex/`) but nothing offers them. To turn one back on, add it here and
 * restore its help text, guide section and the editor's export option.
 */
export const RENDER_FORMATS = ["pdf", "png"] as const

export type EnabledRenderFormat = (typeof RENDER_FORMATS)[number]

/** "pdf or png" for help text and error messages. */
export const RENDER_FORMATS_TEXT = `${RENDER_FORMATS.slice(0, -1).join(", ")} or ${RENDER_FORMATS.at(-1)}`
